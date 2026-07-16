-- FASE 4 — Integração GitHub e loop de PR
ALTER TABLE public.systems
  ADD COLUMN repo text,
  ADD COLUMN require_pr boolean NOT NULL DEFAULT true;

ALTER TABLE public.tasks DROP CONSTRAINT tasks_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('pending','in_progress','in_review','completed','failed'));

ALTER TABLE public.tasks
  ADD COLUMN pr_url text,
  ADD COLUMN branch text;

CREATE INDEX tasks_pr_url_idx ON public.tasks (pr_url) WHERE pr_url IS NOT NULL;

CREATE TABLE public.task_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  event text NOT NULL,
  detail jsonb,
  github_delivery text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_events_task_idx ON public.task_events (task_id, created_at);
GRANT SELECT ON public.task_events TO authenticated;
GRANT ALL ON public.task_events TO service_role;
ALTER TABLE public.task_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own task events select" ON public.task_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = task_events.task_id AND t.user_id = auth.uid()
  ));

-- FASE 5 — Observabilidade
ALTER TABLE public.tasks
  ADD COLUMN git_diff_stat text,
  ADD COLUMN commit_sha text,
  ADD COLUMN tokens_used int,
  ADD COLUMN duration_seconds int,
  ADD COLUMN files_touched text[];

ALTER TABLE public.task_attachments
  ADD COLUMN kind text NOT NULL DEFAULT 'input'
  CHECK (kind IN ('input','output'));