-- Deployments publicados pela Vercel e sincronizados através da API do GitHub.
CREATE TABLE IF NOT EXISTS public.system_deployments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  system_id uuid NOT NULL REFERENCES public.systems(id) ON DELETE CASCADE,
  github_deployment_id text NOT NULL,
  github_status_id text,
  provider text NOT NULL DEFAULT 'vercel',
  state text NOT NULL,
  environment text,
  git_ref text,
  commit_sha text,
  description text,
  environment_url text,
  log_url text,
  deployed_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (system_id, github_deployment_id)
);

CREATE INDEX IF NOT EXISTS system_deployments_system_updated_idx
  ON public.system_deployments (system_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS system_deployments_org_idx
  ON public.system_deployments (org_id);

GRANT SELECT ON public.system_deployments TO authenticated;
GRANT ALL ON public.system_deployments TO service_role;

ALTER TABLE public.system_deployments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org deployments select" ON public.system_deployments;
CREATE POLICY "org deployments select" ON public.system_deployments FOR SELECT
  USING (public.is_org_member(org_id));

ALTER TABLE public.system_deployments REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'system_deployments'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.system_deployments;
  END IF;
END $$;
