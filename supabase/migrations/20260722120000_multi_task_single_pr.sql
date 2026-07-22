-- Multi-task, single PR: várias tarefas podem compartilhar um mesmo commit/PR.
-- O webhook do GitHub transiciona TODAS as tarefas que apontam para o mesmo
-- pr_url. Para isso, a idempotência do webhook precisa ser por
-- (task_id, github_delivery) e não mais por github_delivery global — uma única
-- entrega (X-GitHub-Delivery) grava um evento em cada tarefa da PR.

-- 1) Remove a unicidade global antiga de github_delivery (inline UNIQUE →
--    constraint auto-nomeada task_events_github_delivery_key).
ALTER TABLE public.task_events
  DROP CONSTRAINT IF EXISTS task_events_github_delivery_key;

-- 2) Idempotência por tarefa: a mesma entrega só registra um evento por task.
--    Parcial (github_delivery IS NOT NULL) para não afetar eventos de progresso
--    ao vivo, que não têm delivery.
CREATE UNIQUE INDEX IF NOT EXISTS task_events_delivery_per_task_uidx
  ON public.task_events (task_id, github_delivery)
  WHERE github_delivery IS NOT NULL;
