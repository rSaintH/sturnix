# Prompt — implementar os ajustes finos do Workaegis

Você vai implementar 8 ajustes no Workaegis (fila de tarefas para agentes de IA,
Vite+React+TS + Supabase). O plano completo, item a item, está em
**`docs/plano-ajustes-finos.md`** — é a fonte de verdade do QUE fazer. Este arquivo
te dá o COMO (runbook, gotchas, convenções) que outro agente já levantou na prática.

## Leia antes (nesta ordem)
1. `CLAUDE.md` (raiz)
2. `docs/CONTEXTO.md` — arquitetura, RLS, edge functions, convenções (obrigatório)
3. `docs/plano-assinatura.md` — o modelo de assinatura de prompt JÁ implementado
4. `docs/plano-ajustes-finos.md` — os 8 itens a implementar

## Ordem de execução (do plano)
`8 → 3 → 6 → 1 → 2 → 7 → 4 → 5`
Um **commit por item**. `npm run build` + `npm run lint` **limpos** antes de cada commit.
Deploy por item conforme a camada tocada (ver runbook). Item 5 é o mais pesado
(exige escopo novo no GitHub App) — deixe por último.

## Estado atual relevante (já implementado)
Assinatura de prompt já existe e os itens 1/2/5/7 constroem em cima:
- Tabela `user_signing_keys(key_id, user_id, public_key, label, created_at, revoked_at)`,
  RLS: 1ª chave livre, adicionar/revogar exige AAL2 (`auth.jwt()->>'aal'='aal2'`).
- `tasks`: `prompt_sig`, `signer_key_id`, `sig_nonce`, `base_commit_sha`.
- `systems`: `require_pr` (default true), `require_signed_task` (default false).
- Web: `src/lib/signing.ts` (Ed25519 não-extraível no IndexedDB; assina no create em
  `new-task.tsx`), página `src/routes/_authenticated/security.tsx` (chave do
  dispositivo + registrar + revogar + MFA/TOTP).
- CLI (`packages/cli/index.mjs`, publicado como `workaegis` no npm): `workaegis claim`
  verifica assinatura contra `workaegis.trusted-keys.json` (pin no repo) e recusa+release
  (exit 5); `workaegis keys sync` baixa as públicas da org.
- agent-api: `GET /signing-keys`; `/claim` e `GET /tasks/:id` retornam os campos de
  assinatura + `created_by_email`. Payload canônico assinado:
  `JSON.stringify(["workaegis-task-v1", org_id, system_id, title, nonce, prompt])`
  (DEVE bater byte a byte entre `src/lib/signing.ts` e o CLI).

## Runbook de deploy (creds em `.env.local` — NÃO commitar, NÃO colar em código)
Projeto Supabase ref: `udljbavgkwtikshrejei`. Edge functions: `agent-api`,
`github-webhook`, `github-app`, `vercel-app`, `gchat-webhook`.

- **Frontend (web):** `git push origin main` → Vercel redeploya sozinho.
- **Edge function:**
  `SUPABASE_ACCESS_TOKEN=<.env.local> npx supabase functions deploy <fn> --project-ref udljbavgkwtikshrejei`
  (o aviso "Docker is not running" é inofensivo).
- **Migration:** `SUPABASE_ACCESS_TOKEN=<...> npx supabase db push --password '<db-password do .env.local>'`.
  **GOTCHA:** o CLI do supabase parseia `.env.local` e QUEBRA em chaves com hífen
  (`db-password`, etc.: "unexpected character '-'"). Contorne movendo o arquivo durante
  o push e restaurando na mesma linha:
  ```bash
  mv .env.local .env.local.bak
  SUPABASE_ACCESS_TOKEN=<...> npx supabase db push --password '<db-password>'
  mv .env.local.bak .env.local
  ```
- **CLI (npm):** editar `packages/cli/package.json` (bump versão), depois em
  `packages/cli/`: criar `.npmrc` temporário com o token npm (`.env.local`), `npm publish`,
  `rm .npmrc`. Os docs que a CLI instala vêm de
  `supabase/functions/_shared/workaegis-templates.ts` → **se editar o template,
  redeploy `agent-api`** (ele serve `/setup-template`).

