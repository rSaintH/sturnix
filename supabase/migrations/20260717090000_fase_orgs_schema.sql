-- FASE 1 — Schema multi-org, membros, convites e backfill

CREATE TABLE IF NOT EXISTS public.orgs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  allowed_domains text[],
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orgs TO authenticated;
GRANT ALL ON public.orgs TO service_role;
ALTER TABLE public.orgs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.org_members (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_members TO authenticated;
GRANT ALL ON public.org_members TO service_role;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.org_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('email','link')),
  email text,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  token_hash text UNIQUE,
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '14 days',
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'email' AND email IS NOT NULL) OR
    (kind = 'link' AND token_hash IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS org_invites_org_idx ON public.org_invites (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS org_invites_email_idx ON public.org_invites (lower(email)) WHERE email IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_invites TO authenticated;
GRANT ALL ON public.org_invites TO service_role;
ALTER TABLE public.org_invites ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.github_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES public.orgs(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL UNIQUE,
  account_login text,
  installed_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.github_installations TO authenticated;
GRANT ALL ON public.github_installations TO service_role;
ALTER TABLE public.github_installations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_members
    WHERE org_id = p_org AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_members
    WHERE org_id = p_org AND user_id = auth.uid() AND role IN ('owner','admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.org_role(p_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.org_members
  WHERE org_id = p_org AND user_id = auth.uid();
$$;

GRANT EXECUTE ON FUNCTION public.is_org_member(uuid), public.is_org_admin(uuid), public.org_role(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.protect_last_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid;
  v_was_owner boolean;
BEGIN
  v_org := COALESCE(OLD.org_id, NEW.org_id);
  IF NOT EXISTS (SELECT 1 FROM public.orgs WHERE id = v_org) THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  v_was_owner := (OLD.role = 'owner');
  IF v_was_owner AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') THEN
    IF (SELECT count(*) FROM public.org_members WHERE org_id = v_org AND role = 'owner') <= 1 THEN
      RAISE EXCEPTION 'org must keep at least one owner';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_last_owner ON public.org_members;
CREATE TRIGGER protect_last_owner
  BEFORE UPDATE OR DELETE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION public.protect_last_owner();

ALTER TABLE public.systems ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.task_attachments ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.api_keys ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;

DO $$
DECLARE
  v_org uuid;
  v_owner uuid;
BEGIN
  SELECT id INTO v_org FROM public.orgs WHERE slug = 'giacomoni';
  IF v_org IS NULL THEN
    SELECT id INTO v_owner FROM auth.users ORDER BY created_at ASC LIMIT 1;
    IF v_owner IS NULL THEN RETURN; END IF;

    INSERT INTO public.orgs (name, slug, created_by)
    VALUES ('Giacomoni', 'giacomoni', v_owner)
    RETURNING id INTO v_org;

    INSERT INTO public.org_members (org_id, user_id, role)
    SELECT v_org, u.id, CASE WHEN u.id = v_owner THEN 'owner' ELSE 'member' END
    FROM auth.users u
    ON CONFLICT DO NOTHING;

    UPDATE public.systems SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.tasks SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.task_attachments SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.api_keys SET org_id = v_org WHERE org_id IS NULL;

    INSERT INTO public.github_installations (org_id, installation_id, account_login, installed_at)
    SELECT v_org, ga.installation_id, ga.org, COALESCE(ga.installed_at, now())
    FROM public.github_app ga
    WHERE ga.id = 1 AND ga.installation_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

ALTER TABLE public.systems ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.tasks ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.task_attachments ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.api_keys ALTER COLUMN org_id SET NOT NULL;

ALTER TABLE public.systems DROP CONSTRAINT IF EXISTS systems_user_id_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS systems_org_slug_key ON public.systems (org_id, slug);

DROP INDEX IF EXISTS public.tasks_user_status_idx;
CREATE INDEX IF NOT EXISTS tasks_org_status_idx ON public.tasks (org_id, status, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS api_keys_org_idx ON public.api_keys (org_id);

ALTER TABLE public.github_app DROP COLUMN IF EXISTS installation_id;
ALTER TABLE public.github_app DROP COLUMN IF EXISTS installed_at;
