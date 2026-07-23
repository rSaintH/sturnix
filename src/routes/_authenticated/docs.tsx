import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";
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
  const t = useT("docs");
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
          toast.success(t("copied"));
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
  const t = useT("docs");
  usePageTitle(t("title"));
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("agentInstallHeading")}</h2>
        <p className="text-sm text-muted-foreground">{t("agentInstallIntro")}</p>
        <CodeBlock>{t("agentInstallPrompt")}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("quickSetupHeading")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("cliDesc1")}
          <code>docs/WORKAEGIS.md</code>
          {t("cliDesc2")}
          <code>CLAUDE.md</code>/<code>AGENTS.md</code>
          {t("cliDesc3")}
          <code>.env.local</code>
          {t("cliDesc4")}
        </p>
        <CodeBlock>{`npx workaegis login   # paste your aq_... key (stored globally)
cd your-repo
npx workaegis init    # wires the repo into the queue`}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("baseUrlHeading")}</h2>
        <CodeBlock>{API_BASE}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          {t("baseUrlAuth")}
          <code className="rounded bg-muted px-1">X-API-Key: aq_...</code>
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("lifecycleHeading")}</h2>
        <CodeBlock>{`pending ──claim──▶ in_progress ──complete──▶ completed
                     │                (no require_pr)
                     │
                     └─complete w/ pr_url─▶ in_review ──PR merged──▶ completed
                                              │
                                              └──PR closed unmerged──▶ pending (back to queue)

in_progress ──fail──▶ failed        in_progress ──release──▶ pending`}</CodeBlock>
        <p className="text-sm text-muted-foreground">
          {t("lc1")}
          <code className="rounded bg-muted px-1">status=pending</code>
          {t("lc2")}
          <code className="rounded bg-muted px-1">require_pr</code>
          {t("lc3")}
          <code className="rounded bg-muted px-1">complete</code>
          {t("lc4")}
          <code className="rounded bg-muted px-1">pr_url</code>
          {t("lc5")}
          <code className="rounded bg-muted px-1">in_review</code>
          {t("lc6")}
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("cliCmdHeading")}</h2>
        <p className="text-sm text-muted-foreground">{t("cliCmdIntro")}</p>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exListSystems")}</p>
          <CodeBlock>{`workaegis systems`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exListQueue")}</p>
          <CodeBlock>{`workaegis list-pending
workaegis tasks --status pending --system my-erp`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exTaskDetails")}</p>
          <CodeBlock>{`workaegis task <TASK_ID>`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exClaim")}</p>
          <CodeBlock>{`workaegis claim <TASK_ID> --agent claude-code`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exComplete")}</p>
          <CodeBlock>{`workaegis complete <TASK_ID> \\
  --notes "Fixed form X and validated with npm test" \\
  --pr-url https://github.com/org/repo/pull/42 \\
  --branch workaegis/ab12cd34 \\
  --commit abc1234 \\
  --diff-stat "3 files changed, 40 insertions(+), 7 deletions(-)" \\
  --tokens 15000 --duration 300 \\
  --files "src/form.tsx,src/api.ts" \\
  --model claude-fable-5 --effort high`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exUpload")}</p>
          <CodeBlock>{`git diff main > /tmp/task.patch
workaegis output <TASK_ID> --file /tmp/task.patch --mime text/x-patch`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exPull")}</p>
          <CodeBlock>{`workaegis pull <TASK_ID>`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exFail")}</p>
          <CodeBlock>{`workaegis fail <TASK_ID> --error "Could not access the repo"`}</CodeBlock>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("exRelease")}</p>
          <CodeBlock>{`workaegis release <TASK_ID>`}</CodeBlock>
        </div>

        <details className="group rounded-lg border bg-card">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium marker:content-none">
            {t("rawFallbackHeading")}
          </summary>
          <div className="space-y-3 border-t px-4 py-3">
            <p className="text-sm text-muted-foreground">{t("rawFallbackIntro")}</p>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exListSystems")}</p>
              <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/systems`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exListQueue")}</p>
              <CodeBlock>{`curl -H "X-API-Key: $AQ_KEY" \\
  "${API_BASE}/tasks?status=pending&system=my-erp"`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exClaim")}</p>
              <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"agent_name":"claude-code"}' \\
  ${API_BASE}/tasks/<TASK_ID>/claim`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exProgress")}</p>
              <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message":"running tests","phase":"tests","step":3,"of":5}' \\
  ${API_BASE}/tasks/<TASK_ID>/event`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exComplete")}</p>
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
              <p className="mb-1 text-sm font-medium">{t("exUpload")}</p>
              <CodeBlock>{`git diff main > /tmp/task.patch
curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d "{\\"file_name\\":\\"task.patch\\",\\"mime_type\\":\\"text/x-patch\\",\\"content_base64\\":\\"$(base64 -w0 /tmp/task.patch)\\"}" \\
  ${API_BASE}/tasks/<TASK_ID>/output-attachment`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exFail")}</p>
              <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"error_message":"Could not access the repo"}' \\
  ${API_BASE}/tasks/<TASK_ID>/fail`}</CodeBlock>
            </div>

            <div>
              <p className="mb-1 text-sm font-medium">{t("exRelease")}</p>
              <CodeBlock>{`curl -X POST -H "X-API-Key: $AQ_KEY" \\
  ${API_BASE}/tasks/<TASK_ID>/release`}</CodeBlock>
            </div>
          </div>
        </details>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("signingHeading")}</h2>
        <p className="text-sm text-muted-foreground">{t("signingIntro")}</p>

        <div>
          <p className="mb-1 text-sm font-medium">{t("signingSyncTitle")}</p>
          <CodeBlock>{`workaegis keys sync
git add ${"workaegis.trusted-keys.json"}
git commit -m "chore(security): sync trusted signing keys"`}</CodeBlock>
          <p className="mt-1 text-sm text-muted-foreground">{t("signingSyncNote")}</p>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("signingEnrollTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("signingEnrollNote")}</p>
        </div>

        <div>
          <p className="mb-1 text-sm font-medium">{t("signingCompromiseTitle")}</p>
          <p className="text-sm text-muted-foreground">{t("signingCompromiseNote")}</p>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("claudeRefHeading")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("r1")}
          <code>CLAUDE.md</code>
          {t("r2")}
          <code>AGENTS.md</code>
          {t("r3")}
          <code>docs/WORKAEGIS.md</code>
          {t("r4")}
        </p>
        <CodeBlock>{CLAUDE_REF}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("workaegisHeading")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("w1")}
          <code>docs/WORKAEGIS.md</code>
          {t("w2")}
          <code>&lt;this-system-slug&gt;</code>
          {t("w3")}
        </p>
        <CodeBlock>{WORKAEGIS_MD}</CodeBlock>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{t("orchHeading")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("o1")}
          <code>docs/WORKAEGIS.md</code>
          {t("o2")}
        </p>
        <CodeBlock>{ORCHESTRATOR_MD}</CodeBlock>
      </section>
    </div>
  );
}
