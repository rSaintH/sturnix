-- FASE 5 — Observabilidade
-- Idempotente: pode ter sido aplicada por outra migration equivalente (former-tool).

-- tasks: métricas de execução (pr_url e branch já criados na fase 4)
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS git_diff_stat text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS commit_sha text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS tokens_used int;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS duration_seconds int;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS files_touched text[];

-- task_attachments: distingue anexos de entrada (humano) e saída (agente)
ALTER TABLE public.task_attachments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'input';
ALTER TABLE public.task_attachments DROP CONSTRAINT IF EXISTS task_attachments_kind_check;
ALTER TABLE public.task_attachments
  ADD CONSTRAINT task_attachments_kind_check CHECK (kind IN ('input','output'));
