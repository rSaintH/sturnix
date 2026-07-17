-- FASE 2 — RLS multi-org, RPCs de organizações/convites e Storage
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DROP POLICY IF EXISTS "org member select" ON public.orgs;
DROP POLICY IF EXISTS "invited org select" ON public.orgs;
DROP POLICY IF EXISTS "org admin update" ON public.orgs;
DROP POLICY IF EXISTS "org owner delete" ON public.orgs;
CREATE POLICY "org member select" ON public.orgs FOR SELECT USING (public.is_org_member(id));
CREATE POLICY "invited org select" ON public.orgs FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.org_invites i
    WHERE i.org_id = id
      AND i.kind = 'email'
      AND i.accepted_at IS NULL
      AND lower(i.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ));
CREATE POLICY "org admin update" ON public.orgs FOR UPDATE USING (public.is_org_admin(id)) WITH CHECK (public.is_org_admin(id));
CREATE POLICY "org owner delete" ON public.orgs FOR DELETE USING (public.org_role(id) = 'owner');

DROP POLICY IF EXISTS "members select" ON public.org_members;
DROP POLICY IF EXISTS "members admin update" ON public.org_members;
DROP POLICY IF EXISTS "members delete" ON public.org_members;
CREATE POLICY "members select" ON public.org_members FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "members admin update" ON public.org_members FOR UPDATE
  USING (public.is_org_admin(org_id)) WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "members delete" ON public.org_members FOR DELETE
  USING (public.is_org_admin(org_id) OR user_id = auth.uid());

DROP POLICY IF EXISTS "invites admin select" ON public.org_invites;
DROP POLICY IF EXISTS "invites admin delete" ON public.org_invites;
CREATE POLICY "invites admin select" ON public.org_invites FOR SELECT
  USING (
    public.is_org_admin(org_id)
    OR (kind = 'email' AND accepted_at IS NULL
        AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
CREATE POLICY "invites admin delete" ON public.org_invites FOR DELETE USING (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "installation member select" ON public.github_installations;
CREATE POLICY "installation member select" ON public.github_installations FOR SELECT
  USING (public.is_org_member(org_id));

DROP POLICY IF EXISTS "own systems select" ON public.systems;
DROP POLICY IF EXISTS "own systems insert" ON public.systems;
DROP POLICY IF EXISTS "own systems update" ON public.systems;
DROP POLICY IF EXISTS "own systems delete" ON public.systems;
DROP POLICY IF EXISTS "org systems select" ON public.systems;
DROP POLICY IF EXISTS "org systems insert" ON public.systems;
DROP POLICY IF EXISTS "org systems update" ON public.systems;
DROP POLICY IF EXISTS "org systems delete" ON public.systems;
CREATE POLICY "org systems select" ON public.systems FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org systems insert" ON public.systems FOR INSERT
  WITH CHECK (public.is_org_admin(org_id) AND user_id = auth.uid());
CREATE POLICY "org systems update" ON public.systems FOR UPDATE
  USING (public.is_org_admin(org_id)) WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "org systems delete" ON public.systems FOR DELETE USING (public.is_org_admin(org_id));

DROP POLICY IF EXISTS "own tasks select" ON public.tasks;
DROP POLICY IF EXISTS "own tasks insert" ON public.tasks;
DROP POLICY IF EXISTS "own tasks update" ON public.tasks;
DROP POLICY IF EXISTS "own tasks delete" ON public.tasks;
DROP POLICY IF EXISTS "org tasks select" ON public.tasks;
DROP POLICY IF EXISTS "org tasks insert" ON public.tasks;
DROP POLICY IF EXISTS "org tasks update" ON public.tasks;
DROP POLICY IF EXISTS "org tasks delete" ON public.tasks;
CREATE POLICY "org tasks select" ON public.tasks FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org tasks insert" ON public.tasks FOR INSERT
  WITH CHECK (public.is_org_member(org_id) AND user_id = auth.uid());
CREATE POLICY "org tasks update" ON public.tasks FOR UPDATE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)))
  WITH CHECK (public.is_org_member(org_id));
CREATE POLICY "org tasks delete" ON public.tasks FOR DELETE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)));

DROP POLICY IF EXISTS "own attach select" ON public.task_attachments;
DROP POLICY IF EXISTS "own attach insert" ON public.task_attachments;
DROP POLICY IF EXISTS "own attach delete" ON public.task_attachments;
DROP POLICY IF EXISTS "org attach select" ON public.task_attachments;
DROP POLICY IF EXISTS "org attach insert" ON public.task_attachments;
DROP POLICY IF EXISTS "org attach delete" ON public.task_attachments;
CREATE POLICY "org attach select" ON public.task_attachments FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org attach insert" ON public.task_attachments FOR INSERT
  WITH CHECK (public.is_org_member(org_id) AND user_id = auth.uid());
CREATE POLICY "org attach delete" ON public.task_attachments FOR DELETE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)));

DROP POLICY IF EXISTS "own keys select" ON public.api_keys;
DROP POLICY IF EXISTS "own keys insert" ON public.api_keys;
DROP POLICY IF EXISTS "own keys update" ON public.api_keys;
DROP POLICY IF EXISTS "own keys delete" ON public.api_keys;
DROP POLICY IF EXISTS "org keys select" ON public.api_keys;
DROP POLICY IF EXISTS "org keys insert" ON public.api_keys;
DROP POLICY IF EXISTS "org keys update" ON public.api_keys;
DROP POLICY IF EXISTS "org keys delete" ON public.api_keys;
CREATE POLICY "org keys select" ON public.api_keys FOR SELECT
  USING (user_id = auth.uid() OR public.is_org_admin(org_id));
