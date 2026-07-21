# Features candidatas — por que justificam interface tipo Vercel

## Alto valor — encaixe direto

1. **Task detail vivo (streaming/logs)** — Vercel = deploy log em tempo real. Você
   = execução de agente em tempo real. Realtime do Supabase já disponível. Stream
   `task_events` na página `task.$id`: claim, tokens acumulando, arquivos tocados,
   diff crescendo. Isso sozinho faz parecer plataforma séria. **(detalhado abaixo)**
2. **Activity feed / audit log** — Vercel tem timeline de deploys. Você: feed
   org-wide — quem criou task, agente claimou, PR abriu, mergeou. Deriva de
   `task_events` + `tasks`. Página `/activity`. Multi-tenant já pronto.
3. **Observabilidade agregada** (já tem `insights` — expandir) — tokens/custo por
   system/período/agente; taxa sucesso vs fail; duração média por system; fila
   (profundidade, espera média). Campos já existem (`tokens_used`,
   `duration_seconds`, `model`, `status`).
4. **Webhooks de saída + notificações** — task completou/falhou → Slack, Discord,
   email (Resend), ou webhook custom por org. Tabela `org_webhooks`, dispara da
   edge function nas transições.

## Médio valor — profundidade de plataforma

5. **Environments / secrets por system** — Vercel = env vars por projeto. Você:
   secrets/config por system que o agente lê no claim (env, tokens de teste,
   flags). Injeta no payload da task.
