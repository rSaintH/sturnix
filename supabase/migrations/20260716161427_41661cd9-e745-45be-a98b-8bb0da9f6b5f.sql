-- FASE 4 — Integração GitHub e loop de PR + FASE 5 — Observabilidade
-- Snapshot do former-tool. Tornado idempotente: o conteúdo equivalente já é criado
-- pelas migrations 20260716130000_fase4_github_pr.sql e
-- 20260716140000_fase5_observabilidade.sql (que rodam antes). Mantido como
-- no-op seguro para preservar o histórico de migrations.

ALTER TABLE public.systems ADD COLUMN IF NOT EXISTS repo text;
ALTER TABLE public.systems ADD COLUMN IF NOT EXISTS require_pr boolean NOT NULL DEFAULT true;

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('pending','in_progress','in_review','completed','failed'));

ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS pr_url text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS branch text;

CREATE INDEX IF NOT EXISTS tasks_pr_url_idx ON public.tasks (pr_url) WHERE pr_url IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  event text NOT NULL,
  detail jsonb,
  github_delivery text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS task_events_task_idx ON public.task_events (task_id, created_at);
GRANT SELECT ON public.task_events TO authenticated;
GRANT ALL ON public.task_events TO service_role;
ALTER TABLE public.task_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own task events select" ON public.task_events;
CREATE POLICY "own task events select" ON public.task_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = task_events.task_id AND t.user_id = auth.uid()
  ));

-- FASE 5 — Observabilidade
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS git_diff_stat text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS commit_sha text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS tokens_used int;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS duration_seconds int;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS files_touched text[];

ALTER TABLE public.task_attachments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'input';