## Convenções (do CONTEXTO + prática)
- **Migrations:** arquivo novo com prefixo timestamp em `supabase/migrations/`,
  idempotente (`IF NOT EXISTS`, `DROP POLICY IF EXISTS`). Nunca editar migration aplicada.
- **types.ts** (`src/integrations/supabase/types.ts`): atualizar À MÃO a cada mudança
  de schema (Row/Insert/Update; tabela nova = bloco completo). Sem isso o build falha.
- **i18n:** textos em `src/locales/<ns>.ts` com `pt` e `en`. Namespace novo → registrar
  em `src/locales/index.ts` (import + no objeto `namespaces`). Usar `useT("<ns>")`.
- **Rotas:** TanStack file-based. Arquivo novo em `src/routes/_authenticated/` é
  auto-registrado pelo router-plugin no build. **Não** editar `src/routeTree.gen.ts` à mão.
- **RLS:** helpers `is_org_member(uuid)`, `is_org_admin(uuid)`, `org_role(uuid)`
  (SECURITY DEFINER, evitam recursão). Para leitura escopada a admin (itens 2/6), use
  **RPC SECURITY DEFINER** validando `is_org_admin` (padrão: `org_members_with_email(p_org)`).
- **agent-api:** auth por header `X-API-Key`; usa service role mas SEMPRE filtra por
  `org_id` resolvido da chave. Helper `emailForUser(sb, userId)` já existe lá.
- **Lint/build:** `npm run lint` = `eslint .` (prettier incluso); erros de prettier
  → `npx eslint --fix <arquivo>`. Sempre `npm run build` também. Erros pré-existentes
  em `gchat-webhook`/`vercel-app` NÃO são seus — ignore (mas não introduza novos).
- Comentários e UI em **pt-BR**. Manter padrões de query/erro existentes. Não alterar
  visual/tema aprovado sem pedido.
- Commit: mensagem no padrão do repo, terminando com
  `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`.

## Notas por item (complementam o plano)
- **1:** condição de bloqueio = `system.require_signed_task && (!ed25519Supported ||
  chave do dispositivo não registrada em user_signing_keys)`. Card
  `bg-destructive/10 border border-destructive/40 text-destructive`.
- **2/6:** RPC SECURITY DEFINER validando `is_org_admin`. api_keys já tem `user_id`.
- **7:** atribuição por HISTÓRICO de eventos (não campo único). Gravar `api_key_id` no
  `detail` do evento `claimed`; emitir evento `released` no `/release` e no requeue do
  `github-webhook` (PR fechado sem merge). Insights filtra tasks com evento `claimed`
  daquela key; key revogada aparece com tag. Timeline mostra claim(A)→released→claim(B).
- **4:** painel **acoplado que reflowa o layout** (split-pane, ~380–420px à direita),
  NÃO modal. Só em `/system/$slug` com sistema específico; "todos" mantém navegação p/
  `/new-task`. Persistente (fecha só no X ou troca de aba/sistema); fora do Cmd+K.
  Extrair form de `new-task` p/ `components/task-composer-panel.tsx` (reusar `signTask`).
  Realtime da lista já atualiza; NÃO mudar `search.tab` ao criar.
- **5 (último):** `compromised_at` em user_signing_keys; marcar exige `is_org_admin` +
  AAL2. `keys sync` grava `trusted` + `untrusted`; `claim` recusa key em `untrusted`
  (distrust vence). Auto-PR precisa de `contents:write`+`pull_requests:write` no GitHub
  App (hoje read-only) — se não houver, entregar o diff/instrução em vez de auto-PR.

## Dependência operacional
MFA/TOTP precisa estar habilitado no Supabase Auth para AAL2 (itens 2/5 rotação/distrust).
A 1ª chave de assinatura NÃO exige 2FA — o fluxo básico roda sem isso.

## Definição de pronto (cada item)
build limpo + lint limpo + commit próprio + deploy da(s) camada(s) tocada(s) + verificação
rápida (curl no endpoint / abrir a tela). Não marque como feito sem validar.
