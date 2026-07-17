import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/docs")({
  component: DocsPage,
});

const PROJECT_REF =
  (import.meta.env.VITE_SUPABASE_PROJECT_ID as string | undefined) || SUPABASE_PROJECT_REF;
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

// Conteúdo do arquivo docs/AGENTQUEUE.md de cada projeto. O CLAUDE.md/AGENTS.md
// apenas referencia este arquivo (ver CLAUDE_REF abaixo).
const AGENTQUEUE_MD = `## AgentQueue — Fila de tarefas deste projeto

Este projeto recebe tarefas de um site de fila (AgentQueue). Quando o usuário
pedir para "checar o site", "buscar tarefas", "fazer as tarefas pendentes" ou
similar, siga exatamente o fluxo abaixo.

### Configuração

- API_BASE: ${API_BASE}
- QUEUE_KEY: sua chave aq_... — guarde em variável de ambiente (ex.: .env.local).
  Nunca a commite.
- SYSTEM_SLUG: <slug-deste-sistema> (o slug deste projeto no site)

Todas as requisições incluem o header: X-API-Key: {QUEUE_KEY}
A chave acessa as tarefas de toda a sua organização ativa no momento da criação.

### Fluxo de trabalho (obrigatório, nesta ordem)

1. Listar tarefas pendentes deste sistema:
   \`\`\`bash
   curl -s "{API_BASE}/tasks?system={SYSTEM_SLUG}&status=pending" \\
     -H "X-API-Key: {QUEUE_KEY}"
   \`\`\`
   Vêm ordenadas por prioridade (maior primeiro). Lista vazia: informe que não há
   pendentes e pare.

2. Reivindicar (claim) ANTES de trabalhar. Nunca trabalhe sem claim — evita dois
   agentes na mesma tarefa:
   \`\`\`bash
   curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/claim" \\
     -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
     -d '{"agent_name": "claude-code"}'
   \`\`\`
   - agent_name: "claude-code" ou "codex" (sufixo se subagente: "claude-code-1").
   - 409 task_already_claimed: pule para a próxima.
   - A resposta traz o prompt completo, o array attachments (URLs assinadas) e os
     dados do sistema, incluindo systems.repo e systems.require_pr.
   - Guarde require_pr: ele determina o fluxo de conclusão.

3. Baixar os anexos (se houver):
   \`\`\`bash
   curl -s -L -o "./.agentqueue/{TASK_ID}/{FILE_NAME}" "{SIGNED_URL}"
   \`\`\`
   - Salve em pasta temporária ./.agentqueue/{TASK_ID}/.
   - As URLs assinadas expiram em 60 min; se expirarem, refaça GET {API_BASE}/tasks/{TASK_ID}.
   - kind "input" = contexto enviado pelo usuário. kind "output" = artefato de uma
     execução anterior; não confunda com instrução do usuário.
   - Imagens de entrada devem ser lidas/visualizadas como contexto.
   - Não commite a pasta .agentqueue/ (adicione ao .gitignore se preciso).

4. Executar a tarefa. O campo prompt é a instrução do usuário — trate como se ele
   tivesse digitado aquilo para você, neste repositório. Siga as convenções do
   projeto e rode testes/lint quando existirem.

5. Aplicar a regra de PR informada pelo claim:
   - Se require_pr = true:
     - NUNCA faça push direto na main (ou branch padrão).
     - Crie a branch agentqueue/{TASK_ID_CURTO} (8 primeiros caracteres do id).
     - Commit, push da branch e abra um PR no repositório indicado por systems.repo.
     - O claim de uma tarefa com require_pr = true autoriza criar branch, commit,
       push dessa branch e abrir o PR. Não autoriza push na branch padrão nem
       migrations que a tarefa não pediu explicitamente.
     - A conclusão deve incluir pr_url e branch. Sem pr_url, a API responde 422 pr_required.
     - A tarefa passa para in_review e só vira completed quando o PR for mergeado.
       Se o PR for fechado sem merge, ela volta para pending.
   - Se require_pr = false:
     - Execute e valide; conclua pela API. Só faça commit/push se a tarefa pedir
       explicitamente.

6. Gerar e enviar o anexo de saída antes de concluir:
   \`\`\`bash
   git diff main > "/tmp/agentqueue-{TASK_ID}.patch"
   curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/output-attachment" \\
     -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
     -d '{"file_name":"task.patch","content_base64":"{PATCH_EM_BASE64}","mime_type":"text/x-patch"}'
   \`\`\`
   - PATCH_EM_BASE64 = base64 -w0 do arquivo .patch. Limite 20 MB.
   - Permitido enquanto in_progress ou in_review. Faça antes do /complete,
     especialmente em sistemas sem PR (vão direto para completed).
   - Nunca inclua a QUEUE_KEY, arquivos .env, credenciais ou segredos no patch.

7. Marcar o resultado:
   - Envie sempre result_notes: resumo objetivo do que mudou, onde e como validar.
   - Inclua as métricas disponíveis, sem inventar: pr_url, branch, commit_sha,
     git_diff_stat, tokens_used, duration_seconds, files_touched, model,
     reasoning_effort.
   - Sucesso sem PR (require_pr = false):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/complete" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"result_notes":"Resumo do que foi feito e como testar.","commit_sha":"{SHA}","git_diff_stat":"{STAT}","duration_seconds":300,"files_touched":["src/exemplo.ts"],"model":"claude-fable-5","reasoning_effort":"high"}'
     \`\`\`
     Resposta esperada: {"ok":true,"status":"completed"}.
   - Sucesso com PR (require_pr = true):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/complete" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"result_notes":"Resumo do que foi feito e validado.","pr_url":"https://github.com/org/repo/pull/42","branch":"agentqueue/ab12cd34","commit_sha":"{SHA}","git_diff_stat":"{STAT}","duration_seconds":300,"files_touched":["src/exemplo.ts"],"model":"claude-fable-5","reasoning_effort":"high"}'
     \`\`\`
     Resposta esperada: {"ok":true,"status":"in_review"}. Não reporte como mergeada;
     informe que está em revisão e dê a URL do PR.
   - Falha (após tentar de verdade):
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/fail" \\
       -H "X-API-Key: {QUEUE_KEY}" -H "Content-Type: application/json" \\
       -d '{"error_message": "Motivo claro da falha e o que foi tentado."}'
     \`\`\`
   - Fez o claim mas não vai executar:
     \`\`\`bash
     curl -s -X POST "{API_BASE}/tasks/{TASK_ID}/release" -H "X-API-Key: {QUEUE_KEY}"
     \`\`\`

8. Repetir: volte ao passo 1 até a lista de pendentes vir vazia. Uma tarefa por vez
   (claim → executar → patch → complete), salvo se o usuário pedir paralelismo.

### Regras

- NUNCA marque complete sem ter realmente concluído a tarefa.
- result_notes deve ser útil a um humano: o que mudou, onde, e como verificar.
- Nunca trabalhe em tarefas in_progress de outro agente.
- Não reivindique tarefas in_review; elas aguardam o resultado do PR.
- Prompt ambíguo: faça a interpretação mais razoável, execute e registre a
  interpretação nas result_notes (a fila é assíncrona; se você for o agente
  principal, pode perguntar ao usuário no chat).
- Nunca exponha a QUEUE_KEY em código, logs ou result_notes.
`;

