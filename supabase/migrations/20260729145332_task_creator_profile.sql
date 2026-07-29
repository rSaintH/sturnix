-- Exposes the safe provenance metadata needed on the task detail page.
-- auth.users is intentionally read through this narrow function: callers must
-- belong to the task's organization, and private auth metadata is never
-- returned.
CREATE FUNCTION public.task_creator_profile(p_task uuid)
RETURNS TABLE(
  creator_user_id uuid,
  creator_email text,
  creator_role text,
  creator_member_since timestamptz,
  creator_account_created_at timestamptz,
  signer_user_id uuid,
  signer_email text,
  signer_role text,
  signer_key_id text,
  signer_key_label text,
  signer_key_created_at timestamptz,
  signer_key_revoked_at timestamptz,
  signer_key_compromised_at timestamptz,
  signer_key_distrust_pr_opened_at timestamptz,
  signer_public_key text,
  signer_key_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    creator.id,
    creator.email::text,
    creator_member.role,
    creator_member.created_at,
    creator.created_at,
    signer.id,
    signer.email::text,
    signer_member.role,
    task.signer_key_id,
    signing_key.label,
    signing_key.created_at,
    signing_key.revoked_at,
    signing_key.compromised_at,
    signing_key.distrust_pr_opened_at,
    signing_key.public_key,
    CASE
      WHEN task.prompt_sig IS NULL OR task.signer_key_id IS NULL THEN 'unsigned'
      WHEN signing_key.key_id IS NULL THEN 'unknown'
      WHEN signing_key.compromised_at IS NOT NULL THEN 'compromised'
      WHEN signing_key.revoked_at IS NOT NULL THEN 'revoked'
      ELSE 'trusted'
    END
  FROM public.tasks AS task
  JOIN auth.users AS creator
    ON creator.id = task.user_id
  LEFT JOIN public.org_members AS creator_member
    ON creator_member.org_id = task.org_id
   AND creator_member.user_id = creator.id
  LEFT JOIN public.user_signing_keys AS signing_key
    ON signing_key.key_id = task.signer_key_id
  LEFT JOIN auth.users AS signer
    ON signer.id = signing_key.user_id
  LEFT JOIN public.org_members AS signer_member
    ON signer_member.org_id = task.org_id
   AND signer_member.user_id = signer.id
  WHERE task.id = p_task
    AND auth.uid() IS NOT NULL
    AND public.is_org_member(task.org_id)
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.task_creator_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.task_creator_profile(uuid) TO authenticated;
