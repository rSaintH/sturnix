-- Domínio próprio: sturnix.run (apex é a origem canônica; www redireciona).
-- `site_origin` é usado no redirect pós-install do GitHub App e da Integration
-- da Vercel — sem isso o admin cai no host antigo (workaegis.vercel.app).

UPDATE public.github_app SET site_origin = 'https://sturnix.run' WHERE id = 1;
UPDATE public.vercel_app SET site_origin = 'https://sturnix.run' WHERE id = 1;