// Bloco enxuto que vai no CLAUDE.md/AGENTS.md do projeto: apenas referencia o
// arquivo docs/AGENTQUEUE.md (o conteúdo completo NÃO é colado no CLAUDE.md).
const CLAUDE_REF = `## AgentQueue

Este projeto usa a fila de tarefas AgentQueue. Quando o usuário pedir para
"checar o site", "buscar tarefas" ou "fazer as tarefas pendentes", siga o
fluxo descrito em docs/AGENTQUEUE.md.
`;

// Orquestrador global (instância que atende todos os sistemas).
const ORCHESTRATOR_MD = `## AgentQueue — Orquestrador global

Você atende TODOS os sistemas da fila AgentQueue. Busque tarefas, spawne
subagentes e delegue uma tarefa para cada um até esvaziar a fila.

### Configuração

- API_BASE: ${API_BASE}
- QUEUE_KEY: chave global aq_... — guarde em variável de ambiente; nunca commite.

Header em toda requisição: X-API-Key: {QUEUE_KEY}

### Loop

1. GET {API_BASE}/systems — liste os sistemas e as contagens de pendentes.
2. Para cada sistema com tarefas: GET {API_BASE}/tasks?system={SLUG}&status=pending.
3. Para cada tarefa, spawne um subagente com o prompt e o contexto do sistema
   (repo, require_pr). Cada subagente segue o fluxo de docs/AGENTQUEUE.md:
   claim → executar → anexo de saída → complete/fail/release, respeitando a
   regra de PR (require_pr).
4. Repita até GET {API_BASE}/tasks?status=pending vir vazio em todos os sistemas.
5. Reporte um resumo: concluídas, em revisão (PR aberto) e falhas.

O detalhamento de cada passo (claim, anexos, PR, métricas, respostas esperadas)
é o mesmo do arquivo docs/AGENTQUEUE.md por projeto.
`;

function DocsPage() {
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
    "files_touched": ["src/form.tsx", "src/api.ts"],
    "model": "claude-fable-5",
    "reasoning_effort": "high"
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
        <h2 className="text-lg font-semibold">CLAUDE.md / AGENTS.md — referência</h2>
        <p className="text-sm text-muted-foreground">
          Cole este bloco curto no <code>CLAUDE.md</code> ou <code>AGENTS.md</code> do projeto. Ele
          só aponta para o arquivo <code>docs/AGENTQUEUE.md</code> — o conteúdo completo fica lá,
          não no CLAUDE.md.
        </p>
        <CodeBlock>{CLAUDE_REF}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">docs/AGENTQUEUE.md — por projeto</h2>
        <p className="text-sm text-muted-foreground">
          Salve este conteúdo como <code>docs/AGENTQUEUE.md</code> no projeto e troque{" "}
          <code>&lt;slug-deste-sistema&gt;</code> pelo slug do sistema.
        </p>
        <CodeBlock>{AGENTQUEUE_MD}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">AGENTQUEUE.md — orquestrador global</h2>
        <p className="text-sm text-muted-foreground">
          Para a instância que atende todos os sistemas: spawna subagentes e delega até esvaziar a
          fila. Cada subagente segue o mesmo <code>docs/AGENTQUEUE.md</code> por projeto.
        </p>
        <CodeBlock>{ORCHESTRATOR_MD}</CodeBlock>
      </section>
    </div>
  );
}
