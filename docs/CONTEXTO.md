# Sturnix — contexto do sistema (leia antes de qualquer integração)

Este documento explica **como o sistema funciona** para agentes que forem trabalhar
nele. Leia por inteiro antes de mexer em schema, RLS, edge functions ou frontend.
Integrações externas específicas (ex.: intake por Google Chat) **não** fazem parte
deste documento — aqui é só o núcleo do produto.

---

## 1. O que é

Sturnix é uma **fila de tarefas para agentes de código** (Claude Code / Codex),
multi-tenant por organização. Humanos criam tarefas pela interface web; agentes
consomem e concluem via API (edge functions do Supabase), com loop de PR no GitHub e
observabilidade de execução.

- Consumidor da fila = **máquina** (agente), não pessoa. `claim` é atômico.
- Todo dado de negócio pertence a uma **org**. Usuários têm **roles** por org.

## 2. Stack (não trocar)

- Frontend: **Vite + React + TypeScript**, **TanStack Router** (file-based em
  `src/routes/`) + **TanStack Query**.
- Backend: **Supabase** — Auth (Google OAuth **nativo**), Postgres, Storage,
  Realtime, Edge Functions (**Deno**).
- Deploy do frontend: Vercel (as env `VITE_SUPABASE_URL` e
  `VITE_SUPABASE_PUBLISHABLE_KEY` precisam estar setadas lá; senão cai no fallback do
  projeto antigo em [supabase-browser.ts](../src/lib/supabase-browser.ts)).

## 3. Projeto Supabase

- Projeto atual: **sturnix**, ref `udljbavgkwtikshrejei`
  (`https://udljbavgkwtikshrejei.supabase.co`).
- Este repo foi derivado de `agent-whisperer-queue` (single-user). A rewrite
  multi-org está especificada em [docs/plano2.md](plano2.md) — leitura obrigatória
  para entender decisões de orgs/roles/RLS.
- Todas as edge functions têm `verify_jwt = false` em
  [supabase/config.toml](../supabase/config.toml) — cada função valida sua própria
  autenticação.

## 4. Modelo multi-org

Tabelas de identidade:

- `orgs` — `id, name, slug (único), created_by, created_at`.
- `org_domains` — domínios da org. `domain` (normalizado, com CHECK de formato),
  `verified_at/verified_email`, `auto_join/auto_join_role`, campos de desafio
  (`challenge_email`, `challenge_token_hash`, `challenge_expires_at`). Sem linha
  = org sem restrição de domínio.
- `org_member_blocks` — `(org_id, user_id)`. Quem foi removido (ou saiu) não
  volta pelo auto-join; aceitar convite limpa o bloqueio.
- `org_members` — `(org_id, user_id) PK, role`. Roles: **owner / admin / member**.
  - `member`: vê tudo da org; cria tarefas; edita/deleta só as próprias; gerencia as
    próprias API keys.
  - `admin`: tudo do member + gerencia systems, membros, convites, config da org e
    qualquer tarefa/attachment/key da org.
  - `owner`: tudo do admin + deletar a org. Toda org mantém **≥1 owner** (trigger
    `protect_last_owner`).
- `org_invites` — convite por `email` **ou** `link` (token hash). Domínio
  cadastrado em `org_domains` bloqueia link e restringe email por domínio.
- `github_installations` — instalação do GitHub App vinculada a uma org.

Criação de org é **self-serve** (qualquer usuário autenticado cria e vira owner;
pode pertencer a várias orgs).

### Acesso ao site vs. acesso à org

- **Site não é restrito por domínio.** Qualquer conta Google loga
  ([auth.tsx](../src/routes/auth.tsx) — sem `hd`, sem gate). Não reintroduza trava de
  domínio global.
- **Org pode se restringir** por `org_domains` (feature opcional, por org). É o
  único mecanismo de domínio; mantê-lo.

### Domínio verificado e auto-join

- Admin cadastra o domínio (nasce **não verificado**) e pede verificação. A edge
  function `org-domain` envia, via **Resend**, um link para uma caixa de função do
  próprio domínio (`postmaster@`, `admin@`, `administrator@`, `hostmaster@`,
  `webmaster@` — só essas). O clique marca `verified_at`.
- Um domínio **verificado** pertence a no máximo uma org (índice único parcial
  `org_domains_verified_domain_key`).
- Cliente **nunca** escreve `verified_at`, `auto_join` sem verificação, nem os campos
  de desafio: grants por coluna + trigger `org_domains_guard` (só `service_role`
  escreve o resto). `challenge_token_hash` não é legível pelo `authenticated`.
