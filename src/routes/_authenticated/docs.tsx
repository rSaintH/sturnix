import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/docs")({
  component: DocsPage,
});

const PROJECT_REF = (import.meta.env.VITE_SUPABASE_PROJECT_ID as string | undefined) || SUPABASE_PROJECT_REF;
const API_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1/agent-api`;

function CodeBlock({ children }: { children: string }) {
  return (
    <div className="group relative">
      <pre className="overflow-x-auto rounded-lg bg-muted p-3 pr-10 font-mono text-xs leading-relaxed whitespace-pre-wrap">
        {children}
      </pre>
      <Button
        size="icon"
        variant="ghost"
        className="absolute right-1 top-1 opacity-0 transition-opacity group-hover:opacity-100"
        onClick={() => {
          navigator.clipboard.writeText(children);
          toast.success("Copiado");
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

const FLOW_COMMON = `## Fluxo
1. \`GET /systems\` — descubra os sistemas disponíveis.
2. \`GET /tasks?system=<slug>&status=pending\` — liste as tarefas na fila.
3. \`POST /tasks/{id}/claim\` com \`{ "agent_name": "<seu-nome>" }\` — reivindique.
   Se retornar 409, outra instância já pegou; pule para a próxima.
   A resposta traz o prompt, o sistema (\`repo\`, \`require_pr\`) e anexos
   (URLs assinadas, validade 60 minutos).
4. Execute o trabalho descrito em \`prompt\`.

## Regra de PR (quando o sistema tem require_pr = true)
- NUNCA faça push direto na main.
- Crie a branch \`agentqueue/{task_id_curto}\` (8 primeiros caracteres do id).
- Abra um PR no repositório do sistema (\`repo\`).
- Chame \`POST /tasks/{id}/complete\` incluindo \`pr_url\` — a tarefa fica
  "in_review" e será concluída automaticamente quando o PR for mergeado.
- Sem \`pr_url\` num sistema com require_pr, a API responde 422.

## Ao concluir — POST /tasks/{id}/complete
Envie sempre \`result_notes\` (o que fez, como validou) e TODAS as métricas
que conseguir apurar — em especial \`tokens_used\`, \`model\` (id exato do
modelo, ex.: claude-fable-5) e \`reasoning_effort\` (low/medium/high/max):
\`\`\`json
{
  "result_notes": "resumo do que foi feito",
  "pr_url": "https://github.com/org/repo/pull/42",
  "branch": "agentqueue/ab12cd34",
  "commit_sha": "abc123...",
  "git_diff_stat": "3 files changed, 40 insertions(+), 7 deletions(-)",
  "tokens_used": 15000,
  "duration_seconds": 300,
  "files_touched": ["src/a.ts", "src/b.ts"],
  "model": "claude-fable-5",
  "reasoning_effort": "high"
}
\`\`\`

## Anexos de saída
Suba o patch completo do diff antes do complete:
\`\`\`bash
git diff main > /tmp/task.patch
base64 -w0 /tmp/task.patch  # use como content_base64
\`\`\`
\`POST /tasks/{id}/output-attachment\` com
\`{ "file_name": "task.patch", "content_base64": "...", "mime_type": "text/x-patch" }\`.

## Falha / desistência
- \`POST /tasks/{id}/fail\` com \`{ "error_message": "..." }\` se não conseguir.
- \`POST /tasks/{id}/release\` para devolver a tarefa à fila.`;

function buildProjectTemplate() {
  return `# AgentQueue

Você é um agente conectado ao AgentQueue deste projeto. Consulte tarefas
pendentes, reivindique antes de trabalhar e relate o resultado ao terminar.

## API base
${API_BASE}

## Autenticação
Envie o header \`X-API-Key: <sua_chave_aq_...>\` em toda requisição.

## Escopo
Trabalhe apenas nas tarefas do sistema deste projeto:
\`GET /tasks?system=<slug-deste-sistema>&status=pending\`

${FLOW_COMMON}
`;
}

