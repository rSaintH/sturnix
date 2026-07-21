import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, ArrowRight, ListChecks } from "lucide-react";
import { useOrg } from "@/hooks/use-org";
import { usePageTitle } from "@/lib/page-title";
import { useT } from "@/lib/i18n";
import { DeploymentFavicon, DeploymentState } from "@/components/system-deployments";
import { useSystemDeployments } from "@/hooks/use-system-deployments";
import { latestProductionDeployment } from "@/lib/deployments";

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
  pending: number;
  in_progress: number;
  in_review: number;
  completed: number;
  failed: number;
};

const emptyCounts = (): Counts => ({
  pending: 0,
  in_progress: 0,
  in_review: 0,
  completed: 0,
  failed: 0,
});

async function fetchDashboard(orgId: string) {
  const [{ data: systems, error: se }, { data: tasks, error: te }] = await Promise.all([
    supabase
      .from("systems")
      .select("id, name, slug, description, repo")
      .eq("org_id", orgId)
      .order("created_at", { ascending: false }),
    supabase.from("tasks").select("system_id, status").eq("org_id", orgId),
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
            <EmptyState />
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
  tone: "pending" | "in-progress" | "in-review" | "completed" | "failed";
}) {
  const dotClass = {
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
    counts.pending + counts.in_progress + counts.in_review + counts.completed + counts.failed;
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
  const productionDeployment = latestProductionDeployment(deploymentsQuery.data);
  return (
    <Link
      to="/system/$slug"
      params={{ slug: system.slug }}
      search={{ tab: "pending" }}
      className="group rounded-lg border bg-card p-5 shadow-sm transition-all hover:border-primary/50 hover:shadow-md dark:shadow-none dark:hover:shadow-none"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <DeploymentFavicon
            deployment={productionDeployment}
            name={system.name}
            className="h-10 w-10"
          />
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

function EmptyState() {
  const t = useT("dashboard");
  return (
    <div className="rounded-lg border border-dashed p-10 text-center">
      <p className="text-lg font-medium">{t("emptyTitle")}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t("emptyDescription")}</p>
    </div>
  );
}
