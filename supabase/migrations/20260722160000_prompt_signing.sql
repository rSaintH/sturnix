-- Assinatura de prompt: chaves públicas por usuário + campos de assinatura na task.
-- A privada nunca sai do navegador; o servidor só guarda a pública e a assinatura.
-- Ver docs/plano-assinatura.md.

-- Públicas de assinatura, uma (ou mais) por usuário/dispositivo.
CREATE TABLE IF NOT EXISTS public.user_signing_keys (
  key_id text PRIMARY KEY,                 -- fingerprint (sha256 da SPKI, hex 32)
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  public_key text NOT NULL,                -- Ed25519 SPKI em base64
  label text,                              -- ex.: "Chrome no notebook"
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS user_signing_keys_user_idx
  ON public.user_signing_keys (user_id) WHERE revoked_at IS NULL;

GRANT SELECT ON public.user_signing_keys TO authenticated;
GRANT INSERT, UPDATE ON public.user_signing_keys TO authenticated;
ALTER TABLE public.user_signing_keys ENABLE ROW LEVEL SECURITY;

-- SELECT: cada um vê as próprias chaves. (O CLI lê as da org via service role.)
DROP POLICY IF EXISTS "own signing keys select" ON public.user_signing_keys;
CREATE POLICY "own signing keys select" ON public.user_signing_keys FOR SELECT
  TO authenticated USING (user_id = auth.uid());

-- INSERT: a PRIMEIRA chave ativa é livre; adicionar/trocar exige sessão AAL2 (2FA).
DROP POLICY IF EXISTS "own signing keys insert" ON public.user_signing_keys;
CREATE POLICY "own signing keys insert" ON public.user_signing_keys FOR INSERT
  TO authenticated WITH CHECK (
    user_id = auth.uid()
    AND (
      NOT EXISTS (
        SELECT 1 FROM public.user_signing_keys k
        WHERE k.user_id = auth.uid() AND k.revoked_at IS NULL
      )
      OR (auth.jwt() ->> 'aal') = 'aal2'
    )
  );

-- UPDATE (revogar): exige AAL2. Não deixa "des-revogar".
DROP POLICY IF EXISTS "own signing keys revoke" ON public.user_signing_keys;
CREATE POLICY "own signing keys revoke" ON public.user_signing_keys FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND (auth.jwt() ->> 'aal') = 'aal2');

-- Campos de assinatura na task (todos opcionais: task sem assinatura é permitida,
-- mas um system pode exigir assinado — checado no claim pelo CLI/servidor).
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS prompt_sig text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS signer_key_id text;
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS sig_nonce text;

-- System pode exigir que a task venha assinada.
ALTER TABLE public.systems
  ADD COLUMN IF NOT EXISTS require_signed_task boolean NOT NULL DEFAULT false;