function buildOrchestratorTemplate() {
  return `# AgentQueue — Orquestrador global

Você é o orquestrador. Busque tarefas de TODOS os sistemas do AgentQueue,
spawne subagentes e delegue uma tarefa para cada um, até esvaziar a fila.

## API base
${API_BASE}

## Autenticação
Envie o header \`X-API-Key: <sua_chave_aq_...>\` em toda requisição.

## Loop do orquestrador
1. \`GET /systems\` — liste os sistemas e as contagens de pendentes.
2. Para cada sistema com tarefas: \`GET /tasks?system=<slug>&status=pending\`.
3. Para cada tarefa: spawne um subagente com o prompt da tarefa e o contexto
   do sistema (repo, require_pr). O subagente deve:
   a. \`POST /tasks/{id}/claim\` com \`{ "agent_name": "subagent-<n>" }\`
      (409 = já reivindicada; passe à próxima).
   b. Executar o trabalho no diretório/repositório correto do sistema.
   c. Seguir a regra de PR abaixo e concluir/falhar/devolver via API.
4. Repita até \`GET /tasks?status=pending\` voltar vazio em todos os sistemas.
5. Reporte um resumo: tarefas concluídas, em revisão (PR aberto) e falhas.

${FLOW_COMMON}
`;
}

function DocsPage() {
  const projectTemplate = buildProjectTemplate();
  const orchestratorTemplate = buildOrchestratorTemplate();

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Documentação da API</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Endpoints para integrar seus agentes (Claude Code, Codex, etc.).
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">URL base</h2>
        <CodeBlock>{API_BASE}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          Autentique com o header <code className="rounded bg-muted px-1">X-API-Key: aq_...</code>
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Ciclo de vida da tarefa</h2>
        <CodeBlock>{`pending ──claim──▶ in_progress ──complete──▶ completed
                     │                (sem require_pr)
                     │
                     └─complete c/ pr_url─▶ in_review ──PR mergeado──▶ completed
                                              │
                                              └──PR fechado sem merge──▶ pending (volta à fila)

in_progress ──fail──▶ failed        in_progress ──release──▶ pending`}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          A fila visível para os agentes é{" "}
          <code className="rounded bg-muted px-1">status=pending</code>. Em sistemas com{" "}
          <code className="rounded bg-muted px-1">require_pr</code>, o{" "}
          <code className="rounded bg-muted px-1">complete</code> exige{" "}
          <code className="rounded bg-muted px-1">pr_url</code> (senão responde 422) e leva a tarefa
          para <code className="rounded bg-muted px-1">in_review</code>; o webhook do GitHub conclui
          no merge.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Exemplos de curl</h2>

        <div>
          <p className="mb-1 text-sm font-medium">Listar sistemas</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/systems`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Listar tarefas da fila</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  "${API_BASE}/tasks?status=pending&system=meu-erp"`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">
            Detalhes de uma tarefa (anexos com URL assinada)
          </p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/tasks/<TASK_ID>`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Reivindicar uma tarefa</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"agent_name":"claude-code"}' \\
  ${API_BASE}/tasks/<TASK_ID>/claim`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">
            Concluir com PR e métricas (sistema com require_pr → vira in_review)
          </p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "result_notes": "Ajustei o formulário X e validei com npm test",
    "pr_url": "https://github.com/org/repo/pull/42",
    "branch": "agentqueue/ab12cd34",
    "commit_sha": "abc1234",
    "git_diff_stat": "3 files changed, 40 insertions(+), 7 deletions(-)",
    "tokens_used": 15000,
    "duration_seconds": 300,
    "files_touched": ["src/form.tsx", "src/api.ts"]
  }' \\
  ${API_BASE}/tasks/<TASK_ID>/complete`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Subir anexo de saída (.patch do diff)</p>
          <CodeBlock>{`git diff main > /tmp/task.patch
curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d "{\\"file_name\\":\\"task.patch\\",\\"mime_type\\":\\"text/x-patch\\",\\"content_base64\\":\\"$(base64 -w0 /tmp/task.patch)\\"}" \\
  ${API_BASE}/tasks/<TASK_ID>/output-attachment`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Falhar</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"error_message":"Não consegui acesso ao repo"}' \\
  ${API_BASE}/tasks/<TASK_ID>/fail`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Devolver (release)</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/tasks/<TASK_ID>/release`}</CodeBlock>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">CLAUDE.md / AGENTS.md — por projeto</h2>
        <p className="text-sm text-muted-foreground">
          Cole este bloco no <code>CLAUDE.md</code> ou <code>AGENTS.md</code> de cada projeto —
          troque <code>&lt;slug-deste-sistema&gt;</code> pelo slug do sistema.
        </p>
        <CodeBlock>{projectTemplate}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">CLAUDE.md / AGENTS.md — orquestrador global</h2>
        <p className="text-sm text-muted-foreground">
          Para a instância que atende todos os sistemas: spawna subagentes e delega até esvaziar a
          fila.
        </p>
        <CodeBlock>{orchestratorTemplate}</CodeBlock>
      </section>
    </div>
  );
}