6. **Task templates / recurring tasks** — cron de tarefas ("roda auditoria de deps
   toda segunda"). `/schedule` estilo Vercel Cron. Gera task pending no intervalo.
7. **Filtros/busca salva em tasks** — tasks por status/system/agente/data, views
   salvas.
8. **Usage & billing view** — mesmo sem cobrar: consumo por org (tokens, tasks,
   storage). Justifica plano futuro. Vercel-vibe forte.

## Barato — muito percebido, pouco código

9. **Command palette (Cmd+K)** — navegar systems/tasks, criar task, trocar org.
   Sensação instantânea de produto profissional. ~1 componente.
10. **Empty states + onboarding guiado** — Vercel guia primeiro deploy. Você:
    primeiro system, primeira API key, primeira task. `onboarding.tsx` já existe —
    estender.
11. **Status page / health da fila** — indicador: fila saudável, X pending, Y
    in_progress, último claim há Z. Badge na topbar.

---

# Plano — Item 1: Execução de agente ao vivo (streaming de `task_events`)

Objetivo: transformar a página `task.$id` no "deploy log" do Workaegis — ver o
agente trabalhando em tempo real (claim, progresso, tokens acumulando, arquivos
tocados, PR aberto, conclusão) sem refresh. Usa Realtime do Supabase, já no stack.

## Estado atual (baseline)

- `task_events (id, task_id, event, detail jsonb, github_delivery, created_at)`.
  RLS SELECT: `is_org_member(t.org_id)` via join em `tasks`. INSERT `authenticated`
  restrito ao dono da task.
- Publicação realtime: **só `tasks`** (`REPLICA IDENTITY FULL` +
  `ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks`). `task_events`
  fora da publicação.
- `agent-api` emite **apenas** `pr_submitted` (no `/complete` quando vai a review).
  Nada em `/claim`, `/fail`, `/complete` normal, nem endpoint de progresso.
- `task.$id.tsx`: `events` vem de `useQuery` estático. Sem subscription. Timeline
  na aside já consome alguns eventos (`pr_*`).

## Contrato de eventos (novo)

Vocabulário `event` padronizado (string) + shape de `detail`:

| event          | origem              | detail                                                        |
|----------------|---------------------|---------------------------------------------------------------|
| `claimed`      | agent-api /claim    | `{ agent_name }`                                              |
| `progress`     | agente (novo ep.)   | `{ message, phase?, tokens_used?, files_touched?, step?, of? }` |
| `pr_submitted` | agent-api           | `{ pr_url, branch }` (já existe)                              |
| `completed`    | agent-api /complete | `{ tokens_used?, duration_seconds?, files_touched? }`         |
| `failed`       | agent-api /fail     | `{ error_message }`                                           |

`progress` é o coração do "ao vivo": agente manda mensagens curtas durante a
execução ("clonando repo", "rodando testes", "gerando diff"), opcionalmente com
métricas parciais que a UI mostra acumulando.

## Fase 1 — Migration DB + Realtime

Arquivo novo `supabase/migrations/<ts>_task_events_realtime.sql`, idempotente:

```sql
-- Realtime para task_events (stream ao vivo da execução)
ALTER TABLE public.task_events REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public' AND tablename = 'task_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.task_events;
  END IF;
END $$;
```

- RLS SELECT existente (`org task events select`) já autoriza o postgres_changes:
  Realtime avalia a policy por linha. `task_events` sem `org_id` — a policy resolve
  por join em `tasks`; funciona igual ao select da página. Sem policy nova.
- Índice `task_events_task_idx (task_id, created_at)` já existe — cobre o fetch
  inicial ordenado.

## Fase 2 — `agent-api`: emitir eventos

Em `supabase/functions/agent-api/index.ts` (service role, ignora RLS):

1. **`/claim`** — após update bem-sucedido, insert `claimed`:
   ```ts
   await sb.from("task_events").insert({
     task_id: taskId, event: "claimed", detail: { agent_name: agentName },
   });
   ```
2. **`/complete`** — insert `completed` com métricas (além do `pr_submitted` que
   já existe no caminho de review).
3. **`/fail`** — insert `failed` com `{ error_message: errMsg }`.
4. **Novo endpoint `POST /tasks/:id/event`** (progresso do agente):
   - Auth: mesma `X-API-Key`, mesmo `orgId` resolvido da chave.
   - Valida: task pertence à org **e** `status = in_progress` (senão 409). Evita
     eventos órfãos em task não-ativa.
   - Body: `{ message: string, phase?, tokens_used?, files_touched?, step?, of? }`.
   - Sanitização: `message` truncado (ex. 2000 chars); `detail` com cap de tamanho;
     `files_touched` limita a N itens (padrão do /complete = 500).
   - Insere `event: "progress"`. Retorna `{ ok: true }`.
   - Rate limit: MVP só cap de payload; limite por janela depois (não bloqueia).

Documentar o contrato HTTP em `/docs` do site (padrão dos outros endpoints).

## Fase 3 — Frontend `task.$id.tsx`

1. **Subscription realtime** (novo `useEffect`, espelha `system.$slug`):
   ```ts
   useEffect(() => {
     if (!activeOrg) return;
     const ch = supabase
       .channel(`task:${id}`)
       .on("postgres_changes",
         { event: "INSERT", schema: "public", table: "task_events",
           filter: `task_id=eq.${id}` },
         (payload) => {
           qc.setQueryData(["task-events", id], (old: Ev[] = []) =>
             old.some((e) => e.id === payload.new.id) ? old : [...old, payload.new]);
         })
       .on("postgres_changes",
         { event: "UPDATE", schema: "public", table: "tasks",
           filter: `id=eq.${id}` },
         () => qc.invalidateQueries({ queryKey: ["task", activeOrg.id, id] }))
       .subscribe();
     return () => { supabase.removeChannel(ch); };
   }, [id, activeOrg?.id, qc]);
   ```
   - `setQueryData` (append) em vez de invalidate — evita refetch a cada evento,
     mantém scroll e ordem. Dedup por `id`.
   - UPDATE em `tasks` invalida a task (status pending→in_progress→completed,
     métricas finais).

2. **Painel "Execução ao vivo"** (nova `<section>` na coluna `lg:col-span-2`):
   - Relevante quando há eventos `progress` ou status `in_progress`.
   - Lista cronológica com timestamp relativo (`date-fns` `formatDistanceToNow`,
     locale já no projeto). Ícone por tipo.
   - Indicador **"● ao vivo"** pulsante quando `status === "in_progress"`.
   - Auto-scroll pro fim ao chegar evento, só se o usuário já estava no fim
     (não sequestrar scroll).
   - Métricas parciais: se `progress.detail.tokens_used` presente, mostrar
     "tokens até agora" acumulando enquanto in_progress; ao completar, a seção
     `Execução` existente assume os números finais.

3. **Timeline da aside** — já consome `pr_*`; adicionar `claimed`/`failed` se
   quiser densidade (opcional).

## Fase 4 — Lado do agente (CLI `packages/`)

Sem isto o stream fica quase vazio (só claim/complete/fail). Atualizar o wrapper
`workaegis` para postar progresso:

- Após `claim`, disparar `progress` em marcos: setup, execução, testes, diff, PR.
- Heartbeat opcional (a cada N s) pra UI mostrar "vivo" em tarefas longas.
- Endpoint: `POST /tasks/:id/event` com `X-API-Key`.
- Falha do POST de evento é **não-fatal** — best-effort, não aborta a task.

Escopo mínimo pro "momento uau": 3–5 marcos fixos. Heartbeat/rate-limit depois.

## Fase 5 — Types, i18n, validação

- `src/integrations/supabase/types.ts`: `task_events` já mapeado; a publicação não
  altera types. Adicionar união de `event` como tipo auxiliar no frontend.
- Strings de UI em `src/locales/` (pt/en): "Execução ao vivo", "ao vivo",
  "aguardando agente…", labels de fase.
- `npm run build` + `npm run lint` ao fim (regra do CONTEXTO).

## Ordem de entrega / risco

1. Fase 1 (migration) — baixo risco, destrava tudo.
2. Fase 3 (subscription + painel) — visível com `claimed`/`completed` mesmo antes
   do progresso rico.
3. Fase 2 (endpoint + eventos server-side).
4. Fase 4 (CLI) — enche o stream de verdade.
5. Fase 5 (polish).

MVP demonstrável = Fases 1 + 2(claim/complete/fail) + 3. Progresso rico
(progress events + CLI) é o incremento que faz "parecer plataforma séria".

## Gotchas

- Realtime respeita RLS: membro que perde acesso à org para de receber. OK.
- `REPLICA IDENTITY FULL` em `task_events` aumenta WAL por evento — volume baixo
  (eventos pequenos e esparsos), aceitável.
- Não emitir `progress` fora de `in_progress` (validação no endpoint) — senão
  eventos órfãos sujam o log de tasks concluídas.
- Dedup no `setQueryData` obrigatório: o INSERT do realtime pode chegar antes ou
  depois do refetch inicial; sem dedup, evento duplica.
- Cap de tamanho em `detail` e `message` — agente é máquina, pode spammar.
