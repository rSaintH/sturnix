# Plano 2 — AgentQueue multi-empresa (orgs, roles e permissões)

Você vai transformar o AgentQueue de single-user para multi-tenant por organizações (orgs). Hoje todo isolamento é `user_id = auth.uid()` via RLS. Ao final deste plano, todo dado de negócio pertence a uma org, usuários têm roles dentro de cada org, e a API dos agentes e o GitHub App ficam escopados por org.

Stack atual (não mudar): Vite + React + TypeScript, TanStack Router/Query, Supabase (Auth via Google OAuth pelo `@former-tool.dev/auth-adapter`, Postgres, Storage, Realtime, Edge Functions em Deno). Edge functions existentes: `agent-api` (autenticada por `X-API-Key`), `github-app` (fluxo de manifest), `github-webhook` (loop de PR).

## Decisões já tomadas (NÃO reabrir, NÃO inventar alternativas)

1. **Roles por org**: `owner`, `admin`, `member`. Sem gate de aprovação de tarefas nesta versão (o modelo do `plano.md` antigo NÃO entra aqui).
   - `member`: vê tudo da org (systems, tasks, eventos); cria tarefas; edita/deleta apenas as próprias tarefas; gerencia as próprias API keys.
   - `admin`: tudo do member + gerencia systems, membros, convites, configurações da org e qualquer tarefa/attachment/API key da org.
   - `owner`: tudo do admin + deletar a org. Toda org tem pelo menos 1 owner, sempre.
2. **Criação de org**: self-serve. Qualquer usuário autenticado pode criar uma org e vira `owner` dela. Usuário pode pertencer a várias orgs.
3. **Entrada de membros**: convite por email **e** link de convite.
   - Uma org pode opcionalmente restringir membros por domínio de email (`allowed_domains`, ex.: `{giacomoni.com.br}`).
   - Com `allowed_domains` definido: link de convite é **bloqueado** (criação retorna erro); só convite por email, e o email convidado precisa ter domínio permitido.
   - Sem `allowed_domains`: ambos os tipos funcionam.
   - **Premissa desta versão**: não há envio de email real. O convite por email fica registrado no banco; quando a pessoa logar (Google OAuth) com aquele email, ela vê o convite pendente e aceita na UI. Envio real de email fica fora de escopo.
4. **GitHub App**: um único App da plataforma (o registrado via manifest). Cada org **instala** esse App nos próprios repositórios; a installation fica vinculada à org (tabela `github_installations`). Credenciais (`github_app_secrets`) continuam globais e acessíveis só por service role.
5. **API keys**: pertencem a um usuário **dentro de uma org** (`user_id` + `org_id`). A chave dá ao agente visibilidade das tarefas da org inteira (modelo de roles simples — member vê tudo). O `user_id` da chave serve para auditoria e revogação.
6. **Dados existentes**: migration cria a org padrão `Giacomoni` (slug `giacomoni`), move todos os systems/tasks/attachments/api_keys para ela. O usuário mais antigo em `auth.users` vira `owner`; demais usuários existentes viram `member`. `allowed_domains` da org padrão nasce `NULL` (configurável depois na UI).

## Regras para o implementador

