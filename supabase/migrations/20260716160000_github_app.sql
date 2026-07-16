-- Integração GitHub App (fluxo de manifest) — idempotente

-- Status do App — legível por qualquer usuário autenticado (sem segredos)
CREATE TABLE IF NOT EXISTS public.github_app (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  app_id bigint,
  slug text,
  html_url text,
  org text,
  site_origin text,
  installation_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  installed_at timestamptz
);
GRANT SELECT ON public.github_app TO authenticated;
GRANT ALL ON public.github_app TO service_role;
ALTER TABLE public.github_app ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated read github_app" ON public.github_app;
CREATE POLICY "authenticated read github_app" ON public.github_app
  FOR SELECT TO authenticated USING (true);

-- Credenciais do App — somente service role (RLS ligado, sem policies)
CREATE TABLE IF NOT EXISTS public.github_app_secrets (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  pem text NOT NULL,
  webhook_secret text NOT NULL,
  client_id text,
  client_secret text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.github_app_secrets TO service_role;
ALTER TABLE public.github_app_secrets ENABLE ROW LEVEL SECURITY;
