-- Papel não técnico "requester", aprovação manual de tarefas e preferências
-- de notificação. As garantias críticas vivem no banco: a UI apenas reflete
-- estas regras.

ALTER TABLE public.org_members DROP CONSTRAINT IF EXISTS org_members_role_check;
ALTER TABLE public.org_members
  ADD CONSTRAINT org_members_role_check
  CHECK (role IN ('owner', 'admin', 'member', 'requester'));

ALTER TABLE public.org_invites DROP CONSTRAINT IF EXISTS org_invites_role_check;
ALTER TABLE public.org_invites
  ADD CONSTRAINT org_invites_role_check
  CHECK (role IN ('admin', 'member', 'requester'));

ALTER TABLE public.org_domains DROP CONSTRAINT IF EXISTS org_domains_auto_join_role_check;
ALTER TABLE public.org_domains
  ADD CONSTRAINT org_domains_auto_join_role_check
  CHECK (auto_join_role IN ('admin', 'member', 'requester'));

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (
    status IN (
      'awaiting_approval',
      'pending',
      'in_progress',
      'in_review',
      'completed',
      'failed'
    )
  );

ALTER TABLE public.org_members
  ADD COLUMN IF NOT EXISTS auto_approve_tasks boolean NOT NULL DEFAULT false;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS notify_on_completion boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS completion_notification_mode text NOT NULL DEFAULT 'pr_opened';

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_completion_notification_mode_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_completion_notification_mode_check
  CHECK (completion_notification_mode IN ('pr_opened', 'merged'));

CREATE INDEX IF NOT EXISTS tasks_awaiting_approval_idx
  ON public.tasks (org_id, system_id, priority DESC, created_at ASC)
  WHERE status = 'awaiting_approval';

-- Toda inserção autenticada começa no estado correto mesmo que um cliente tente
-- enviar outro status. O modo de email fica congelado na criação para que uma
-- troca posterior de cargo não mude silenciosamente o contrato da tarefa.
CREATE OR REPLACE FUNCTION public.set_task_initial_access_rules()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_auto_approve boolean;
BEGIN
  SELECT m.role, m.auto_approve_tasks
    INTO v_role, v_auto_approve
  FROM public.org_members AS m
  WHERE m.org_id = NEW.org_id
    AND m.user_id = NEW.user_id;

  NEW.completion_notification_mode :=
    CASE WHEN v_role = 'requester' THEN 'merged' ELSE 'pr_opened' END;
  NEW.status :=
    CASE
      WHEN v_role = 'requester' AND NOT coalesce(v_auto_approve, false)
        THEN 'awaiting_approval'
      ELSE 'pending'
    END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_task_initial_access_rules ON public.tasks;
CREATE TRIGGER set_task_initial_access_rules
  BEFORE INSERT ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.set_task_initial_access_rules();

-- Um solicitante não consegue promover a própria tarefa por REST. Reaberturas
-- feitas pelo próprio solicitante também voltam para aprovação; transições do
-- agente/service_role continuam válidas.
CREATE OR REPLACE FUNCTION public.enforce_requester_task_transitions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_auto_approve boolean;
BEGIN
  IF auth.uid() IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF public.is_org_admin(OLD.org_id) THEN
    RETURN NEW;
  END IF;

  SELECT m.role, m.auto_approve_tasks
    INTO v_role, v_auto_approve
  FROM public.org_members AS m
  WHERE m.org_id = OLD.org_id
    AND m.user_id = auth.uid();

  IF OLD.status = 'awaiting_approval' THEN
    RAISE EXCEPTION 'task_approval_required';
  END IF;

  IF v_role = 'requester' THEN
    IF NEW.status = 'pending' THEN
      NEW.status :=
        CASE
          WHEN coalesce(v_auto_approve, false) THEN 'pending'
          ELSE 'awaiting_approval'
        END;
    ELSE
      RAISE EXCEPTION 'requester_cannot_change_task_status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_requester_task_transitions ON public.tasks;
CREATE TRIGGER enforce_requester_task_transitions
  BEFORE UPDATE OF status ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_requester_task_transitions();

