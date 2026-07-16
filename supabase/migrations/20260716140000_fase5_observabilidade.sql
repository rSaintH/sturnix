-- FASE 5 — Observabilidade

-- tasks: métricas de execução (pr_url e branch já criados na fase 4)
ALTER TABLE public.tasks
  ADD COLUMN git_diff_stat text,
  ADD COLUMN commit_sha text,
  ADD COLUMN tokens_used int,
  ADD COLUMN duration_seconds int,
  ADD COLUMN files_touched text[];

-- task_attachments: distingue anexos de entrada (humano) e saída (agente)
ALTER TABLE public.task_attachments
  ADD COLUMN kind text NOT NULL DEFAULT 'input'
  CHECK (kind IN ('input','output'));
