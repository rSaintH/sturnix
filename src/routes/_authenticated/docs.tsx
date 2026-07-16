import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/docs")({
  component: DocsPage,
});

const PROJECT_REF = import.meta.env.VITE_SUPABASE_PROJECT_ID as string;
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

function DocsPage() {
  const agentsBlock = `# AgentQueue

Você é um agente conectado ao AgentQueue. Consulte tarefas pendentes,
reivindique uma tarefa antes de trabalhar nela e, ao terminar, marque
como concluída (ou falha se não conseguir).

## API base
${API_BASE}

## Autenticação
Envie o header \`X-API-Key: <sua_chave_aq_...>\` em toda requisição.

## Fluxo
1. \`GET /systems\` — descubra os sistemas disponíveis.
2. \`GET /tasks?system=<slug>&status=pending\` — liste tarefas pendentes.
3. \`POST /tasks/{id}/claim\` com \`{ "agent_name": "claude-code" }\` — reivindique.
   Se retornar 409, outra instância já pegou; pule para a próxima.
4. Baixe eventuais anexos pelas URLs assinadas (validade 60 minutos).
5. Execute o trabalho descrito em \`prompt\`.
6. \`POST /tasks/{id}/complete\` com \`{ "result_notes": "resumo do que foi feito" }\`.
   Em caso de falha, use \`POST /tasks/{id}/fail\` com \`{ "error_message": "..." }\`.
   Se decidir não executar, use \`POST /tasks/{id}/release\` para devolver.

Sempre relate o resultado em \`result_notes\` — inclua arquivos alterados,
comandos executados e como validou.
`;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Documentação da API
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Endpoints para integrar seus agentes (Claude Code, Codex, etc.).
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">URL base</h2>
        <CodeBlock>{API_BASE}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          Autentique com o header{" "}
          <code className="rounded bg-muted px-1">X-API-Key: aq_...</code>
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
          <p className="mb-1 text-sm font-medium">Listar tarefas pendentes</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  "${API_BASE}/tasks?status=pending&system=meu-erp"`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Detalhes de uma tarefa</p>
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
          <p className="mb-1 text-sm font-medium">Concluir</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"result_notes":"Ajustei o formulário X e Y"}' \\
  ${API_BASE}/tasks/<TASK_ID>/complete`}</CodeBlock>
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
        <h2 className="text-lg font-semibold">CLAUDE.md / AGENTS.md</h2>
        <p className="text-sm text-muted-foreground">
          Cole este bloco no arquivo <code>CLAUDE.md</code> ou{" "}
          <code>AGENTS.md</code> do seu projeto — a URL já vem preenchida.
        </p>
        <CodeBlock>{agentsBlock}</CodeBlock>
      </section>
    </div>
  );
}