-- Aprovação explícita, atômica e limitada a admin/owner.
CREATE OR REPLACE FUNCTION public.approve_task(p_task uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.tasks AS t
  SET status = 'pending'
  WHERE t.id = p_task
    AND t.status = 'awaiting_approval'
    AND public.is_org_admin(t.org_id);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'task_not_awaiting_approval_or_forbidden';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.approve_task(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_task(uuid) TO authenticated;

-- Solicitantes podem consultar sistemas para abrir tarefas, mas nunca criar,
-- alterar ou remover sistemas (as políticas existentes já exigem admin).
-- Chaves de API também ficam bloqueadas no Data API, além de ocultas na UI.
DROP POLICY IF EXISTS "org keys select" ON public.api_keys;
DROP POLICY IF EXISTS "org keys insert" ON public.api_keys;
DROP POLICY IF EXISTS "org keys update" ON public.api_keys;
DROP POLICY IF EXISTS "org keys delete" ON public.api_keys;
CREATE POLICY "org keys select" ON public.api_keys FOR SELECT
  TO authenticated
  USING (
    public.org_role(org_id) <> 'requester'
    AND (user_id = (SELECT auth.uid()) OR public.is_org_admin(org_id))
  );
CREATE POLICY "org keys insert" ON public.api_keys FOR INSERT
  TO authenticated
  WITH CHECK (
    public.org_role(org_id) <> 'requester'
    AND user_id = (SELECT auth.uid())
    AND public.is_org_member(org_id)
  );
CREATE POLICY "org keys update" ON public.api_keys FOR UPDATE
  TO authenticated
  USING (
    public.org_role(org_id) <> 'requester'
    AND (user_id = (SELECT auth.uid()) OR public.is_org_admin(org_id))
  )
  WITH CHECK (
    public.org_role(org_id) <> 'requester'
    AND (user_id = (SELECT auth.uid()) OR public.is_org_admin(org_id))
  );
CREATE POLICY "org keys delete" ON public.api_keys FOR DELETE
  TO authenticated
  USING (
    public.org_role(org_id) <> 'requester'
    AND (user_id = (SELECT auth.uid()) OR public.is_org_admin(org_id))
  );

CREATE OR REPLACE FUNCTION public.revoke_api_keys_for_requester()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.role = 'requester' AND OLD.role IS DISTINCT FROM NEW.role THEN
    UPDATE public.api_keys
    SET revoked = true
    WHERE org_id = NEW.org_id
      AND user_id = NEW.user_id
      AND NOT revoked;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_api_keys_for_requester() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS revoke_api_keys_for_requester ON public.org_members;
CREATE TRIGGER revoke_api_keys_for_requester
  AFTER UPDATE OF role ON public.org_members
  FOR EACH ROW
  EXECUTE FUNCTION public.revoke_api_keys_for_requester();

-- Convites passam a aceitar o novo papel.
CREATE OR REPLACE FUNCTION public.create_org_invite(
  p_org uuid,
  p_kind text,
  p_email text DEFAULT NULL,
  p_role text DEFAULT 'member'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_domains text[];
  v_token text;
  v_id uuid;
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  IF p_role NOT IN ('admin', 'member', 'requester') THEN RAISE EXCEPTION 'invalid_role'; END IF;
  v_domains := public.org_domain_policy(p_org);

  IF p_kind = 'link' THEN
    IF v_domains IS NOT NULL THEN RAISE EXCEPTION 'link_invite_blocked_by_domain_policy'; END IF;
    v_token := encode(extensions.gen_random_bytes(24), 'hex');
    INSERT INTO public.org_invites (org_id, kind, role, token_hash, invited_by)
    VALUES (
      p_org,
      'link',
      p_role,
      encode(extensions.digest(v_token, 'sha256'), 'hex'),
      auth.uid()
    )
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('id', v_id, 'kind', 'link', 'token', v_token);
  ELSIF p_kind = 'email' THEN
    IF p_email IS NULL OR position('@' in p_email) = 0 THEN RAISE EXCEPTION 'invalid_email'; END IF;
    IF v_domains IS NOT NULL
       AND NOT (lower(split_part(p_email, '@', 2)) = ANY (v_domains)) THEN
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
REVOKE ALL ON FUNCTION public.create_org_invite(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_org_invite(uuid, text, text, text) TO authenticated;

-- A tela de membros precisa da exceção individual de autoaprovação. Como a
-- função lê auth.users, SECURITY DEFINER é necessário; o check interno limita
-- a execução a administradores da própria organização.
DROP FUNCTION IF EXISTS public.org_members_with_email(uuid);
CREATE FUNCTION public.org_members_with_email(p_org uuid)
RETURNS TABLE(
  user_id uuid,
  role text,
  created_at timestamptz,
  email text,
  auto_approve_tasks boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_org_admin(p_org) THEN RAISE EXCEPTION 'forbidden'; END IF;
  RETURN QUERY
  SELECT m.user_id, m.role, m.created_at, u.email::text, m.auto_approve_tasks
  FROM public.org_members AS m
  JOIN auth.users AS u ON u.id = m.user_id
  WHERE m.org_id = p_org
  ORDER BY m.created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.org_members_with_email(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.org_members_with_email(uuid) TO authenticated;
