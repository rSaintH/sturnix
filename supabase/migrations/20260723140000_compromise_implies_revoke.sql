-- Comprometer uma chave também a REVOGA. Uma chave comprometida é mais forte
-- que revogada (nunca mais deve ser usada), então deve sair da contagem de
-- chaves ativas — senão o dono fica travado para registrar um novo dispositivo
-- (a RLS de insert exige AAL2 enquanto existir chave com revoked_at IS NULL).
-- O tag "comprometida" na UI continua (deriva de compromised_at, não de revoked_at).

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
  SET compromised_at = now(),
      revoked_at = coalesce(k.revoked_at, now())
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

-- Backfill: chaves já marcadas comprometidas mas ainda não revogadas.
UPDATE public.user_signing_keys
SET revoked_at = compromised_at
WHERE compromised_at IS NOT NULL AND revoked_at IS NULL;
