# Sturnix

Fila de tarefas para agentes de código (Claude Code / Codex). Humanos criam
tarefas pela interface web; agentes consomem e concluem via API (edge
functions do Supabase), com loop de PR no GitHub e observabilidade de
execução.

Stack: Vite + React + TypeScript, TanStack Query/Router, Supabase (Auth,
Postgres, Storage, Realtime, Edge Functions).

## Ciclo de vida das tarefas

```
pending ──claim──▶ in_progress ──complete──▶ completed
                     │                (sistema sem require_pr)
                     │
                     └─complete c/ pr_url─▶ in_review ──PR mergeado──▶ completed
                                              │
                                              └──PR fechado sem merge──▶ pending

in_progress ──fail──▶ failed        in_progress ──release──▶ pending
```

- A fila visível para os agentes é `status=pending`; o `claim` é atômico
  (409 se outra instância levou a tarefa).
- Em sistemas com `require_pr = true`, o `complete` exige `pr_url` (senão
  422). A tarefa fica `in_review` e a edge function `github-webhook` conclui
  quando o PR é mergeado; PR fechado sem merge devolve a tarefa à fila.
- Ao concluir diretamente ou abrir o PR, o `agent-api` envia ao criador da
  tarefa um email pelo Resend com um botão para abrir a task no Sturnix.
- O contrato completo da API, exemplos de curl e os templates de
  CLAUDE.md/AGENTS.md (por projeto e orquestrador global) estão na página
  `/docs` do site.

## Edge functions

| Função           | Autenticação                                            | Papel                                                                              |
| ---------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `agent-api`      | header `X-API-Key` (chave `aq_...` gerada em /api-keys) | API dos agentes: systems, tasks, claim, complete, fail, release, output-attachment |
| `github-webhook` | HMAC `X-Hub-Signature-256`                              | Recebe eventos `pull_request`/`installation` e transiciona as tarefas              |
| `github-app`     | redirects do GitHub (manifest flow)                     | Cria/registra o GitHub App e a instalação                                          |

Deploy: `supabase functions deploy agent-api github-webhook github-app`.

## Secrets (Supabase → Edge Functions → Secrets)

| Secret                  | Uso                                                                          |
| ----------------------- | ---------------------------------------------------------------------------- |
| `GITHUB_WEBHOOK_SECRET` | (opcional se usar o GitHub App) valida a assinatura HMAC de webhooks manuais |
| `RESEND_API_KEY`        | Envio de emails transacionais pelo Resend                                    |
| `RESEND_FROM`           | Remetente em domínio verificado, por exemplo `Sturnix <noreply@sturnix.run>` |
| `SITE_ORIGIN`           | Origem pública usada nos links dos emails, por exemplo `https://sturnix.run` |

Defina secrets com `supabase secrets set NOME=<valor>`.

## Integração GitHub

### Opção A — GitHub App (recomendada)

Na página **/github** do site:

1. **Criar GitHub App** — redireciona ao GitHub (fluxo de manifest, 1
   clique). Webhook e secret são configurados automaticamente; as
   credenciais ficam em `github_app_secrets` (acessível só pelo service
   role).
2. **Instalar App** — escolha os repositórios. Todos os repos instalados
   passam a enviar eventos de PR, sem webhook manual.
3. Configurar o `repo` de cada sistema na UI.

Edge function `github-app` (rotas `/callback` e `/setup`) cuida da troca do
código do manifest pelas credenciais e do registro da instalação.

### Opção B — webhook manual (por repositório)

1. No GitHub: **Settings → Webhooks → Add webhook**.
2. **Payload URL**: `https://<project-ref>.supabase.co/functions/v1/github-webhook`
3. **Content type**: `application/json`
4. **Secret**: o mesmo valor de `GITHUB_WEBHOOK_SECRET`
5. **Events**: selecione somente **Pull requests**.

Nos dois casos o processamento é idempotente (eventos repetidos não
duplicam transições, via `X-GitHub-Delivery`). A validação de assinatura
aceita o secret do App (banco) e o `GITHUB_WEBHOOK_SECRET` (env) — os dois
caminhos podem coexistir.

## Convenções do agente

- Branch: `sturnix/{task_id_curto}` (8 primeiros caracteres do id).
- No `complete`, enviar `result_notes` sempre; métricas opcionais:
  `pr_url`, `branch`, `commit_sha`, `git_diff_stat`, `tokens_used`,
  `duration_seconds`, `files_touched`.
- Antes do `complete`, subir o patch do diff como anexo de saída:
  `POST /tasks/{id}/output-attachment` com
  `{ file_name, content_base64, mime_type }` (limite 20 MB).

## Desenvolvimento

```bash
npm install
npm run dev      # vite dev
npm run build    # build de produção
npm run lint
```

Migrations em `supabase/migrations/` — nunca altere o schema manualmente.
