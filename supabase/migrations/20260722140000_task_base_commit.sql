-- Rewind: guarda o HEAD do repo no momento do claim, para que outro agente possa
-- fazer `git reset --hard {base_commit_sha}` e recomeçar a task do zero caso o
-- agente anterior tenha feito bobagem.
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS base_commit_sha text;

COMMENT ON COLUMN public.tasks.base_commit_sha IS
  'SHA do HEAD do repo no momento do claim (enviado pelo agente). Base para rewind.';
