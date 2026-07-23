-- Item 5: marcar chave de assinatura como COMPROMETIDA (distinto de revogada).
-- Comprometida entra numa lista de não-confiáveis (untrusted) que o CLI usa p/
-- RECUSAR o claim mesmo se a key ainda aparecer em trusted (distrust vence).
-- Marcar exige admin/owner da org E sessão AAL2 (2FA).

ALTER TABLE public.user_signing_keys
  ADD COLUMN IF NOT EXISTS compromised_at timestamptz;

-- Marca uma pública de um membro da org como comprometida. SECURITY DEFINER:
-- valida is_org_admin + AAL2 internamente (a RLS de UPDATE da tabela é por dono,
-- então o admin não conseguiria marcar a chave de outro via UPDATE direto).
CREATE OR REPLACE FUNCTION public.mark_signing_key_compromised(p_org uuid, p_key_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_org) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  IF coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' THEN
    RAISE EXCEPTION 'aal2_required';
  END IF;
  UPDATE public.user_signing_keys k
  SET compromised_at = now()
  WHERE k.key_id = p_key_id
    AND k.compromised_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.org_members m
      WHERE m.user_id = k.user_id AND m.org_id = p_org
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'key_not_found_or_already_compromised';
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_signing_key_compromised(uuid, text) TO authenticated;

-- org_signing_keys passa a devolver também compromised_at (p/ a UI do item 2/5).
-- DROP antes: CREATE OR REPLACE não pode alterar as colunas de retorno (RETURNS TABLE).
DROP FUNCTION IF EXISTS public.org_signing_keys(uuid);
CREATE OR REPLACE FUNCTION public.org_signing_keys(p_org uuid)
RETURNS TABLE(
  key_id text,
  user_id uuid,
  email text,
  label text,
  created_at timestamptz,
  revoked_at timestamptz,
  compromised_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT k.key_id, k.user_id, u.email::text, k.label, k.created_at, k.revoked_at, k.compromised_at
  FROM public.user_signing_keys k
  JOIN public.org_members m ON m.user_id = k.user_id AND m.org_id = p_org
  JOIN auth.users u ON u.id = k.user_id
  ORDER BY u.email, k.created_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.org_signing_keys(uuid) TO authenticated;