- Não invente nada fora deste plano. Se algo for ambíguo ou impossível como descrito, PARE e pergunte antes de decidir.
- Implemente as fases na ordem. Ao fim de cada fase: `bun run build` + `bun run lint`, execute o teste manual descrito, e faça um commit descritivo. Não avance com a fase anterior quebrada.
- Migrations SQL sempre em arquivos novos versionados em `supabase/migrations/` (prefixo timestamp no padrão dos existentes). Estilo idempotente (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`) como nas migrations atuais.
- Atualize `src/integrations/supabase/types.ts` manualmente a cada mudança de schema, mantendo o formato gerado existente.
- Mantenha o estilo do código existente (comentários em pt-BR, mesmos padrões de query/erro).
- Não altere o visual/tema (estilo Vercel/GitHub já aprovado).

---

## FASE 1 — Schema: orgs, membros, convites, colunas org_id, backfill

Uma migration nova (ex.: `20260717XXXXXX_fase_orgs_schema.sql`) contendo tudo abaixo, nesta ordem.

### 1.1 Tabelas novas

```sql
CREATE TABLE IF NOT EXISTS public.orgs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  allowed_domains text[],              -- NULL = sem restrição de domínio
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.orgs TO authenticated;
GRANT ALL ON public.orgs TO service_role;
ALTER TABLE public.orgs ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.org_members (
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_members TO authenticated;
GRANT ALL ON public.org_members TO service_role;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.org_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('email','link')),
  email text,                          -- obrigatório quando kind='email'
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  token_hash text UNIQUE,              -- sha256 hex do token; obrigatório quando kind='link'
  invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '14 days',
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'email' AND email IS NOT NULL) OR
    (kind = 'link'  AND token_hash IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS org_invites_org_idx ON public.org_invites (org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS org_invites_email_idx ON public.org_invites (lower(email)) WHERE email IS NOT NULL;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_invites TO authenticated;
GRANT ALL ON public.org_invites TO service_role;
ALTER TABLE public.org_invites ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.github_installations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES public.orgs(id) ON DELETE CASCADE,
  installation_id bigint NOT NULL UNIQUE,
  account_login text,
  installed_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.github_installations TO authenticated;
GRANT ALL ON public.github_installations TO service_role;
ALTER TABLE public.github_installations ENABLE ROW LEVEL SECURITY;
```

### 1.2 Funções helper (SECURITY DEFINER — evitam recursão de RLS)

```sql
CREATE OR REPLACE FUNCTION public.is_org_member(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_members
    WHERE org_id = p_org AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.org_members
    WHERE org_id = p_org AND user_id = auth.uid() AND role IN ('owner','admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.org_role(p_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.org_members
  WHERE org_id = p_org AND user_id = auth.uid();
$$;

GRANT EXECUTE ON FUNCTION public.is_org_member(uuid), public.is_org_admin(uuid), public.org_role(uuid) TO authenticated;
```

### 1.3 Trigger de proteção do último owner

```sql
CREATE OR REPLACE FUNCTION public.protect_last_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid;
  v_was_owner boolean;
BEGIN
  v_org := COALESCE(OLD.org_id, NEW.org_id);
  v_was_owner := (OLD.role = 'owner');
  IF v_was_owner AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') THEN
    IF (SELECT count(*) FROM public.org_members WHERE org_id = v_org AND role = 'owner') <= 1 THEN
      RAISE EXCEPTION 'org must keep at least one owner';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_last_owner ON public.org_members;
CREATE TRIGGER protect_last_owner
  BEFORE UPDATE OR DELETE ON public.org_members
  FOR EACH ROW EXECUTE FUNCTION public.protect_last_owner();
```

Observação: o trigger não impede `DELETE` da org inteira (o `ON DELETE CASCADE` de `orgs` dispara o trigger; para permitir o cascade, o trigger deve deixar passar quando a org não existe mais). Ajuste: no início do trigger, `IF NOT EXISTS (SELECT 1 FROM public.orgs WHERE id = v_org) THEN RETURN COALESCE(NEW, OLD); END IF;`.

### 1.4 Colunas `org_id` nas tabelas existentes

```sql
ALTER TABLE public.systems          ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.tasks            ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.task_attachments ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
ALTER TABLE public.api_keys         ADD COLUMN IF NOT EXISTS org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE;
```

`user_id` das quatro tabelas **permanece** (passa a significar "criador/dono da chave"). `task_events` NÃO ganha `org_id` — a visibilidade deriva da task.

### 1.5 Backfill (org padrão)

```sql
DO $$
DECLARE
  v_org uuid;
  v_owner uuid;
BEGIN
  SELECT id INTO v_org FROM public.orgs WHERE slug = 'giacomoni';
  IF v_org IS NULL THEN
    SELECT id INTO v_owner FROM auth.users ORDER BY created_at ASC LIMIT 1;
    IF v_owner IS NULL THEN RETURN; END IF;  -- banco vazio: nada a migrar

    INSERT INTO public.orgs (name, slug, created_by)
    VALUES ('Giacomoni', 'giacomoni', v_owner)
    RETURNING id INTO v_org;

    INSERT INTO public.org_members (org_id, user_id, role)
    SELECT v_org, u.id, CASE WHEN u.id = v_owner THEN 'owner' ELSE 'member' END
    FROM auth.users u
    ON CONFLICT DO NOTHING;

    UPDATE public.systems          SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.tasks            SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.task_attachments SET org_id = v_org WHERE org_id IS NULL;
    UPDATE public.api_keys         SET org_id = v_org WHERE org_id IS NULL;

    -- installation existente do GitHub App migra para a org padrão
    INSERT INTO public.github_installations (org_id, installation_id, account_login, installed_at)
    SELECT v_org, ga.installation_id, ga.org, COALESCE(ga.installed_at, now())
    FROM public.github_app ga
    WHERE ga.id = 1 AND ga.installation_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
```

### 1.6 NOT NULL + índices + unique por org

```sql
ALTER TABLE public.systems          ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.tasks            ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.task_attachments ALTER COLUMN org_id SET NOT NULL;
ALTER TABLE public.api_keys         ALTER COLUMN org_id SET NOT NULL;

-- slug de system passa a ser único por org (era por usuário)
ALTER TABLE public.systems DROP CONSTRAINT IF EXISTS systems_user_id_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS systems_org_slug_key ON public.systems (org_id, slug);

DROP INDEX IF EXISTS tasks_user_status_idx;
CREATE INDEX IF NOT EXISTS tasks_org_status_idx ON public.tasks (org_id, status, priority DESC, created_at ASC);
CREATE INDEX IF NOT EXISTS api_keys_org_idx ON public.api_keys (org_id);
```

Atenção: o nome real da constraint unique de `systems` pode diferir; descubra com `\d public.systems` (ou consulta a `pg_constraint`) e use o nome correto. Se aplicar via SQL editor do Supabase, valide antes.

### 1.7 `github_app`: remover estado de installation (agora por org)

```sql
ALTER TABLE public.github_app DROP COLUMN IF EXISTS installation_id;
ALTER TABLE public.github_app DROP COLUMN IF EXISTS installed_at;
-- colunas app_id, slug, html_url, org, site_origin permanecem (dados da plataforma)
```

### Teste manual da Fase 1

Aplicar migration num banco com os dados atuais e conferir: org `giacomoni` criada; seu usuário é `owner` em `org_members`; `SELECT count(*) FROM tasks WHERE org_id IS NULL` = 0 (idem systems/attachments/api_keys); app antigo com installation aparece em `github_installations`. Commit: `feat: schema multi-org (orgs, membros, convites) + backfill`.

---

## FASE 2 — RLS multi-org + RPCs de org/convite

Segunda migration (ex.: `20260717XXXXXX_fase_orgs_rls.sql`).

### 2.1 Policies de `orgs`, `org_members`, `org_invites`, `github_installations`

```sql
-- orgs
CREATE POLICY "org member select" ON public.orgs FOR SELECT USING (public.is_org_member(id));
CREATE POLICY "org admin update"  ON public.orgs FOR UPDATE USING (public.is_org_admin(id)) WITH CHECK (public.is_org_admin(id));
CREATE POLICY "org owner delete"  ON public.orgs FOR DELETE USING (public.org_role(id) = 'owner');
-- INSERT de orgs NÃO tem policy: criação só via RPC create_org (SECURITY DEFINER)

-- org_members
CREATE POLICY "members select" ON public.org_members FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "members admin update" ON public.org_members FOR UPDATE
  USING (public.is_org_admin(org_id)) WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "members delete" ON public.org_members FOR DELETE
  USING (public.is_org_admin(org_id) OR user_id = auth.uid());  -- admin remove; membro sai sozinho
-- INSERT só via RPCs (create_org / accept_org_invite)

-- org_invites
CREATE POLICY "invites admin select" ON public.org_invites FOR SELECT
  USING (
    public.is_org_admin(org_id)
    OR (kind = 'email' AND accepted_at IS NULL
        AND lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')))
  );
CREATE POLICY "invites admin delete" ON public.org_invites FOR DELETE USING (public.is_org_admin(org_id));
-- INSERT/aceite só via RPCs

-- github_installations
CREATE POLICY "installation member select" ON public.github_installations FOR SELECT
  USING (public.is_org_member(org_id));
-- escrita só service role (edge functions)
```

### 2.2 Reescrever policies das tabelas de negócio

Dropar TODAS as policies antigas (nomes atuais: `"own systems select"` etc.) e criar:

```sql
-- systems: member lê; admin gerencia
CREATE POLICY "org systems select" ON public.systems FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org systems insert" ON public.systems FOR INSERT
  WITH CHECK (public.is_org_admin(org_id) AND user_id = auth.uid());
CREATE POLICY "org systems update" ON public.systems FOR UPDATE
  USING (public.is_org_admin(org_id)) WITH CHECK (public.is_org_admin(org_id));
CREATE POLICY "org systems delete" ON public.systems FOR DELETE USING (public.is_org_admin(org_id));

-- tasks: member vê tudo da org; cria as próprias; edita/deleta as próprias; admin tudo
CREATE POLICY "org tasks select" ON public.tasks FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org tasks insert" ON public.tasks FOR INSERT
  WITH CHECK (public.is_org_member(org_id) AND user_id = auth.uid());
CREATE POLICY "org tasks update" ON public.tasks FOR UPDATE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)))
  WITH CHECK (public.is_org_member(org_id));
CREATE POLICY "org tasks delete" ON public.tasks FOR DELETE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)));

