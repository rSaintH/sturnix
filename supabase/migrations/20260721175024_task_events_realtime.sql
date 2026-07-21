-- Realtime para task_events (stream ao vivo da execução do agente na página task.$id)
-- RLS SELECT existente ("org task events select") já autoriza o postgres_changes:
-- o Realtime avalia a policy por linha (resolve org via join em tasks). Sem policy nova.
-- Índice task_events_task_idx (task_id, created_at) já existe — cobre o fetch inicial.

ALTER TABLE public.task_events REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'task_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_events;
  END IF;
END $$;
