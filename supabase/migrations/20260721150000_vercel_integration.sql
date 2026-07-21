-- Integração Vercel (OAuth de Integration) — idempotente

-- Configuração global da Integration (client_id/client_secret fixos, criados
-- uma vez no dashboard da Vercel) — somente service role.
CREATE TABLE IF NOT EXISTS public.vercel_app_secrets (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  client_id text NOT NULL,
  client_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.vercel_app_secrets TO service_role;
ALTER TABLE public.vercel_app_secrets ENABLE ROW LEVEL SECURITY;

-- Origem do site, para redirecionar de volta após o OAuth (mesmo padrão do
-- github_app.site_origin) — legível por qualquer usuário autenticado.
CREATE TABLE IF NOT EXISTS public.vercel_app (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_origin text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.vercel_app TO authenticated;
GRANT ALL ON public.vercel_app TO service_role;
ALTER TABLE public.vercel_app ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "authenticated read vercel_app" ON public.vercel_app;
CREATE POLICY "authenticated read vercel_app" ON public.vercel_app
  FOR SELECT TO authenticated USING (true);

-- Instalação por org (token de acesso + team da Vercel conectados).
-- access_token é segredo (bearer da API da Vercel) — SEM policy de leitura
-- para authenticated, igual github_app_secrets. Status exposto ao frontend
-- via edge function (action "vercel_status"), nunca pela tabela direto.
CREATE TABLE IF NOT EXISTS public.vercel_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  access_token text NOT NULL,
  team_id text,
  installation_id text,
  installed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id)
);
GRANT ALL ON public.vercel_installations TO service_role;
ALTER TABLE public.vercel_installations ENABLE ROW LEVEL SECURITY;
