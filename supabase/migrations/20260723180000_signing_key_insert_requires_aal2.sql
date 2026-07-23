-- Registrar QUALQUER chave de assinatura (inclusive a primeira) passa a exigir
-- sessão AAL2 (2FA). Antes a primeira chave ativa era livre; isso abria a porta
-- para uma sessão sequestrada (só AAL1) registrar a chave inicial e assinar
-- prompts. Agora não há chave sem step-up de 2FA.
--
-- Efeito colateral esperado: o auto-registro inline no create de task
-- (new-task.tsx / task-composer-panel.tsx) falha em sessão AAL1 e cai no
-- catch — a task vai sem assinatura, e systems com require_signed_task a
-- recusam no claim. Para assinar, o usuário precisa subir para AAL2 antes.

DROP POLICY IF EXISTS "own signing keys insert" ON public.user_signing_keys;
CREATE POLICY "own signing keys insert" ON public.user_signing_keys FOR INSERT
  TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND (auth.jwt() ->> 'aal') = 'aal2'
  );
