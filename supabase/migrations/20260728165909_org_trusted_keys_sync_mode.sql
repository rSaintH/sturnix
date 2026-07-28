-- O fluxo de sincronização das âncoras de confiança pertence à organização.
-- PR é o padrão conservador; a org Rafael mantém o modo direto já solicitado.
ALTER TABLE public.orgs
  ADD COLUMN trusted_keys_sync_mode text NOT NULL DEFAULT 'pull_request';

ALTER TABLE public.orgs
  ADD CONSTRAINT orgs_trusted_keys_sync_mode_check
  CHECK (trusted_keys_sync_mode IN ('direct', 'pull_request'));

COMMENT ON COLUMN public.orgs.trusted_keys_sync_mode IS
  'How the GitHub App synchronizes sturnix.trusted-keys.json: direct or pull_request.';

UPDATE public.orgs
SET trusted_keys_sync_mode = 'direct'
WHERE slug = 'rafael';

-- Mudar o modo altera como uma âncora de confiança chega ao repositório.
-- Por isso, além de admin/owner, exigimos uma sessão AAL2 recente.
CREATE OR REPLACE FUNCTION public.set_org_trusted_keys_sync_mode(
  p_org uuid,
  p_mode text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'unauthorized';
  END IF;
  IF NOT public.is_org_admin(p_org) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'aal2_required';
  END IF;
  IF p_mode NOT IN ('direct', 'pull_request') THEN
    RAISE EXCEPTION 'invalid_sync_mode';
  END IF;

  UPDATE public.orgs
  SET trusted_keys_sync_mode = p_mode
  WHERE id = p_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization_not_found';
  END IF;

  RETURN p_mode;
END;
$$;

REVOKE ALL ON FUNCTION public.set_org_trusted_keys_sync_mode(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_org_trusted_keys_sync_mode(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_org_trusted_keys_sync_mode(uuid, text) TO authenticated;
