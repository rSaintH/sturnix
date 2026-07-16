-- Observabilidade: modelo exato e reasoning effort do agente
ALTER TABLE public.tasks
  ADD COLUMN model text,
  ADD COLUMN reasoning_effort text;
