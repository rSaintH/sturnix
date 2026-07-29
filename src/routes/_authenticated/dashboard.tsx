import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Plus,
  ArrowRight,
  ListChecks,
  CheckCircle2,
  Circle,
  KeyRound,
  Terminal,
} from "lucide-react";
import { useOrg } from "@/hooks/use-org";
import { usePageTitle } from "@/lib/page-title";
import { useT } from "@/lib/i18n";
import { DeploymentState, SystemFavicon } from "@/components/system-deployments";
import { useSystemDeployments } from "@/hooks/use-system-deployments";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

type SystemRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  repo: string | null;
};

type Counts = {
  awaiting_approval: number;
  pending: number;
  in_progress: number;
  in_review: number;
  completed: number;
  failed: number;
};

const emptyCounts = (): Counts => ({
  awaiting_approval: 0,
  pending: 0,
  in_progress: 0,
  in_review: 0,
  completed: 0,
  failed: 0,
});

async function fetchDashboard(orgId: string) {
  const [{ data: systems, error: se }, { data: tasks, error: te }, { count: apiKeysCount }] =
    await Promise.all([
      supabase
        .from("systems")
        .select("id, name, slug, description, repo")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false }),
      supabase.from("tasks").select("system_id, status").eq("org_id", orgId),
      supabase.from("api_keys").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    ]);
  if (se) throw se;
  if (te) throw te;
  const countsBySystem = new Map<string, Counts>();
  const global: Counts = emptyCounts();
  for (const t of tasks ?? []) {
    const c = countsBySystem.get(t.system_id) || emptyCounts();
    if (t.status in c) {
      c[t.status as keyof Counts]++;
      global[t.status as keyof Counts]++;
    }
    countsBySystem.set(t.system_id, c);
  }
  return {
    systems: (systems ?? []) as SystemRow[],
    countsBySystem,
    global,
    apiKeysCount: apiKeysCount ?? 0,
    tasksTotal: (tasks ?? []).length,
  };
}