- Com `auto_join` ligado, o RPC `sync_domain_memberships()` (chamado uma vez por
  sessão em [use-org.tsx](../src/hooks/use-org.tsx)) insere o membro se o email
  estiver **confirmado** (`auth.users.email_confirmed_at`) e não houver bloqueio.
- Remoção de membro passa pelo RPC `remove_org_member` (delete + bloqueio atômicos).
- Secrets usados por `org-domain` e `agent-api`: `RESEND_API_KEY`, `RESEND_FROM`
  (remetente em domínio verificado no Resend) e `SITE_ORIGIN` (origem dos links).

## 5. Tabelas de negócio (todas com `org_id`)

`systems`, `tasks`, `task_attachments`, `api_keys`, `system_deployments` — todas têm `org_id NOT NULL`.
`task_events` **não** tem `org_id` (visibilidade deriva da task).

- `systems` — um repo/projeto. Colunas: `name, slug (único por org), repo,
require_pr, org_id, user_id`.
- `tasks` — `title, prompt, priority, status, system_id, org_id, user_id` + campos de
  observabilidade (`agent_name, model, pr_url, branch, commit_sha, files_touched,
git_diff_stat, tokens_used, duration_seconds, ...`).
- `task_attachments` — arquivos da task; `storage_path` no bucket
  `task-attachments`. Path: `{org_id}/{task_id}/{arquivo}` (inputs) e
  `{org_id}/{task_id}/output/{arquivo}` (outputs do agente).
- `api_keys` — `user_id + org_id`. A chave dá ao agente visão das tarefas da **org
  inteira**. `user_id` = dono (auditoria/revogação). Prefixo da chave: `aq_...`
  (contrato funcional — não renomear).
- `system_deployments` — cache dos deployments Vercel descobertos pela API de
  Deployments do GitHub. O vínculo é automático pelo `systems.repo`; clientes só
  leem, e `github-app`/`github-webhook` escrevem com service role.

### RLS

Helpers `SECURITY DEFINER` evitam recursão: `is_org_member(uuid)`,
`is_org_admin(uuid)`, `org_role(uuid)`. Padrão geral:

- SELECT de dados da org → `is_org_member(org_id)`.
- Gerência (systems, config) → `is_org_admin(org_id)`.
- Tasks/attachments/keys: dono (`user_id = auth.uid()`) ou admin.

RPCs: `create_org`, `create_org_invite`, `accept_org_invite`,
`org_members_with_email`, `org_domain_policy`, `sync_domain_memberships`,
`remove_org_member` (todas SECURITY DEFINER, validam permissão internamente).

## 6. Ciclo de vida da task

```
pending ──claim──▶ in_progress ──complete──▶ completed        (system sem require_pr)
                     │
                     └─complete c/ pr_url─▶ in_review ──PR merge──▶ completed
                                              └──PR fechado s/ merge──▶ pending

in_progress ──fail──▶ failed        in_progress ──release──▶ pending
```

- Fila visível ao agente = `status = pending`. `claim` é **atômico** (409 se outro
  levou).
- `require_pr = true` no system: `complete` exige `pr_url` (senão 422); task fica
  `in_review` e o `github-webhook` conclui no merge; PR fechado sem merge devolve à
  fila.
- Na transição de `in_progress` para `in_review` ou `completed`, `agent-api` envia
  ao email do criador (`tasks.user_id` → Auth) uma notificação via Resend. O link
  para `/task/{id}` aparece como botão e usa chave de idempotência por execução.
- **Várias tasks, um único PR**: várias tarefas podem compartilhar o mesmo
  `pr_url`/`branch`. Cada `complete` reusa a mesma URL/branch; no merge (ou no fechamento
  sem merge) o `github-webhook` transiciona **todas** as tasks daquele `pr_url` de uma vez
  (busca por `.in("pr_url", ...)`, não `maybeSingle`). Idempotência do webhook é por
  `(task_id, github_delivery)` em `task_events` — uma entrega grava um evento por task.
  Só agrupa tasks do **mesmo system/repo** (um branch/PR não cruza repositórios).

## 7. Edge functions

| Função           | Auth                                          | Papel                                                                                               |
| ---------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `agent-api`      | header `X-API-Key` (`aq_...`)                 | API dos agentes, escopada por `org_id`; notifica o criador por email ao terminar                    |
| `github-webhook` | HMAC `X-Hub-Signature-256`                    | Eventos `pull_request`/`installation`/`deployment_status`; transiciona tasks e atualiza deployments |
| `github-app`     | redirects do GitHub ou JWT Supabase na action | Criação (manifest), `/setup`, lista de repos e sync de deployments por sistema                      |
| `org-domain`     | JWT Supabase (admin da org) ou token do link  | Verificação de posse de domínio por email (Resend): `send_challenge` e `GET /verify?token=`         |

