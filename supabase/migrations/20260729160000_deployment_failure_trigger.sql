-- Deployment-failure trigger: a failed Vercel deployment creates a task by
-- itself, so work no longer depends on a human typing it.
--
-- Trigger-created tasks are UNSIGNED by design. The prompt-signing private key
-- never leaves the author's browser (docs/PROMPT-SIGNING.md); a server-held key
-- would let a compromised backend sign any prompt. Systems with
-- require_signed_task = true therefore refuse the claim of a trigger task with
-- `signature_required`, which is the correct outcome, not a defect. Human
-- approval (requires_approval, default true) is the control that gates them.

CREATE TABLE IF NOT EXISTS public.system_triggers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  system_id uuid NOT NULL REFERENCES public.systems(id) ON DELETE CASCADE,
  kind text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  -- NULL or empty array = every environment reported by the provider.
  environments text[],
  title_template text NOT NULL,
  prompt_template text NOT NULL,
  priority int NOT NULL DEFAULT 0,
  requires_approval boolean NOT NULL DEFAULT true,
  -- Owner of the tasks this trigger creates: tasks.user_id is NOT NULL and the
  -- completion email goes to it. Deleting the account removes the trigger.
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT system_triggers_kind_check CHECK (kind IN ('deployment_failed')),
  CONSTRAINT system_triggers_priority_check CHECK (priority BETWEEN 0 AND 9),
  CONSTRAINT system_triggers_title_len_check CHECK (char_length(title_template) BETWEEN 1 AND 300),
  CONSTRAINT system_triggers_prompt_len_check CHECK (char_length(prompt_template) BETWEEN 1 AND 20000),
  UNIQUE (system_id, kind)
);

CREATE INDEX IF NOT EXISTS system_triggers_org_idx ON public.system_triggers (org_id);
CREATE INDEX IF NOT EXISTS system_triggers_lookup_idx
  ON public.system_triggers (system_id, kind)
  WHERE enabled;

-- History and idempotency: one firing row per (trigger, dedupe_key). The GitHub
-- webhook can deliver several deployment_status events for the same deployment
-- (error then failure, or a redelivery), and each must create at most one task.
CREATE TABLE IF NOT EXISTS public.trigger_firings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  trigger_id uuid NOT NULL REFERENCES public.system_triggers(id) ON DELETE CASCADE,
  dedupe_key text NOT NULL,
  status text NOT NULL,
  reason text,
  task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trigger_firings_status_check CHECK (status IN ('created', 'skipped', 'error')),
  UNIQUE (trigger_id, dedupe_key)
);

CREATE INDEX IF NOT EXISTS trigger_firings_trigger_idx
  ON public.trigger_firings (trigger_id, created_at DESC);

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS trigger_id uuid REFERENCES public.system_triggers(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.tasks.trigger_id IS
  'Trigger that created this task. NULL for tasks created by a person.';

CREATE INDEX IF NOT EXISTS tasks_trigger_idx
  ON public.tasks (trigger_id, created_at DESC)
  WHERE trigger_id IS NOT NULL;

-- Keeps org_id consistent with the system and pins created_by to the caller, so
-- an admin cannot make another member own the generated tasks.
CREATE OR REPLACE FUNCTION public.system_triggers_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.systems AS s
    WHERE s.id = NEW.system_id AND s.org_id = NEW.org_id
  ) THEN
    RAISE EXCEPTION 'system_org_mismatch';
  END IF;

  -- Insert pins the owner to the caller; update keeps it, so editing a trigger
  -- never moves task ownership (and the completion email) to another member.
  IF auth.uid() IS NOT NULL THEN
    IF TG_OP = 'INSERT' THEN
      NEW.created_by := auth.uid();
    ELSE
      NEW.created_by := OLD.created_by;
    END IF;
  END IF;

  IF NEW.environments IS NOT NULL AND cardinality(NEW.environments) = 0 THEN
    NEW.environments := NULL;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS system_triggers_guard ON public.system_triggers;
CREATE TRIGGER system_triggers_guard
  BEFORE INSERT OR UPDATE ON public.system_triggers
  FOR EACH ROW
  EXECUTE FUNCTION public.system_triggers_guard();

GRANT SELECT, INSERT, UPDATE, DELETE ON public.system_triggers TO authenticated;
GRANT ALL ON public.system_triggers TO service_role;
ALTER TABLE public.system_triggers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org triggers select" ON public.system_triggers;
CREATE POLICY "org triggers select" ON public.system_triggers FOR SELECT
  TO authenticated
  USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "org triggers insert" ON public.system_triggers;
CREATE POLICY "org triggers insert" ON public.system_triggers FOR INSERT
  TO authenticated
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org triggers update" ON public.system_triggers;
CREATE POLICY "org triggers update" ON public.system_triggers FOR UPDATE
  TO authenticated
  USING (public.is_org_admin(org_id))
  WITH CHECK (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "org triggers delete" ON public.system_triggers;
CREATE POLICY "org triggers delete" ON public.system_triggers FOR DELETE
  TO authenticated
  USING (public.is_org_admin(org_id));

-- Firings are written only by the webhook (service role); members read them.
GRANT SELECT ON public.trigger_firings TO authenticated;
GRANT ALL ON public.trigger_firings TO service_role;
ALTER TABLE public.trigger_firings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org firings select" ON public.trigger_firings;
CREATE POLICY "org firings select" ON public.trigger_firings FOR SELECT
  TO authenticated
  USING (public.is_org_member(org_id));

-- Initial status for trigger tasks comes from the trigger, not from the role of
-- the member who owns it. A client can never claim trigger authorship: any
-- authenticated insert has trigger_id forced back to NULL.
CREATE OR REPLACE FUNCTION public.set_task_initial_access_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_auto_approve boolean;
  v_requires_approval boolean;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.trigger_id := NULL;
  END IF;

  IF NEW.trigger_id IS NOT NULL THEN
    SELECT tr.requires_approval
      INTO v_requires_approval
    FROM public.system_triggers AS tr
    WHERE tr.id = NEW.trigger_id;

    NEW.completion_notification_mode := 'pr_opened';
    NEW.status :=
      CASE
        WHEN coalesce(v_requires_approval, true) THEN 'awaiting_approval'
        ELSE 'pending'
      END;
    RETURN NEW;
  END IF;

  SELECT m.role, m.auto_approve_tasks
    INTO v_role, v_auto_approve
  FROM public.org_members AS m
  WHERE m.org_id = NEW.org_id
    AND m.user_id = NEW.user_id;

  NEW.completion_notification_mode :=
    CASE WHEN v_role = 'requester' THEN 'merged' ELSE 'pr_opened' END;
  NEW.status :=
    CASE
      WHEN v_role = 'requester' AND NOT coalesce(v_auto_approve, false)
        THEN 'awaiting_approval'
      ELSE 'pending'
    END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_task_initial_access_rules ON public.tasks;
CREATE TRIGGER set_task_initial_access_rules
  BEFORE INSERT ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.set_task_initial_access_rules();

-- Provenance is immutable from the Data API: nobody can relabel a human task as
-- machine-generated afterwards, or hide that a task came from a trigger.
CREATE OR REPLACE FUNCTION public.freeze_task_trigger_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.trigger_id := OLD.trigger_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS freeze_task_trigger_id ON public.tasks;
CREATE TRIGGER freeze_task_trigger_id
  BEFORE UPDATE OF trigger_id ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.freeze_task_trigger_id();
