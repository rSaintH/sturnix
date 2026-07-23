-- Marca quando os PRs de distrust já foram abertos para uma chave, para o
-- frontend esconder o botão "Abrir PRs de distrust" depois de aberto.

ALTER TABLE public.user_signing_keys
  ADD COLUMN IF NOT EXISTS distrust_pr_opened_at timestamptz;

-- org_signing_keys passa a devolver distrust_pr_opened_at.
DROP FUNCTION IF EXISTS public.org_signing_keys(uuid);
CREATE OR REPLACE FUNCTION public.org_signing_keys(p_org uuid)
RETURNS TABLE(
  key_id text,
  user_id uuid,
  email text,
  label text,
  created_at timestamptz,
  revoked_at timestamptz,
  compromised_at timestamptz,
  distrust_pr_opened_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT k.key_id, k.user_id, u.email::text, k.label, k.created_at, k.revoked_at,
         k.compromised_at, k.distrust_pr_opened_at
  FROM public.user_signing_keys k
  JOIN public.org_members m ON m.user_id = k.user_id AND m.org_id = p_org
  JOIN auth.users u ON u.id = k.user_id
  ORDER BY u.email, k.created_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.org_signing_keys(uuid) TO authenticated;