`agent-api` — endpoints (contrato HTTP estável):

- `GET /systems`, `GET /tasks`, `GET /tasks/:id`
- `POST /tasks/:id/claim`, `/complete`, `/fail`, `/release`, `/output-attachment`

Tudo filtrado por `org_id` da chave (a chave enxerga a org inteira, inclusive tasks
de outros membros). Templates de CLAUDE.md/AGENTS.md por projeto ficam na página
`/docs` do site.

## 8. GitHub App fixo da plataforma

Um **único App** da plataforma; cada org **instala** nos próprios repos.

- Credenciais globais em `github_app` (app_id, slug, site_origin) e
  `github_app_secrets` (pem, webhook_secret, client_id, client_secret) — **só service
  role** lê.
- App atual: slug `sturnix`, app_id `4347842`. Instalação por org grava
  `github_installations{org_id, installation_id}`.
- Fluxo: `/github` → "Instalar" →
  `github.com/apps/{slug}/installations/new?state={org_id}` → GitHub chama a Setup URL
  (`.../functions/v1/github-app/setup`) → upsert da installation.
- `github_app.site_origin` é usado no redirect pós-install. Em produção, apontar para
  a URL do Vercel (hoje pode estar `http://localhost:8080`).
- Permissões mínimas do App: `metadata:read`, `pull_requests:read` e
  `deployments:read`; eventos: `pull_request` e `deployment_status`. Apps já criados
  precisam aprovar a permissão/evento novos uma vez nas configurações do GitHub.
- O frontend chama `github-app { action: "sync_deployments", org_id, system_id }`.
  A função valida sessão e membership, encontra a installation que contém o repo,
  lê deployments/statuses criados pela Vercel e atualiza `system_deployments`.

## 9. Autenticação

- Login: `supabase.auth.signInWithOAuth({ provider: "google", ... })` **nativo**.
- Google OAuth precisa estar habilitado no projeto Supabase + redirect
  `https://<ref>.supabase.co/auth/v1/callback` no OAuth client do Google +
  `site_url`/`uri_allow_list` cobrindo a origem do app.

## 10. Frontend

- Guard: [_authenticated/route.tsx](../src/routes/_authenticated/route.tsx) só checa
  sessão (sem gate de domínio). Layout monta `OrgProvider`.
- Org ativa: [hooks/use-org.tsx](../src/hooks/use-org.tsx). Persistida em
  `localStorage` (`agentqueue.active_org`). Sem org → `/onboarding`. Expõe
  `{ orgs, activeOrg, activeRole, setActiveOrg, loading }`.
- Toda listagem filtra `.eq("org_id", activeOrg.id)`; todo insert inclui `org_id`.
  Trocar de org invalida as queries.
- Header ([app-header.tsx](../src/components/app-header.tsx)): 2 linhas — linha 1
  contexto (logo Sturnix + seletor de org + tema/sair), linha 2 navegação (dentro
  da org). Nav é hierarquicamente subordinada à org.
- Tema: classe `.dark` em `<html>` (Tailwind class-based). Chave `aq-theme`. Logo é
  theme-aware (`public/logo-light.png` claro, `public/logo-dark.png` escuro; favicon
  `public/favicon.png`).

## 11. Convenções de desenvolvimento

- **Migrations**: sempre arquivo novo versionado em `supabase/migrations/` (prefixo
  timestamp), idempotente (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`). Nunca editar
  migration já aplicada.
- **Types**: atualizar [src/integrations/supabase/types.ts](../src/integrations/supabase/types.ts)
  manualmente a cada mudança de schema, mantendo o formato gerado.
- Comentários e textos em **pt-BR**. Manter padrões de query/erro existentes.
- **Não** alterar o visual/tema aprovado sem pedido.
- Validar ao fim de cada mudança: `npm run build` + `npm run lint`.

## 12. Gotchas / regras

- Chaves internas de estado (`agentqueue.active_org`, `agentqueue.auth_return_to`,
  `aq-theme`, prefixo `aq_` das API keys) são **funcionais** — não renomear em
  rebrand.
- Nada de hardcode de org específica. Onde precisar de uma org de destino fora do
  contexto de usuário, resolver por config/env, não por slug fixo.
- O arquivo é para dev/agentes; não expõe segredos. Credenciais ficam em
  Supabase (secrets / tabelas service-role), nunca no repo.
