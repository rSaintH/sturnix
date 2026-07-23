-- Status de confiança de uma chave de assinatura, para a UI marcar a task como
-- "assinada" (confiável) vs "assinatura não confiável" (revogada/comprometida/
-- desconhecida). SECURITY DEFINER: a RLS deixa o membro ver só as próprias
-- signing keys; aqui devolvemos só um rótulo, escopado à org e validado.
CREATE OR REPLACE FUNCTION public.signing_key_status(p_org uuid, p_key_id text)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_revoked timestamptz;
  v_compromised timestamptz;
  v_found boolean := false;
BEGIN
  IF NOT public.is_org_member(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  SELECT k.revoked_at, k.compromised_at, true
    INTO v_revoked, v_compromised, v_found
  FROM public.user_signing_keys k
  JOIN public.org_members m ON m.user_id = k.user_id AND m.org_id = p_org
  WHERE k.key_id = p_key_id;
  IF NOT v_found THEN RETURN 'unknown'; END IF;
  IF v_compromised IS NOT NULL THEN RETURN 'compromised'; END IF;
  IF v_revoked IS NOT NULL THEN RETURN 'revoked'; END IF;
  RETURN 'trusted';
END;
$$;

GRANT EXECUTE ON FUNCTION public.signing_key_status(uuid, text) TO authenticated;
