import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  GitMerge,
  GitPullRequest,
  RotateCcw,
  XCircle,
  Zap,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { supabase } from "@/lib/supabase-browser";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/use-org";
import { useSystemFilter } from "@/hooks/use-system-filter";
import { useT, useLocale } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

export const Route = createFileRoute("/_authenticated/activity")({
  component: ActivityPage,
});

type ActivityRow = {
  id: string;
  event: string;
  detail: { agent_name?: string; error_message?: string; pr_url?: string } | null;
  created_at: string;
  task_id: string;
  tasks: {
    id: string;
    title: string;
    org_id: string;
    systems: { slug: string; name: string } | null;
  } | null;
};

// Eventos de marco (exclui "progress", granular demais para um feed org-wide).
const MILESTONE_EVENTS = [
  "claimed",
  "released",
  "completed",
  "failed",
  "pr_submitted",
  "pr_merged",
  "pr_closed",
  "pr_opened",
  "trigger_fired",
];

function ActivityPage() {
  const t = useT("activity");
  usePageTitle(t("title"));
  const { locale } = useLocale();
  const dfLocale = locale === "pt" ? ptBR : enUS;
  const { activeOrg } = useOrg();
  const { systemFilter } = useSystemFilter();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["activity", activeOrg?.id, systemFilter],
    enabled: !!activeOrg,
    queryFn: async () => {
      // systems!inner permite filtrar pelo slug do sistema (filtro global).
      let query = supabase
        .from("task_events")
        .select(
          "id, event, detail, created_at, task_id, tasks!inner(id, title, org_id, systems!inner(slug, name))",
        )
        .eq("tasks.org_id", activeOrg!.id)
        .in("event", MILESTONE_EVENTS);
      if (systemFilter) query = query.eq("tasks.systems.slug", systemFilter);
      const { data, error } = await query.order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return (data ?? []) as unknown as ActivityRow[];
    },
  });

  // Realtime: qualquer novo task_event revalida o feed (o filtro por org é
  // reaplicado no refetch, já que task_events não tem org_id próprio).
  useEffect(() => {
    if (!activeOrg) return;
    const ch = supabase
      .channel(`activity:${activeOrg.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "task_events" }, () =>
        qc.invalidateQueries({ queryKey: ["activity", activeOrg.id] }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [activeOrg, qc]);

  return (
    <div className="space-y-6">
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 rounded-lg" />
          ))}
        </div>
      ) : !data || data.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center">
          <p className="text-sm font-medium">{t("empty")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("emptyHint")}</p>
        </div>
      ) : (
        <ol className="rounded-lg border bg-card">
          {data.map((row) => (
            <ActivityItem key={row.id} row={row} dfLocale={dfLocale} t={t} />
          ))}
        </ol>
      )}
    </div>
  );
}

function ActivityItem({
  row,
  dfLocale,
  t,
}: {
  row: ActivityRow;
  dfLocale: typeof ptBR;
  t: (k: string, v?: Record<string, string | number>) => string;
}) {
  const { icon, label } = describe(row, t);
  const system = row.tasks?.systems;
  const actor = row.detail?.agent_name;

  return (
    <li className="flex items-start gap-3 border-b px-4 py-3 last:border-0">
      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          {actor && <span className="font-medium">{actor} </span>}
          <span className="text-muted-foreground">{label} </span>
          {row.tasks ? (
            <Link
              to="/task/$id"
              params={{ id: row.task_id }}
              className="font-medium text-foreground hover:underline"
            >
              {row.tasks.title}
            </Link>
          ) : (
            <span className="font-medium text-foreground">{row.task_id.slice(0, 8)}</span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {system ? system.name : t("unknownSystem")}
          {" · "}
          {formatDistanceToNow(new Date(row.created_at), { addSuffix: true, locale: dfLocale })}
        </p>
      </div>
    </li>
  );
}

function describe(
  row: ActivityRow,
  t: (k: string, v?: Record<string, string | number>) => string,
): { icon: React.ReactNode; label: string } {
  switch (row.event) {
    case "claimed":
      return { icon: <Bot className="h-4 w-4 text-status-in-progress" />, label: t("claimed") };
    case "released":
      return {
        icon: <RotateCcw className="h-4 w-4 text-muted-foreground" />,
        label: t("released"),
      };
    case "completed":
      return {
        icon: <CheckCircle2 className="h-4 w-4 text-status-completed" />,
        label: t("completed"),
      };
    case "failed":
      return { icon: <AlertCircle className="h-4 w-4 text-status-failed" />, label: t("failed") };
    case "pr_submitted":
    case "pr_opened":
      return {
        icon: <GitPullRequest className="h-4 w-4 text-status-in-review" />,
        label: t("prSubmitted"),
      };
    case "pr_merged":
      return { icon: <GitMerge className="h-4 w-4 text-status-completed" />, label: t("prMerged") };
    case "pr_closed":
      return { icon: <XCircle className="h-4 w-4 text-muted-foreground" />, label: t("prClosed") };
    case "trigger_fired":
      return { icon: <Zap className="h-4 w-4 text-status-failed" />, label: t("triggerFired") };
    default:
      return { icon: <Bot className="h-4 w-4 text-muted-foreground" />, label: t("event") };
  }
}
