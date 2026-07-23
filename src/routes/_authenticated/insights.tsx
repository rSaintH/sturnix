import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { useStatusLabel, type TaskStatus } from "@/components/status-badge";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";

export const Route = createFileRoute("/_authenticated/insights")({
  component: InsightsPage,
});

const STATUS_ORDER: TaskStatus[] = ["pending", "in_progress", "in_review", "completed", "failed"];

const STATUS_VAR: Record<TaskStatus, string> = {
  pending: "var(--status-pending)",
  in_progress: "var(--status-in-progress)",
  in_review: "var(--status-in-review)",
  completed: "var(--status-completed)",
  failed: "var(--status-failed)",
};

type TaskRow = {
  id: string;
  system_id: string;
  status: string;
  agent_name: string | null;
  tokens_used: number | null;
  duration_seconds: number | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
};

// Duração efetiva de uma task em segundos (usa duration_seconds; senão deriva
// de started_at/completed_at). Retorna null quando não dá para saber.
function taskDuration(t: TaskRow): number | null {
  if (t.duration_seconds != null) return t.duration_seconds;
  if (t.started_at && t.completed_at) {
    return (new Date(t.completed_at).getTime() - new Date(t.started_at).getTime()) / 1000;
  }
  return null;
}

function average(nums: number[]): number | null {
  return nums.length > 0 ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
}

type SystemRow = { id: string; name: string; slug: string };

