ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS reasoning_effort text;