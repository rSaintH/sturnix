# Plano — ajustes finos (8 itens)

Ordem por dependência/valor; item 5 no fim (mais pesado, exige escopo novo no GitHub App).
Cada item deve terminar com `npm run build` + `npm run lint` e commit próprio.

---

## 1. Bloquear criar task sem assinatura verificável (+ card vermelho inline)

**Objetivo:** em system com `require_signed_task = true`, impedir criação se este
dispositivo não consegue produzir assinatura verificável.

**Condição de bloqueio (refinada):** `system.require_signed_task === true` **E**
(`!ed25519Supported` **OU** chave do dispositivo **não registrada** na conta).
Não é "sem privada" (ela é auto-gerada).

**Mudanças:**
- Web `new-task.tsx`:
  - Incluir `require_signed_task` no fetch de systems.
  - Probe de suporte Ed25519 (tentar `generateKey`, cachear resultado).
  - Checar se a chave do dispositivo (`getSigningKeyInfo().keyId`) está em
    `user_signing_keys` (não-revogada) do usuário.
  - Se bloqueado: desabilitar o botão criar + card inline
    (`bg-destructive/10 border border-destructive/40 text-destructive`, cantos arredondados),
    com CTA "Registrar dispositivo em /security" ou "navegador sem suporte".
- Locale: mensagens do card (pt/en).

**Esforço:** baixo.

---

## 2. Admin/owner veem as chaves de assinatura da org

**Objetivo:** admins/owners enxergam as `user_signing_keys` dos membros da org
(base para o item 5).

**Mudanças:**
- Migration: RPC `org_signing_keys(p_org uuid)` SECURITY DEFINER — valida
  `is_org_admin(p_org)`, retorna `key_id, user_id, email, label, created_at, revoked_at`
  dos usuários que são membros da org. (Não abrir via RLS ampla; RPC escopada.)
- Web `/security` (ou nova seção "Chaves da organização" visível só p/ admin/owner):
  lista as chaves da org com dono (email), status.
- Reusa `org_members_with_email` como referência de padrão.

**Esforço:** baixo/médio. **Prereq do item 5.**

---

## 3. Tirar card de Deployments da aba principal do sistema

**Objetivo:** deployments só pela aba lateral `/deployments`.

**Mudanças:**
- `system.$slug.tsx`: remover `<SystemDeploymentsPanel .../>` do corpo. Manter o
  componente (usado em `/deployments`).

**Esforço:** trivial.

---

## 6. Admin vê de quem é cada API key em /api-keys

**Objetivo:** admin/owner veem o dono (email) de cada `api_keys` da org.

**Mudanças:**
- `api-keys.tsx`: se admin/owner, buscar emails via `org_members_with_email(activeOrg)`
  e mapear `api_keys.user_id → email`; exibir coluna "dono". Member continua vendo
  só as próprias (sem mudança de RLS — a página já lista o que a RLS permite; admin
  já vê as da org).
- Confirmar que a RLS de `api_keys` já deixa admin ver as da org (CONTEXTO diz que sim).

**Esforço:** baixo.

---

## 8. Remover título/subtítulo do corpo em /security (e /activity)

**Objetivo:** seguir a shell — título só na topbar (`usePageTitle`), sem h1/subtítulo
no corpo.

**Mudanças:**
- `security.tsx` e `activity.tsx`: remover o bloco `<h1>` + `<p subtitle>`. Manter
  `usePageTitle`. (activity tinha o mesmo desvio.)

**Esforço:** trivial.

---

## 7. Insights/atividade por API key + histórico completo de claims

**Objetivo:** filtrar insights por API key (mesmo revogada, com tag) e mostrar a
timeline inteira: claim(A) → release/rewind → claim(B).

**Modelo:** atribuição por **eventos**, não campo único. Cada claim registra qual
key reivindicou; a task pode passar por várias keys ao longo do tempo.

**Mudanças:**
- Migration:
  - `task_events.detail` de `claimed` passa a incluir `api_key_id` (sem schema novo,
    é jsonb). Índice opcional depois.
  - Emitir evento `released` no `/release` (hoje pode não emitir) e em requeue por
    PR fechado sem merge (webhook) — para a timeline mostrar a volta à fila.
  - (Opcional) coluna `tasks.claimed_by_api_key_id` = última key que reivindicou,
    para filtro rápido; a fonte de verdade do histórico são os eventos.
