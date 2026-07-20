import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";
import {
  claudeRef,
  orchestratorMd,
  workaegisMd,
} from "../../../supabase/functions/_shared/workaegis-templates";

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
          toast.success("Copied");
        }}
      >
        <Copy className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

// Templates come from the shared module (single source, also used by the
// agent-api edge function / workaegis CLI). See supabase/functions/_shared.
const WORKAEGIS_MD = workaegisMd({ apiBase: API_BASE });
const CLAUDE_REF = claudeRef();
const ORCHESTRATOR_MD = orchestratorMd({ apiBase: API_BASE });

function DocsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">API documentation</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Endpoints to integrate your agents (Claude Code, Codex, etc.).
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Quick setup (CLI)</h2>
        <p className="text-sm text-muted-foreground">
          The fastest way to plug a repo into the queue. It writes <code>docs/WORKAEGIS.md</code>,
          the block in <code>CLAUDE.md</code>/<code>AGENTS.md</code>, and fills in{" "}
          <code>.env.local</code>. Re-run it anytime to update.
        </p>
        <CodeBlock>{`npx workaegis login   # paste your aq_... key (stored globally)
cd your-repo
npx workaegis init    # wires the repo into the queue`}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Base URL</h2>
        <CodeBlock>{API_BASE}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          Authenticate with the header{" "}
          <code className="rounded bg-muted px-1">X-API-Key: aq_...</code>
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Task lifecycle</h2>
        <CodeBlock>{`pending ──claim──▶ in_progress ──complete──▶ completed
                     │                (no require_pr)
                     │
                     └─complete w/ pr_url─▶ in_review ──PR merged──▶ completed
                                              │
                                              └──PR closed unmerged──▶ pending (back to queue)

in_progress ──fail──▶ failed        in_progress ──release──▶ pending`}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          The queue visible to agents is{" "}
          <code className="rounded bg-muted px-1">status=pending</code>. On systems with{" "}
          <code className="rounded bg-muted px-1">require_pr</code>,{" "}
          <code className="rounded bg-muted px-1">complete</code> requires{" "}
          <code className="rounded bg-muted px-1">pr_url</code> (otherwise it returns 422) and moves
          the task to <code className="rounded bg-muted px-1">in_review</code>; the GitHub webhook
          finishes it on merge.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">curl examples</h2>

        <div>
          <p className="mb-1 text-sm font-medium">List systems</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/systems`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">List queue tasks</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  "${API_BASE}/tasks?status=pending&system=my-erp"`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Task details (attachments with signed URLs)</p>
          <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/tasks/<TASK_ID>`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Claim a task</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"agent_name":"claude-code"}' \\
  ${API_BASE}/tasks/<TASK_ID>/claim`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">
            Complete with PR and metrics (require_pr system → becomes in_review)
          </p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "result_notes": "Fixed form X and validated with npm test",
    "pr_url": "https://github.com/org/repo/pull/42",
    "branch": "workaegis/ab12cd34",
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
          <p className="mb-1 text-sm font-medium">Upload output attachment (diff .patch)</p>
          <CodeBlock>{`git diff main > /tmp/task.patch
curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d "{\\"file_name\\":\\"task.patch\\",\\"mime_type\\":\\"text/x-patch\\",\\"content_base64\\":\\"$(base64 -w0 /tmp/task.patch)\\"}" \\
  ${API_BASE}/tasks/<TASK_ID>/output-attachment`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Fail</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"error_message":"Could not access the repo"}' \\
  ${API_BASE}/tasks/<TASK_ID>/fail`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">Release</p>
          <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/tasks/<TASK_ID>/release`}</CodeBlock>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">CLAUDE.md / AGENTS.md — reference</h2>
        <p className="text-sm text-muted-foreground">
          Paste this short block into the project's <code>CLAUDE.md</code> or <code>AGENTS.md</code>
          . It only points to <code>docs/WORKAEGIS.md</code> — the full content lives there, not in
          CLAUDE.md.
        </p>
        <CodeBlock>{CLAUDE_REF}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">docs/WORKAEGIS.md — per project</h2>
        <p className="text-sm text-muted-foreground">
          Save this content as <code>docs/WORKAEGIS.md</code> in the project and replace{" "}
          <code>&lt;this-system-slug&gt;</code> with the system slug.
        </p>
        <CodeBlock>{WORKAEGIS_MD}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">WORKAEGIS.md — global orchestrator</h2>
        <p className="text-sm text-muted-foreground">
          For the instance that serves all systems: it spawns subagents and delegates until the
          queue is empty. Each subagent follows the same per-project <code>docs/WORKAEGIS.md</code>.
        </p>
        <CodeBlock>{ORCHESTRATOR_MD}</CodeBlock>
      </section>
    </div>
  );
}