function Dashboard() {
  const t = useT("dashboard");
  usePageTitle(t("title"));
  const { activeOrg, activeRole } = useOrg();
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard", activeOrg?.id],
    queryFn: () => fetchDashboard(activeOrg!.id),
    enabled: !!activeOrg,
  });

  if (!activeOrg) return <Skeleton className="h-64 w-full rounded-lg" />;

  return (
    <div className="space-y-6">
      {(activeRole === "admin" || activeRole === "owner") && (
        <div className="flex justify-end">
          <Button asChild>
            <Link to="/new-system">
              <Plus className="mr-1 h-4 w-4" /> {t("newSystem")}
            </Link>
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          <AllTasksCard counts={data!.global} />
          {data!.systems.length === 0 ? (
            activeRole === "requester" ? (
              <RequesterEmptyState />
            ) : (
              <GettingStarted apiKeysCount={data!.apiKeysCount} tasksTotal={data!.tasksTotal} />
            )
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data!.systems.map((s) => (
                <SystemCard
                  key={s.id}
                  system={s}
                  counts={data!.countsBySystem.get(s.id) || emptyCounts()}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatChip({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "awaiting-approval" | "pending" | "in-progress" | "in-review" | "completed" | "failed";
}) {
  const dotClass = {
    "awaiting-approval": "bg-status-awaiting-approval",
    pending: "bg-status-pending",
    "in-progress": "bg-status-in-progress",
    "in-review": "bg-status-in-review",
    completed: "bg-status-completed",
    failed: "bg-status-failed",
  }[tone];
  return (
    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />
      <span className="font-medium text-foreground tabular-nums">{value}</span>
      {label}
    </div>
  );
}

function AllTasksCard({ counts }: { counts: Counts }) {
  const t = useT("dashboard");
  const total =
    counts.awaiting_approval +
    counts.pending +
    counts.in_progress +
    counts.in_review +
    counts.completed +
    counts.failed;
  return (
    <div className="rounded-lg border bg-card p-5 shadow-sm dark:shadow-none">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/15 text-primary">
            <ListChecks className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-semibold">{t("allTasks")}</h2>
            <p className="text-xs text-muted-foreground">{t("totalTasks", { count: total })}</p>
          </div>
        </div>
        <Link to="/new-task" className="text-sm text-primary hover:underline">
          {t("newTask")} →
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5">
        {counts.awaiting_approval > 0 && (
          <StatChip
            label={t("statAwaitingApproval")}
            value={counts.awaiting_approval}
            tone="awaiting-approval"
          />
        )}
        <StatChip label={t("statPending")} value={counts.pending} tone="pending" />
        <StatChip label={t("statInProgress")} value={counts.in_progress} tone="in-progress" />
        <StatChip label={t("statInReview")} value={counts.in_review} tone="in-review" />
        <StatChip label={t("statCompleted")} value={counts.completed} tone="completed" />
        <StatChip label={t("statFailed")} value={counts.failed} tone="failed" />
      </div>
    </div>
  );
}

function SystemCard({ system, counts }: { system: SystemRow; counts: Counts }) {
  const t = useT("dashboard");
  const { activeOrg } = useOrg();
  const deploymentsQuery = useSystemDeployments({
    orgId: activeOrg?.id,
    systemId: system.id,
    repo: system.repo,
  });
  const latestDeployment = deploymentsQuery.data?.[0];
  return (
    <Link
      to="/system/$slug"
      params={{ slug: system.slug }}
      search={{ tab: "pending" }}
      className="group rounded-lg border bg-card p-5 shadow-sm transition-all hover:border-primary/50 hover:shadow-md dark:shadow-none dark:hover:shadow-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <SystemFavicon systemId={system.id} name={system.name} className="h-10 w-10" />
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{system.name}</h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{system.slug}</p>
          </div>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      {system.description && (
        <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{system.description}</p>
      )}
      {latestDeployment && (
        <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <DeploymentState state={latestDeployment.state} />
          <span className="truncate">{latestDeployment.environment}</span>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1.5">
        {counts.awaiting_approval > 0 && (
          <StatChip
            label={t("statAwaitingApprovalShort")}
            value={counts.awaiting_approval}
            tone="awaiting-approval"
          />
        )}
        <StatChip label={t("statPendingShort")} value={counts.pending} tone="pending" />
        <StatChip label={t("statInProgressShort")} value={counts.in_progress} tone="in-progress" />
        {counts.in_review > 0 && (
          <StatChip label={t("statInReviewShort")} value={counts.in_review} tone="in-review" />
        )}
        <StatChip label={t("statCompletedShort")} value={counts.completed} tone="completed" />
        {counts.failed > 0 && (
          <StatChip label={t("statFailedShort")} value={counts.failed} tone="failed" />
        )}
      </div>
    </Link>
  );
}

function RequesterEmptyState() {
  const t = useT("dashboard");
  return (
    <div className="rounded-lg border border-dashed bg-card/50 p-8 text-center">
      <LayoutGrid className="mx-auto h-8 w-8 text-muted-foreground/60" />
      <h2 className="mt-3 font-semibold">{t("requesterEmptyTitle")}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
        {t("requesterEmptyDescription")}
      </p>
    </div>
  );
}

function GettingStarted({
  apiKeysCount,
  tasksTotal,
}: {
  apiKeysCount: number;
  tasksTotal: number;
}) {
  const t = useT("dashboard");
  // Passo 1 (sistema) sempre pendente aqui — este guia só aparece sem sistemas.
  const steps = [
    {
      done: false,
      title: t("gsStep1Title"),
      desc: t("gsStep1Desc"),
      cta: { to: "/new-system" as const, label: t("gsStep1Cta"), icon: Plus },
    },
    {
      done: apiKeysCount > 0,
      title: t("gsStep2Title"),
      desc: t("gsStep2Desc"),
      cta: { to: "/security" as const, label: t("gsStep2Cta"), icon: KeyRound },
    },
    {
      done: tasksTotal > 0,
      title: t("gsStep3Title"),
      desc: t("gsStep3Desc"),
      cta: { to: "/new-task" as const, label: t("gsStep3Cta"), icon: Plus },
    },
  ];
  const done = steps.filter((s) => s.done).length;

  return (
    <div className="rounded-lg border bg-card p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">{t("gsTitle")}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{t("gsSubtitle")}</p>
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {t("gsProgress", { done, total: steps.length })}
        </span>
      </div>

      <ol className="mt-5 space-y-3">
        {steps.map((s, i) => {
          const CtaIcon = s.cta.icon;
          return (
            <li
              key={i}
              className="flex items-start gap-3 rounded-lg border p-3.5 transition-colors"
            >
              {s.done ? (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-status-completed" />
              ) : (
                <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground/40" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={
                    s.done ? "font-medium text-muted-foreground line-through" : "font-medium"
                  }
                >
                  {s.title}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{s.desc}</p>
              </div>
              {!s.done && (
                <Button asChild size="sm" variant="outline" className="shrink-0">
                  <Link to={s.cta.to}>
                    <CtaIcon className="mr-1 h-4 w-4" /> {s.cta.label}
                  </Link>
                </Button>
              )}
            </li>
          );
        })}

        {/* Passo 4 — informativo (não rastreável pelo servidor): conectar o repo. */}
        <li className="flex items-start gap-3 rounded-lg border p-3.5">
          <Terminal className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground/70" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">{t("gsStep4Title")}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">{t("gsStep4Desc")}</p>
            <pre className="mt-2 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">
              npx sturnix@latest init
            </pre>
          </div>
        </li>
      </ol>

      {done === steps.length && (
        <p className="mt-4 text-sm font-medium text-status-completed">{t("gsDone")}</p>
      )}
    </div>
  );
}
