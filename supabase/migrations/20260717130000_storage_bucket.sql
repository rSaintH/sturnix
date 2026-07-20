-- Bucket de anexos das tarefas. No projeto original era criado pelo former-tool
-- (fora de migration); versionado aqui para provisionar em qualquer ambiente.
-- Privado: o acesso é sempre via signed URL / policies por org (fase 2).
INSERT INTO storage.buckets (id, name, public)
VALUES ('task-attachments', 'task-attachments', false)
ON CONFLICT (id) DO NOTHING;