function InsightsPage() {
  const t = useT("insights");
  usePageTitle(t("title"));
  const statusLabel = useStatusLabel();
  const { activeOrg } = useOrg();
  const [systemId, setSystemId] = useState<string>("all");
  const [apiKeyId, setApiKeyId] = useState<string>("all");
  const [period, setPeriod] = useState<string>("30");

  const PERIODS = [
    { value: "7", label: t("period7") },
    { value: "30", label: t("period30") },
    { value: "90", label: t("period90") },
  ] as const;

  const { data: systems } = useQuery({
    queryKey: ["insights-systems", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug")
        .eq("org_id", activeOrg!.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as SystemRow[];
    },
  });

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["insights-tasks", activeOrg?.id, period],
    enabled: !!activeOrg,
    queryFn: async () => {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - Number(period));
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id, system_id, status, agent_name, tokens_used, duration_seconds, created_at, started_at, completed_at",
        )
        .eq("org_id", activeOrg!.id)
        .gte("created_at", cutoff.toISOString());
      if (error) throw error;
      return (data ?? []) as TaskRow[];
    },
  });

  // API keys da org para o seletor (revogadas incluídas, com tag).
  const { data: apiKeys } = useQuery({
    queryKey: ["insights-api-keys", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("api_keys")
        .select("id, name, revoked")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as { id: string; name: string; revoked: boolean }[];
    },
  });

  // Task_ids reivindicados por cada API key (eventos "claimed" com api_key_id no
  // detail). A atribuição é por HISTÓRICO: uma task pode ter várias keys.
  const { data: claimsByKey } = useQuery({
    queryKey: ["insights-claims-by-key", activeOrg?.id, period],
    enabled: !!activeOrg && apiKeyId !== "all",
    queryFn: async () => {
      const cutoff = new Date();
      cutoff.setDate(cutoff.getDate() - Number(period));
      const { data, error } = await supabase
        .from("task_events")
        .select("task_id, detail, tasks!inner(org_id)")
        .eq("event", "claimed")
        .eq("tasks.org_id", activeOrg!.id)
        .gte("created_at", cutoff.toISOString());
      if (error) throw error;
      const map: Record<string, Set<string>> = {};
      for (const row of (data ?? []) as unknown as {
        task_id: string;
        detail: { api_key_id?: string | null } | null;
      }[]) {
        const k = row.detail?.api_key_id;
        if (!k) continue;
        (map[k] ??= new Set()).add(row.task_id);
      }
      return map;
    },
  });

  const filtered = useMemo(() => {
    const keyTaskIds = apiKeyId !== "all" ? claimsByKey?.[apiKeyId] : null;
    return (tasks ?? []).filter(
      (t) =>
        (systemId === "all" || t.system_id === systemId) &&
        (apiKeyId === "all" || (keyTaskIds?.has(t.id) ?? false)),
    );
  }, [tasks, systemId, apiKeyId, claimsByKey]);

  const stats = useMemo(() => {
    const completed = filtered.filter((t) => t.status === "completed").length;
    const failed = filtered.filter((t) => t.status === "failed").length;
    const finished = completed + failed;
    const durations = filtered.map(taskDuration).filter((d): d is number => d != null && d > 0);
    // Espera na fila: do created_at até o started_at (claim).
    const waits = filtered
      .filter((t) => t.started_at)
      .map((t) => (new Date(t.started_at!).getTime() - new Date(t.created_at).getTime()) / 1000)
      .filter((w) => w >= 0);
    return {
      total: filtered.length,
      pending: filtered.filter((t) => t.status === "pending").length,
      successRate: finished > 0 ? Math.round((completed / finished) * 100) : null,
      avgDuration: average(durations),
      avgWait: average(waits),
      tokens: filtered.reduce((sum, t) => sum + (t.tokens_used ?? 0), 0),
    };
  }, [filtered]);

  const byStatus = useMemo(
    () =>
      STATUS_ORDER.map((s) => ({
        status: statusLabel(s),
        key: s,
        total: filtered.filter((t) => t.status === s).length,
      })),
    [filtered, statusLabel],
  );

  const byAgent = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of filtered) {
      if (!t.agent_name) continue;
      map.set(t.agent_name, (map.get(t.agent_name) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([agent, total]) => ({ agent, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);
  }, [filtered]);

  const bySystem = useMemo(() => {
    return (systems ?? [])
      .map((s) => {
        const rows = (tasks ?? []).filter((t) => t.system_id === s.id);
        const durations = rows.map(taskDuration).filter((d): d is number => d != null && d > 0);
        return {
          id: s.id,
          name: s.name,
          total: rows.length,
          completed: rows.filter((t) => t.status === "completed").length,
          failed: rows.filter((t) => t.status === "failed").length,
          pending: rows.filter((t) => t.status === "pending").length,
          avgDuration: average(durations),
          tokens: rows.reduce((sum, t) => sum + (t.tokens_used ?? 0), 0),
        };
      })
      .filter((s) => s.total > 0);
  }, [systems, tasks]);

  const tooltipStyle = {
    backgroundColor: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: "0.5rem",
    color: "var(--popover-foreground)",
    fontSize: "0.75rem",
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Select value={systemId} onValueChange={setSystemId}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("systemPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("allSystems")}</SelectItem>
            {(systems ?? []).map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={apiKeyId} onValueChange={setApiKeyId}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder={t("apiKeyPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("allApiKeys")}</SelectItem>
            {(apiKeys ?? []).map((k) => (
              <SelectItem key={k.id} value={k.id}>
                {k.name}
                {k.revoked ? ` · ${t("apiKeyRevoked")}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={period} onValueChange={setPeriod}>
          <SelectTrigger className="w-44">
            <SelectValue placeholder={t("periodPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {PERIODS.map((p) => (
              <SelectItem key={p.value} value={p.value}>
                {p.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {apiKeyId !== "all" && (
          <p className="w-full text-xs text-muted-foreground">{t("apiKeyFilterHint")}</p>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-lg" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t("emptyPeriod")}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatTile label={t("statTasksInPeriod")} value={String(stats.total)} />
            <StatTile
              label={t("statSuccessRate")}
              value={stats.successRate != null ? `${stats.successRate}%` : "—"}
              hint={t("statSuccessRateHint")}
            />
            <StatTile
              label={t("statAvgDuration")}
              value={stats.avgDuration != null ? formatDuration(stats.avgDuration) : "—"}
            />
            <StatTile
              label={t("statPending")}
              value={String(stats.pending)}
              hint={t("statPendingHint")}
            />
            <StatTile
              label={t("statAvgWait")}
              value={stats.avgWait != null ? formatDuration(stats.avgWait) : "—"}
              hint={t("statAvgWaitHint")}
            />
            <StatTile label={t("statTokens")} value={stats.tokens.toLocaleString("pt-BR")} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-4 text-sm font-semibold">{t("chartByStatus")}</h2>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={byStatus} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="status"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--accent)" }} />
                  <Bar
                    dataKey="total"
                    name={t("chartTasksSeries")}
                    maxBarSize={40}
                    radius={[4, 4, 0, 0]}
                  >
                    {byStatus.map((d) => (
                      <Cell key={d.key} fill={STATUS_VAR[d.key]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </section>

            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-4 text-sm font-semibold">{t("chartByAgent")}</h2>
              {byAgent.length === 0 ? (
                <div className="grid h-60 place-items-center text-sm text-muted-foreground">
                  {t("emptyAgents")}
                </div>
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={byAgent}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 8, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="var(--border)"
                      horizontal={false}
                    />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="agent"
                      width={140}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--accent)" }} />
                    <Bar
                      dataKey="total"
                      name={t("chartTasksSeries")}
                      fill="var(--primary)"
                      maxBarSize={20}
                      radius={[0, 4, 4, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </section>
          </div>

          <section className="rounded-lg border bg-card">
            <h2 className="border-b p-4 text-sm font-semibold">{t("tableTitle")}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="p-3 font-medium">{t("colSystem")}</th>
                    <th className="p-3 text-right font-medium">{t("colTotal")}</th>
                    <th className="p-3 text-right font-medium">{t("colCompleted")}</th>
                    <th className="p-3 text-right font-medium">{t("colFailed")}</th>
                    <th className="p-3 text-right font-medium">{t("colPending")}</th>
                    <th className="p-3 text-right font-medium">{t("colAvgDuration")}</th>
                    <th className="p-3 text-right font-medium">{t("colTokens")}</th>
                  </tr>
                </thead>
                <tbody>
                  {bySystem.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="p-3 font-medium">{s.name}</td>
                      <td className="p-3 text-right">{s.total}</td>
                      <td className="p-3 text-right text-status-completed">{s.completed}</td>
                      <td className="p-3 text-right text-status-failed">{s.failed}</td>
                      <td className="p-3 text-right">{s.pending}</td>
                      <td className="p-3 text-right">
                        {s.avgDuration != null ? formatDuration(s.avgDuration) : "—"}
                      </td>
                      <td className="p-3 text-right">{s.tokens.toLocaleString("pt-BR")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}min`;
  return `${Math.floor(m / 60)}h ${m % 60}min`;
}