CREATE POLICY "org keys insert" ON public.api_keys FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_org_member(org_id));
CREATE POLICY "org keys update" ON public.api_keys FOR UPDATE
  USING (user_id = auth.uid() OR public.is_org_admin(org_id))
  WITH CHECK (user_id = auth.uid() OR public.is_org_admin(org_id));
CREATE POLICY "org keys delete" ON public.api_keys FOR DELETE
  USING (user_id = auth.uid() OR public.is_org_admin(org_id));

DROP POLICY IF EXISTS "own task events select" ON public.task_events;
DROP POLICY IF EXISTS "org task events select" ON public.task_events;
CREATE POLICY "org task events select" ON public.task_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = task_events.task_id AND public.is_org_member(t.org_id)
  ));

CREATE OR REPLACE FUNCTION public.create_org(p_name text, p_slug text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF p_name IS NULL OR btrim(p_name) = '' THEN RAISE EXCEPTION 'name_required'; END IF;
  IF p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RAISE EXCEPTION 'invalid_slug'; END IF;
  INSERT INTO public.orgs (name, slug, created_by) VALUES (btrim(p_name), p_slug, auth.uid())
  RETURNING id INTO v_org;
  INSERT INTO public.org_members (org_id, user_id, role) VALUES (v_org, auth.uid(), 'owner');
  RETURN v_org;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_org_invite(
  p_org uuid, p_kind text, p_email text DEFAULT NULL, p_role text DEFAULT 'member'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_domains text[];
  v_token text;
  v_id uuid;
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_role NOT IN ('admin','member') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  SELECT allowed_domains INTO v_domains FROM public.orgs WHERE id = p_org;

  IF p_kind = 'link' THEN
    IF v_domains IS NOT NULL THEN RAISE EXCEPTION 'link_invite_blocked_by_domain_policy'; END IF;
    v_token := encode(extensions.gen_random_bytes(24), 'hex');
    INSERT INTO public.org_invites (org_id, kind, role, token_hash, invited_by)
    VALUES (p_org, 'link', p_role, encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid())
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id, 'kind', 'link', 'token', v_token);
  ELSIF p_kind = 'email' THEN
    IF p_email IS NULL OR position('@' in p_email) = 0 THEN RAISE EXCEPTION 'invalid_email'; END IF;
    IF v_domains IS NOT NULL
       AND NOT (lower(split_part(p_email, '@', 2)) = ANY (SELECT lower(d) FROM unnest(v_domains) d)) THEN
      RAISE EXCEPTION 'email_domain_not_allowed';
    END IF;
    INSERT INTO public.org_invites (org_id, kind, email, role, invited_by)
    VALUES (p_org, 'email', lower(p_email), p_role, auth.uid())
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id, 'kind', 'email', 'email', lower(p_email));
  END IF;
  RAISE EXCEPTION 'invalid_kind';
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_org_invite(p_invite_id uuid DEFAULT NULL, p_token text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_inv public.org_invites%ROWTYPE;
  v_email text;
  v_domains text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));

  IF p_token IS NOT NULL THEN
    SELECT * INTO v_inv FROM public.org_invites
    WHERE token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  ELSIF p_invite_id IS NOT NULL THEN
    SELECT * INTO v_inv FROM public.org_invites WHERE id = p_invite_id;
  END IF;

  IF v_inv.id IS NULL THEN RAISE EXCEPTION 'invite_not_found'; END IF;
  IF v_inv.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'invite_already_used'; END IF;
  IF v_inv.expires_at < now() THEN RAISE EXCEPTION 'invite_expired'; END IF;
  IF v_inv.kind = 'email' AND lower(v_inv.email) <> v_email THEN RAISE EXCEPTION 'invite_email_mismatch'; END IF;

  SELECT allowed_domains INTO v_domains FROM public.orgs WHERE id = v_inv.org_id;
  IF v_domains IS NOT NULL
     AND NOT (lower(split_part(v_email, '@', 2)) = ANY (SELECT lower(d) FROM unnest(v_domains) d)) THEN
    RAISE EXCEPTION 'email_domain_not_allowed';
  END IF;

  INSERT INTO public.org_members (org_id, user_id, role)
  VALUES (v_inv.org_id, auth.uid(), v_inv.role)
  ON CONFLICT (org_id, user_id) DO NOTHING;

  IF v_inv.kind = 'email' THEN
    UPDATE public.org_invites SET accepted_by = auth.uid(), accepted_at = now() WHERE id = v_inv.id;
  END IF;

  RETURN v_inv.org_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.org_members_with_email(p_org uuid)
RETURNS TABLE(user_id uuid, role text, created_at timestamptz, email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_member(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT m.user_id, m.role, m.created_at, u.email::text
  FROM public.org_members m
  JOIN auth.users u ON u.id = m.user_id
  WHERE m.org_id = p_org
  ORDER BY m.created_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_org(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_org_invite(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_org_invite(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_members_with_email(uuid) TO authenticated;

DROP POLICY IF EXISTS "org files select" ON storage.objects;
DROP POLICY IF EXISTS "org files insert" ON storage.objects;
DROP POLICY IF EXISTS "org files delete" ON storage.objects;
CREATE POLICY "org files select" ON storage.objects FOR SELECT
  USING (bucket_id = 'task-attachments'
         AND public.is_org_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY "org files insert" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'task-attachments'
              AND public.is_org_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY "org files delete" ON storage.objects FOR DELETE
  USING (bucket_id = 'task-attachments'
         AND public.is_org_member(((storage.foldername(name))[1])::uuid));