-- task_attachments: segue a task/org
CREATE POLICY "org attach select" ON public.task_attachments FOR SELECT USING (public.is_org_member(org_id));
CREATE POLICY "org attach insert" ON public.task_attachments FOR INSERT
  WITH CHECK (public.is_org_member(org_id) AND user_id = auth.uid());
CREATE POLICY "org attach delete" ON public.task_attachments FOR DELETE
  USING (public.is_org_member(org_id) AND (user_id = auth.uid() OR public.is_org_admin(org_id)));

-- api_keys: dono gerencia as suas; admin vê/revoga as da org
CREATE POLICY "org keys select" ON public.api_keys FOR SELECT
  USING (user_id = auth.uid() OR public.is_org_admin(org_id));
CREATE POLICY "org keys insert" ON public.api_keys FOR INSERT
  WITH CHECK (user_id = auth.uid() AND public.is_org_member(org_id));
CREATE POLICY "org keys update" ON public.api_keys FOR UPDATE
  USING (user_id = auth.uid() OR public.is_org_admin(org_id))
  WITH CHECK (user_id = auth.uid() OR public.is_org_admin(org_id));
CREATE POLICY "org keys delete" ON public.api_keys FOR DELETE
  USING (user_id = auth.uid() OR public.is_org_admin(org_id));

