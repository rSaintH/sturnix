-- Tasks created by agents through the agent-api (POST /tasks).
--
-- An agent-created task never enters the queue directly: it is born in
-- awaiting_approval, regardless of the key owner's role, so another agent can
-- not claim (and execute) a prompt no human has read. An org admin approves it
-- in the UI, where "Sign and approve" signs the prompt with the device key in
-- the same click (the private key never leaves the browser, so the server can
-- not sign on the agent's behalf).
--
-- created_by_api_key_id is provenance: only the service role (agent-api) can
-- set it, and nobody can change it afterwards through the Data API.

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS created_by_api_key_id uuid
    REFERENCES public.api_keys(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tasks_created_by_api_key_id_idx
  ON public.tasks (created_by_api_key_id)
  WHERE created_by_api_key_id IS NOT NULL;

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
  -- Browser (Data API) inserts can neither claim to come from a trigger nor
  -- from an agent key.
  IF auth.uid() IS NOT NULL THEN
    NEW.trigger_id := NULL;
    NEW.created_by_api_key_id := NULL;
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

  -- Agent-created tasks always wait for a human, even for admins/owners.
  IF NEW.created_by_api_key_id IS NOT NULL THEN
    NEW.status := 'awaiting_approval';
    RETURN NEW;
  END IF;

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

-- Provenance is immutable from the Data API.
CREATE OR REPLACE FUNCTION public.freeze_task_created_by_api_key_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.created_by_api_key_id := OLD.created_by_api_key_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS freeze_task_created_by_api_key_id ON public.tasks;
CREATE TRIGGER freeze_task_created_by_api_key_id
  BEFORE UPDATE OF created_by_api_key_id ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.freeze_task_created_by_api_key_id();
