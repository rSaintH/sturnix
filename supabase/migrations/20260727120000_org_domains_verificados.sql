-- Domínios verificados por org (posse provada por email) + auto-join.
--
-- Substitui `orgs.allowed_domains` (texto livre, sem validação e sem prova de
-- posse) pela tabela `org_domains`. Regras:
--   * um domínio VERIFICADO pertence a no máximo uma org (índice único parcial);
--   * cliente nunca escreve `verified_at`/desafio — só a edge function
--     `org-domain` (service role) marca verificado após o clique no link enviado
--     para uma caixa de função (postmaster@, admin@, ...) do próprio domínio;
--   * auto-join só liga em domínio verificado e só entra usuário com email
--     confirmado;
--   * remoção de membro grava bloqueio (`org_member_blocks`) para o auto-join
--     não recolocar a pessoa no próximo login.

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.org_domains (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  domain text NOT NULL,
  verified_at timestamptz,
  verified_email text,
  auto_join boolean NOT NULL DEFAULT false,
  auto_join_role text NOT NULL DEFAULT 'member' CHECK (auto_join_role IN ('admin','member')),
  challenge_email text,
  challenge_token_hash text,
  challenge_sent_at timestamptz,
  challenge_expires_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT org_domains_format_check
    CHECK (domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
);

CREATE UNIQUE INDEX IF NOT EXISTS org_domains_org_domain_key
  ON public.org_domains (org_id, domain);
-- Um domínio verificado só pode estar em uma org.
CREATE UNIQUE INDEX IF NOT EXISTS org_domains_verified_domain_key
  ON public.org_domains (domain) WHERE verified_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS org_domains_challenge_token_key
  ON public.org_domains (challenge_token_hash) WHERE challenge_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS org_domains_auto_join_idx
  ON public.org_domains (domain) WHERE auto_join AND verified_at IS NOT NULL;

ALTER TABLE public.org_domains ENABLE ROW LEVEL SECURITY;

-- Grants por coluna: `challenge_token_hash` nunca sai para o cliente e
-- verified_at/desafio não são graváveis por quem tem só o JWT de usuário.
REVOKE ALL ON public.org_domains FROM authenticated;
GRANT SELECT (id, org_id, domain, verified_at, verified_email, auto_join, auto_join_role,
              challenge_email, challenge_sent_at, challenge_expires_at, created_by, created_at)
  ON public.org_domains TO authenticated;
GRANT INSERT (org_id, domain) ON public.org_domains TO authenticated;
GRANT UPDATE (auto_join, auto_join_role) ON public.org_domains TO authenticated;
GRANT DELETE ON public.org_domains TO authenticated;
GRANT ALL ON public.org_domains TO service_role;

-- SECURITY INVOKER de propósito: precisamos enxergar o role real do chamador
-- (`authenticated` via PostgREST x `service_role` da edge function).
CREATE OR REPLACE FUNCTION public.org_domains_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_privileged boolean := current_user IN ('service_role','postgres','supabase_admin');
BEGIN
  NEW.domain := regexp_replace(lower(btrim(coalesce(NEW.domain, ''))), '^@', '');

  IF TG_OP = 'INSERT' THEN
    IF NOT v_privileged THEN
      NEW.verified_at := NULL;
      NEW.verified_email := NULL;
      NEW.auto_join := false;
      NEW.challenge_email := NULL;
      NEW.challenge_token_hash := NULL;
      NEW.challenge_sent_at := NULL;
      NEW.challenge_expires_at := NULL;
      NEW.created_by := auth.uid();
    END IF;
  ELSE
    IF NOT v_privileged THEN
      NEW.org_id := OLD.org_id;
      NEW.domain := OLD.domain;
      NEW.verified_at := OLD.verified_at;
      NEW.verified_email := OLD.verified_email;
      NEW.challenge_email := OLD.challenge_email;
      NEW.challenge_token_hash := OLD.challenge_token_hash;
      NEW.challenge_sent_at := OLD.challenge_sent_at;
      NEW.challenge_expires_at := OLD.challenge_expires_at;
      NEW.created_by := OLD.created_by;
      NEW.created_at := OLD.created_at;
    END IF;
  END IF;

  IF NEW.auto_join AND NEW.verified_at IS NULL THEN
    RAISE EXCEPTION 'domain_not_verified';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS org_domains_guard ON public.org_domains;
CREATE TRIGGER org_domains_guard
  BEFORE INSERT OR UPDATE ON public.org_domains
  FOR EACH ROW EXECUTE FUNCTION public.org_domains_guard();

DROP POLICY IF EXISTS "org domains select" ON public.org_domains;
DROP POLICY IF EXISTS "org domains insert" ON public.org_domains;
DROP POLICY IF EXISTS "org domains update" ON public.org_domains;
DROP POLICY IF EXISTS "org domains delete" ON public.org_domains;
CREATE POLICY "org domains select" ON public.org_domains FOR SELECT
  USING (public.is_org_member(org_id));
CREATE POLICY "org domains insert" ON public.org_domains FOR INSERT
  WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "org domains update" ON public.org_domains FOR UPDATE
  USING (public.is_org_admin(org_id)) WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "org domains delete" ON public.org_domains FOR DELETE
  USING (public.is_org_admin(org_id));

-- Bloqueio de recontratação automática: quem foi removido (ou saiu) não volta
-- pelo auto-join; só por convite explícito, que limpa o bloqueio.
CREATE TABLE IF NOT EXISTS public.org_member_blocks (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
GRANT SELECT, DELETE ON public.org_member_blocks TO authenticated;
GRANT ALL ON public.org_member_blocks TO service_role;
ALTER TABLE public.org_member_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org blocks select" ON public.org_member_blocks;
DROP POLICY IF EXISTS "org blocks delete" ON public.org_member_blocks;
CREATE POLICY "org blocks select" ON public.org_member_blocks FOR SELECT
  USING (public.is_org_admin(org_id));
CREATE POLICY "org blocks delete" ON public.org_member_blocks FOR DELETE
  USING (public.is_org_admin(org_id));

-- Backfill de orgs.allowed_domains -> org_domains (não verificados).
DO $backfill$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orgs' AND column_name = 'allowed_domains'
  ) THEN
    EXECUTE $sql$
      INSERT INTO public.org_domains (org_id, domain)
      SELECT o.id, regexp_replace(lower(btrim(d)), '^@', '')
      FROM public.orgs o
      CROSS JOIN LATERAL unnest(coalesce(o.allowed_domains, '{}'::text[])) AS d
      WHERE regexp_replace(lower(btrim(d)), '^@', '')
            ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
      ON CONFLICT (org_id, domain) DO NOTHING
    $sql$;
  END IF;
END
$backfill$;

ALTER TABLE public.orgs DROP COLUMN IF EXISTS allowed_domains;

-- Política de domínio da org agora vem de org_domains (verificado ou não).
CREATE OR REPLACE FUNCTION public.org_domain_policy(p_org uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT nullif(array_agg(domain ORDER BY domain), '{}')
  FROM public.org_domains WHERE org_id = p_org;
$$;
GRANT EXECUTE ON FUNCTION public.org_domain_policy(uuid) TO authenticated;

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
  v_domains := public.org_domain_policy(p_org);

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

-- Aceite de convite: exige email confirmado e limpa bloqueio de auto-join.
CREATE OR REPLACE FUNCTION public.accept_org_invite(p_invite_id uuid DEFAULT NULL, p_token text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_inv public.org_invites%ROWTYPE;
  v_email text;
  v_confirmed timestamptz;
  v_domains text[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users u WHERE u.id = auth.uid();
  IF v_confirmed IS NULL THEN RAISE EXCEPTION 'email_not_verified'; END IF;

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

  v_domains := public.org_domain_policy(v_inv.org_id);
  IF v_domains IS NOT NULL
     AND NOT (lower(split_part(v_email, '@', 2)) = ANY (v_domains)) THEN
    RAISE EXCEPTION 'email_domain_not_allowed';
  END IF;

  DELETE FROM public.org_member_blocks WHERE org_id = v_inv.org_id AND user_id = auth.uid();

  INSERT INTO public.org_members (org_id, user_id, role)
  VALUES (v_inv.org_id, auth.uid(), v_inv.role)
  ON CONFLICT (org_id, user_id) DO NOTHING;

  IF v_inv.kind = 'email' THEN
    UPDATE public.org_invites SET accepted_by = auth.uid(), accepted_at = now() WHERE id = v_inv.id;
  END IF;

  RETURN v_inv.org_id;
END;
$$;

-- Auto-join: chamado a cada sessão pelo frontend. Idempotente.
CREATE OR REPLACE FUNCTION public.sync_domain_memberships()
RETURNS SETOF uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text;
  v_confirmed timestamptz;
  v_domain text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users u WHERE u.id = auth.uid();
  -- Só email comprovadamente verificado entra por domínio.
  IF v_confirmed IS NULL OR v_email IS NULL THEN RETURN; END IF;
  v_domain := split_part(v_email, '@', 2);
  IF v_domain = '' THEN RETURN; END IF;

  RETURN QUERY
  WITH ins AS (
    INSERT INTO public.org_members (org_id, user_id, role)
    SELECT d.org_id, auth.uid(), d.auto_join_role
    FROM public.org_domains d
    WHERE d.domain = v_domain
      AND d.verified_at IS NOT NULL
      AND d.auto_join
      AND NOT EXISTS (
        SELECT 1 FROM public.org_member_blocks b
        WHERE b.org_id = d.org_id AND b.user_id = auth.uid()
      )
    ON CONFLICT (org_id, user_id) DO NOTHING
    RETURNING org_id
  )
  SELECT org_id FROM ins;
END;
$$;
GRANT EXECUTE ON FUNCTION public.sync_domain_memberships() TO authenticated;

-- Remoção (ou saída) grava bloqueio junto, de forma atômica.
CREATE OR REPLACE FUNCTION public.remove_org_member(p_org uuid, p_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT (public.is_org_admin(p_org) OR p_user = auth.uid()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  -- protect_last_owner continua valendo (trigger no DELETE).
  DELETE FROM public.org_members WHERE org_id = p_org AND user_id = p_user;
  INSERT INTO public.org_member_blocks (org_id, user_id, blocked_by)
  VALUES (p_org, p_user, auth.uid())
  ON CONFLICT (org_id, user_id) DO NOTHING;
END;
$$;
GRANT EXECUTE ON FUNCTION public.remove_org_member(uuid, uuid) TO authenticated;