-- task_events: visibilidade via task
DROP POLICY IF EXISTS "own task events select" ON public.task_events;
CREATE POLICY "org task events select" ON public.task_events FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = task_events.task_id AND public.is_org_member(t.org_id)
  ));
```

### 2.3 RPCs

```sql
-- Criação self-serve de org: cria org + membership owner numa transação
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

-- Criação de convite. Para kind='link' retorna o token em claro (única vez).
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

-- Aceite: por id (convite de email do próprio usuário) OU por token (link)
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

  -- convite de link é reutilizável até expirar; convite de email é de uso único
  IF v_inv.kind = 'email' THEN
    UPDATE public.org_invites SET accepted_by = auth.uid(), accepted_at = now() WHERE id = v_inv.id;
  END IF;

  RETURN v_inv.org_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_org(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_org_invite(uuid, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_org_invite(uuid, text) TO authenticated;
```

Nota: `extensions.digest`/`extensions.gen_random_bytes` vêm do `pgcrypto` (habilitado por padrão no Supabase no schema `extensions`). Se não estiver, adicione `CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;` no topo.

### 2.4 Storage: policies por org

Novas policies em `storage.objects` (mantendo as antigas por `user_id` para arquivos legados):

```sql
CREATE POLICY "org files select" ON storage.objects FOR SELECT
  USING (bucket_id = 'task-attachments'
         AND public.is_org_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY "org files insert" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'task-attachments'
              AND public.is_org_member(((storage.foldername(name))[1])::uuid));
CREATE POLICY "org files delete" ON storage.objects FOR DELETE
  USING (bucket_id = 'task-attachments'
         AND public.is_org_member(((storage.foldername(name))[1])::uuid));
```

Novo padrão de path: `{org_id}/{task_id}/{arquivo}` (inputs) e `{org_id}/{task_id}/output/{arquivo}` (outputs do agente). Arquivos antigos (`{user_id}/...`) continuam acessíveis pelas policies legadas — o cast `::uuid` funciona em ambos e `is_org_member` retorna false para pastas que são user_id, caindo nas policies antigas.

### Teste manual da Fase 2

No SQL editor logado como seu usuário (ou via app): `select create_org('Teste','teste')` funciona e você vira owner; membro de uma org não enxerga dados de outra (criar segunda org com outro usuário e verificar `select * from tasks`); `create_org_invite` com `kind='link'` numa org com `allowed_domains` setado retorna erro `link_invite_blocked_by_domain_policy`. Commit: `feat: RLS multi-org + RPCs de org e convites`.

---

## FASE 3 — Frontend: contexto de org ativa, onboarding e switcher

### 3.1 Hook/contexto `use-org`

Novo arquivo `src/hooks/use-org.tsx`:

- `OrgProvider` (React context) montado dentro do layout autenticado ([route.tsx](src/routes/_authenticated/route.tsx)).
- Carrega via TanStack Query: `supabase.from("org_members").select("role, orgs(id, name, slug, allowed_domains)")` — RLS devolve só as orgs do usuário.
- Estado `activeOrgId` persistido em `localStorage` (`agentqueue.active_org`). Validação: se o id salvo não está nas memberships, seleciona a primeira org; se o usuário não tem nenhuma org, redireciona para `/onboarding`.
- Expõe: `{ orgs, activeOrg, activeRole, setActiveOrg, loading }`. `activeRole` é o `role` da membership ativa (para esconder UI de admin).

### 3.2 Rota `/onboarding`

Novo arquivo `src/routes/_authenticated/onboarding.tsx`:

- Mostra convites de email pendentes do usuário: `supabase.from("org_invites").select("id, role, orgs(name)").is("accepted_at", null)` (a policy já filtra pelos convites do email dele + orgs onde é admin; filtrar client-side `kind === 'email'`). Botão "Aceitar" chama `supabase.rpc("accept_org_invite", { p_invite_id: id })`, seta org ativa, vai para `/dashboard`.
- Formulário "Criar organização": nome + slug (gerar com o helper existente [slug.ts](src/lib/slug.ts)); chama `supabase.rpc("create_org", { p_name, p_slug })`, seta org ativa, vai para `/dashboard`.
- Usuário que já tem org também pode acessar essa rota para criar outra org.

### 3.3 Rota `/invite/$token`

Novo arquivo `src/routes/_authenticated/invite.$token.tsx`: ao montar, chama `supabase.rpc("accept_org_invite", { p_token: token })`; sucesso → seta org ativa e redireciona `/dashboard`; erro → mostra a mensagem (`invite_expired`, `email_domain_not_allowed`, etc.) com botão para `/onboarding`. Usuário não logado que abre o link cai no fluxo de auth existente e volta (o guard de `_authenticated` já cuida disso).

### 3.4 Switcher no header

Em [app-header.tsx](src/components/app-header.tsx): dropdown (componentes ui existentes) com as orgs do usuário, org ativa marcada; trocar chama `setActiveOrg` e invalida todas as queries (`queryClient.invalidateQueries()`); itens finais: "Criar organização" (→ `/onboarding`) e "Configurações da organização" (→ `/org`, só admin/owner).

### 3.5 Escopar as telas existentes pela org ativa

Todas as queries de listagem passam a filtrar `.eq("org_id", activeOrg.id)` (RLS protege, mas o filtro evita misturar orgs na UI) e todos os inserts incluem `org_id`:

- [dashboard.tsx](src/routes/_authenticated/dashboard.tsx): listagens de systems/tasks filtram por org; criação de system (linha ~244) inclui `org_id`; botão de criar system só aparece para `activeRole` admin/owner.
- [new-task.tsx](src/routes/_authenticated/new-task.tsx): insert da task (linha ~102) e dos attachments (linha ~120) incluem `org_id`; path de upload muda de `${user.id}/${task.id}/${f.name}` para `${activeOrg.id}/${task.id}/${f.name}` (linha ~113).
- [api-keys.tsx](src/routes/_authenticated/api-keys.tsx): insert inclui `org_id` (linha ~53); listagem filtra por org ativa.
- [system.$slug.tsx](src/routes/_authenticated/system.$slug.tsx), [task.$id.tsx](src/routes/_authenticated/task.$id.tsx), [insights.tsx](src/routes/_authenticated/insights.tsx): conferir cada query; onde houver filtro implícito por RLS antiga, adicionar filtro por `org_id` da org ativa. Realtime de tasks: adicionar filtro `org_id=eq.{activeOrgId}` no channel, se houver subscription.

### Teste manual da Fase 3

Login → sem org nova criada, cai na org `Giacomoni` (backfill) e dashboard mostra os dados antigos. Criar segunda org pelo switcher → dashboard vazio. Alternar entre orgs troca os dados. Segundo usuário (outra conta Google) → cai em `/onboarding`, cria org própria, não vê nada da sua. Commit: `feat: contexto de org ativa, onboarding e switcher no header`.

---

## FASE 4 — Página de configurações da org (membros, convites, domínio)

Novo arquivo `src/routes/_authenticated/org.tsx` (rota `/org`), acessível só a admin/owner da org ativa (member vê mensagem de acesso negado):

1. **Dados da org**: editar `name`; editar `allowed_domains` (input de domínios separados por vírgula; salvar como array; vazio salva `NULL`). Update direto na tabela `orgs` (policy de admin cobre).
2. **Membros**: lista `org_members` join com email — email do membro não está em tabela pública; resolver assim: criar RPC `org_members_with_email(p_org uuid)` SECURITY DEFINER que valida `is_org_member(p_org)` e retorna `user_id, role, created_at, email` lendo `auth.users`. (Adicionar na migration da fase 2 ou numa nova.) Ações por linha (só admin): mudar role (select owner/admin/member — update em `org_members`), remover membro (delete). Erros do trigger de último owner devem aparecer como toast.
3. **Convites**:
   - Form convite por email: email + role → `rpc create_org_invite(p_org, 'email', email, role)`. Lista convites pendentes com botão de cancelar (delete).
   - Botão "Gerar link de convite" (+ role): `rpc create_org_invite(p_org, 'link', null, role)` → mostrar `{origin}/invite/{token}` com copiar; avisar que o token não será mostrado de novo. Se a org tem `allowed_domains`, esconder/desabilitar este botão (e tratar o erro do RPC).
4. **Zona de perigo** (só owner): deletar a org (confirm dialog digitando o slug; delete em `orgs`).

### Teste manual da Fase 4

Convidar por email um segundo usuário → ele loga e aceita no `/onboarding` → aparece como member. Trocar role para admin funciona. Setar `allowed_domains = giacomoni.com.br` → gerar link bloqueado, convite de email para gmail.com recusado. Tentar rebaixar o único owner → erro. Commit: `feat: página de configurações da org (membros, convites, domínio)`.

---

## FASE 5 — agent-api escopada por org

Alterações em [agent-api/index.ts](supabase/functions/agent-api/index.ts):

1. `resolveUserFromKey` (linha ~38): select vira `"id, user_id, org_id, revoked"`; retorna `{ userId, orgId, sb }`.
2. **Todos** os filtros `.eq("user_id", userId)` em queries de `systems` e `tasks` viram `.eq("org_id", orgId)` (linhas ~124, ~146, ~188, ~209, ~237, ~292, ~321, ~341, ~403 e o helper `taskStateError` linha ~66 — trocar o parâmetro `userId` por `orgId`).
3. `POST /tasks/:id/output-attachment`: `storagePath` vira `` `${orgId}/${taskId}/output/${fileName}` `` (linha ~368); o insert em `task_attachments` inclui `org_id: orgId` e mantém `user_id: userId` (dono da chave, para auditoria).
4. Comentário do topo do arquivo: atualizar para "filtradas por org_id resolvido a partir da chave".
5. Nada muda no contrato HTTP dos agentes (mesmos endpoints, mesmos campos) — só o escopo dos dados.

Frontend [docs.tsx](src/routes/_authenticated/docs.tsx): revisar o texto da documentação da API se mencionar escopo por usuário; ajustar para "as tarefas da sua organização".

### Teste manual da Fase 5

Criar API key na org A; `curl` em `GET /tasks` retorna tarefas da org A inteira (inclusive de outros membros); claim/complete/fail/release funcionam; key da org A não enxerga tarefa da org B (404). Commit: `feat: agent-api escopada por org_id`.

---

## FASE 6 — GitHub App por org (installation + webhook)

### 6.1 [github-app/index.ts](supabase/functions/github-app/index.ts)

- `/callback` (criação via manifest — acontece uma única vez, pela plataforma): manter como está, mas o `state` passa a ser `"{site_origin}::{org_id}"`. Após gravar credenciais, redirecionar para `https://github.com/apps/{slug}/installations/new?state={org_id}` (repassa a org).
- `/setup`: além de `installation_id`, ler `state` (= `org_id`). Se ambos presentes: `upsert` em `github_installations` `{ org_id, installation_id, account_login: null, installed_at: now }` com `onConflict: "org_id"`. NÃO gravar mais `installation_id` em `github_app`. Redirect final: `{site_origin}/github?installed=1` (site_origin continua vindo de `github_app.site_origin`).
- Caso `state` ausente (instalação iniciada fora do app): renderizar página pedindo para refazer a instalação a partir da página `/github` do AgentQueue.

### 6.2 [github-webhook/index.ts](supabase/functions/github-webhook/index.ts)

- Evento `installation` com `action === "deleted"`: `delete from github_installations where installation_id = inst.id` (substitui o update em `github_app`, linhas ~106-109).
- Bloco de auto-upsert de installation (linhas ~110-118): substituir por update de `account_login` quando a row já existe: `update github_installations set account_login = inst.account.login where installation_id = inst.id`. NÃO criar row sem org conhecida.
- Eventos `pull_request`: resolver a org antes de buscar a task: `select org_id from github_installations where installation_id = payload.installation.id`. Se não achar, responder `{ ok: true, ignored: "unknown_installation" }`. Adicionar `.eq("org_id", orgId)` nas duas buscas de task por `pr_url` (linhas ~131-140). Resto do fluxo (idempotência por delivery, transições `in_review → completed` / requeue) inalterado.

### 6.3 [github.tsx](src/routes/_authenticated/github.tsx)

- Status de instalação passa a vir de `github_installations` filtrado pela org ativa (não mais de `github_app.installation_id`).
- Link de instalar: `https://github.com/apps/{appSlug}/installations/new?state={activeOrg.id}` (o GitHub repassa `state` para a setup URL).
- Fluxo de criar o App via manifest (primeira vez da plataforma): manter, incluindo `org_id` da org ativa no `state` conforme 6.1. Visível só para admin/owner.
- Mostrar `account_login` e data de instalação da org ativa quando instalado.

### Teste manual da Fase 6

Org A instala o App num repositório → row em `github_installations` com org A; task da org A com PR entra `in_review` e o merge do PR completa a task; org B sem installation vê o botão de instalar; desinstalar no GitHub remove a row (evento `installation.deleted`). Commit: `feat: GitHub App com installation por org`.

---

## Fora de escopo desta versão (não implementar)

- Envio real de emails de convite.
- Gate de aprovação de tarefas / roles requester-approver (plano.md antigo).
- Billing/planos por org.
- Migração dos arquivos legados do Storage para paths de org (policies legadas cobrem leitura).
- Restrição de API key por sistema específico.

## Ordem de commits esperada

1. `feat: schema multi-org (orgs, membros, convites) + backfill`
2. `feat: RLS multi-org + RPCs de org e convites`
3. `feat: contexto de org ativa, onboarding e switcher no header`
4. `feat: página de configurações da org (membros, convites, domínio)`
5. `feat: agent-api escopada por org_id`
6. `feat: GitHub App com installation por org`
