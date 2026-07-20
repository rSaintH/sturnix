-- Permite que o dono da tarefa registre eventos de histórico direto do app
-- (ex.: desclaim manual, edição de prompt). Escrita restrita às próprias tarefas.
GRANT INSERT ON public.task_events TO authenticated;

DROP POLICY IF EXISTS "own task events insert" ON public.task_events;
CREATE POLICY "own task events insert" ON public.task_events FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = task_events.task_id AND t.user_id = auth.uid()
  ));
