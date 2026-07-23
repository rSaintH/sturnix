-- Item 2: admin/owner enxergam as chaves de assinatura dos membros da org.
-- Não abre RLS ampla em user_signing_keys (cada um segue vendo só as próprias);
-- expõe via RPC SECURITY DEFINER escopada e validada por is_org_admin.
-- Base para o item 5 (marcar comprometida).

CREATE OR REPLACE FUNCTION public.org_signing_keys(p_org uuid)
RETURNS TABLE(
  key_id text,
  user_id uuid,
  email text,
  label text,
  created_at timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT k.key_id, k.user_id, u.email::text, k.label, k.created_at, k.revoked_at
  FROM public.user_signing_keys k
  JOIN public.org_members m ON m.user_id = k.user_id AND m.org_id = p_org
  JOIN auth.users u ON u.id = k.user_id
  ORDER BY u.email, k.created_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.org_signing_keys(uuid) TO authenticated;