- agent-api:
  - `/claim`: incluir `api_key_id` (o id resolvido da chave) no evento `claimed` e,
    se usar a coluna, em `tasks.claimed_by_api_key_id`.
  - `/release`: emitir evento `released` com `api_key_id`.
- Web:
  - `insights.tsx`: seletor de API key (lista as keys da org, revogada com tag
    "revogada"); filtro = tasks que têm evento `claimed` por aquela key.
  - `task.$id` / `/activity`: a timeline já lista eventos; garantir render de
    `claimed`(com key) / `released` / `pr_*` em ordem, mostrando a sequência entre keys.
- Nota: "rewind" puro é git local (sem evento). O que gera timeline é
  release/requeue → novo claim. Deixar claro na UI.

**Esforço:** médio.

---

## 4. Painel lateral (docked) de nova task

**Objetivo:** com um sistema específico selecionado, "nova task" abre um painel
**acoplado** que **reflowa** o layout (não sobrepõe), estilo composer/chatbot,
persistente. Com "todos os sistemas" → mantém navegação p/ `/new-task`.

**Comportamento:**
- Só na página de um system (`/system/$slug`). Botão "nova task" abre o painel;
  **não navega**.
- Layout split: a área de conteúdo encolhe, o painel ocupa uma coluna à direita
  (largura fixa, ex. 380–420px; some/vira drawer em telas estreitas).
- Persistente: fecha só no X ou ao trocar de aba/sistema. **Não** entra no Cmd+K.
- Ao criar: **sem navegar**; a lista atualiza via realtime (já existe). A task vai
  pra `pending` mas **não muda o filtro/aba atual** do usuário.

**Mudanças:**
- Novo `components/task-composer-panel.tsx`: extrai a lógica do form de `new-task`
  (título, prompt, prioridade, anexos, **assinatura** — reusar `signTask`).
- `system.$slug.tsx`: estado `composerOpen` (por system); grid vira
  `[conteúdo | painel]` quando aberto; botão "nova task" abre em vez de `<Link>`.
  Fechar ao mudar `slug`/aba.
- Dashboard/"todos os sistemas": botão continua navegando p/ `/new-task`.
- Realtime da lista já cobre a atualização; garantir que o insert não altera
  `search.tab`.

**Esforço:** alto (peça maior).

---

## 5. Marcar chave como comprometida + auto-PR de distrust (por último)

**Objetivo:** admin/owner marca uma pública como **comprometida**; isso a exclui do
trusted-keys e a coloca numa lista de **não-confiáveis**; opcionalmente abre PR nos
repos atualizando os arquivos. **Só em sessão AAL2 (2FA).**

**Mudanças:**
- Migration:
  - `user_signing_keys.compromised_at timestamptz` (distinto de `revoked_at`).
  - RLS/RPC: marcar comprometida exige `is_org_admin` **e** `auth.jwt()->>'aal' = 'aal2'`.
- agent-api:
  - `GET /signing-keys` passa a devolver também as **comprometidas** numa lista
    `untrusted` (key_id), além das ativas.
- CLI:
  - `keys sync` grava `trusted` (ativas) **e** `untrusted` (comprometidas) no
    `workaegis.trusted-keys.json`.
  - `claim`: recusa se `signer_key_id` estiver em `untrusted`, **mesmo** se por algum
    motivo aparecer em trusted (distrust vence).
- Web:
  - Na lista de chaves da org (item 2), botão "Marcar como comprometida" (só admin,
    só com AAL2 verificado — reusar o step-up de `/security`).
- **Auto-PR (fase final, escopo novo):**
  - GitHub App precisa de `contents:write` + `pull_requests:write` (hoje é read-only;
    aprovação por instalação).
  - Edge function `github-app` ação nova: para cada system/repo da org que tem
    `workaegis.trusted-keys.json`, cria branch, atualiza o arquivo (remove a key,
    adiciona em `untrusted`), abre PR. Revisão humana aplica o distrust no pin.
  - Alternativa inicial sem escopo novo: gerar o **diff/instrução** pro admin abrir o
    PR à mão.

**Esforço:** alto + dependência de permissão do GitHub App.

---

## Ordem sugerida de execução

8 → 3 → 6 → 1 → 2 → 7 → 4 → 5

(triviais primeiro; 2 antes de 5; 4 e 5 por último por tamanho.)
