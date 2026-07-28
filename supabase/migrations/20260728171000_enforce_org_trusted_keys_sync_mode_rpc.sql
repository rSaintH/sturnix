-- A policy existente permite que admins atualizem dados gerais da organização.
-- Este campo sensível, porém, só pode mudar pela RPC que valida admin + AAL2.
CREATE OR REPLACE FUNCTION public.guard_org_trusted_keys_sync_mode()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF NEW.trusted_keys_sync_mode IS DISTINCT FROM OLD.trusted_keys_sync_mode
     AND coalesce(
       current_setting('sturnix.trusted_keys_sync_mode_authorized', true),
       'false'
     ) <> 'true'
  THEN
    RAISE EXCEPTION 'sync_mode_rpc_required';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_org_trusted_keys_sync_mode() FROM PUBLIC;

DROP TRIGGER IF EXISTS guard_org_trusted_keys_sync_mode ON public.orgs;
CREATE TRIGGER guard_org_trusted_keys_sync_mode
  BEFORE UPDATE OF trusted_keys_sync_mode ON public.orgs
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_org_trusted_keys_sync_mode();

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

  PERFORM set_config('sturnix.trusted_keys_sync_mode_authorized', 'true', true);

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
