-- Permite vincular várias contas/organizações do GitHub à mesma organização interna.
ALTER TABLE public.github_installations
  DROP CONSTRAINT IF EXISTS github_installations_org_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS github_installations_org_installation_key
  ON public.github_installations (org_id, installation_id);
