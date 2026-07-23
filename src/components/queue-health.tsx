import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { supabase } from "@/lib/supabase-browser";
import { useOrg } from "@/hooks/use-org";
import { useT, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TaskStatus } from "@/components/status-badge";

type PerSystem = Record<string, { pending: number; inProgress: number }>;
type Health = {
  pending: number;
  inProgress: number;
  lastClaimAt: string | null;
  perSystem: PerSystem;
};
type SystemOption = { id: string; name: string; slug: string };

async function fetchHealth(orgId: string): Promise<Health> {
  const [rows, lastClaim] = await Promise.all([
    supabase
      .from("tasks")
      .select("system_id, status")
      .eq("org_id", orgId)
      .in("status", ["pending", "in_progress"])
      .limit(2000),
    supabase
      .from("tasks")
      .select("started_at")
      .eq("org_id", orgId)
      .not("started_at", "is", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const perSystem: PerSystem = {};
  let pending = 0;
  let inProgress = 0;
  for (const r of (rows.data ?? []) as { system_id: string; status: string }[]) {
    const bucket = (perSystem[r.system_id] ??= { pending: 0, inProgress: 0 });
    if (r.status === "pending") {
      pending++;
      bucket.pending++;
    } else {
      inProgress++;
      bucket.inProgress++;
    }
  }
  return {
    pending,
    inProgress,
    lastClaimAt: (lastClaim.data as { started_at?: string } | null)?.started_at ?? null,
    perSystem,
  };
}

// Badge de saúde da fila na topbar: pendentes, em execução e último claim.
export function QueueHealth() {
  const t = useT("topbar");
  const { locale } = useLocale();
  const dfLocale = locale === "pt" ? ptBR : enUS;
  const { activeOrg } = useOrg();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [pickerOpen, setPickerOpen] = useState(false);

  const { data } = useQuery({
    queryKey: ["queue-health", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: () => fetchHealth(activeOrg!.id),
  });

  const { data: systems = [] } = useQuery({
    queryKey: ["queue-health-systems", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug")
        .eq("org_id", activeOrg!.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as SystemOption[];
    },
  });

  useEffect(() => {
    if (!activeOrg) return;
    const ch = supabase
      .channel(`queue-health:${activeOrg.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks", filter: `org_id=eq.${activeOrg.id}` },
        () => qc.invalidateQueries({ queryKey: ["queue-health", activeOrg.id] }),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [activeOrg, qc]);

  if (!activeOrg || !data) return null;

  const { pending, inProgress, lastClaimAt, perSystem } = data;
  const tone = inProgress > 0 ? "active" : pending > 0 ? "waiting" : "idle";
  const label =
    tone === "active" ? t("queueActive") : tone === "waiting" ? t("queueWaiting") : t("queueIdle");
  const dotClass = {
    active: "bg-status-in-progress",
    waiting: "bg-status-pending",
    idle: "bg-muted-foreground/50",
  }[tone];

  const parts: string[] = [];
  if (pending > 0) parts.push(t("queuePending", { count: pending }));
  if (inProgress > 0) parts.push(t("queueRunning", { count: inProgress }));

  const title = lastClaimAt
    ? t("queueLastClaim", {
        when: formatDistanceToNow(new Date(lastClaimAt), { addSuffix: true, locale: dfLocale }),
      })
    : t("queueNoClaim");

  // Só sistemas que têm task pendente ou em execução.
  const withTasks = systems.filter((s) => perSystem[s.id]);
  // Aba de destino por sistema: se tem algo em execução → in_progress; senão pending.
  const tabFor = (id: string): TaskStatus =>
    perSystem[id]?.inProgress ? "in_progress" : "pending";
  // Rótulo de status por sistema (ex.: "1 pendente · 1 em execução").
  const statusFor = (id: string) => {
    const b = perSystem[id];
    const arr: string[] = [];
    if (b?.pending) arr.push(t("queuePending", { count: b.pending }));
    if (b?.inProgress) arr.push(t("queueRunning", { count: b.inProgress }));
    return arr.join(" · ");
  };

  const badgeClass =
    "flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

  const inner = (
    <>
      <span className="relative flex h-2 w-2">
        {tone === "active" && (
          <span
            className={cn(
              "absolute inline-flex h-full w-full animate-ping rounded-full opacity-75",
              dotClass,
            )}
          />
        )}
        <span className={cn("relative inline-flex h-2 w-2 rounded-full", dotClass)} />
      </span>
      <span className="font-medium text-foreground">{label}</span>
      {parts.length > 0 && <span className="hidden sm:inline">· {parts.join(" · ")}</span>}
    </>
  );

  // Nenhum sistema com task: badge informativo, cai no dashboard.
  if (withTasks.length === 0) {
    return (
      <Link to="/dashboard" title={title} className={badgeClass}>
        {inner}
      </Link>
    );
  }

  // Um único sistema com task: link direto na aba do estado dele.
  if (withTasks.length === 1) {
    const s = withTasks[0];
    return (
      <Link
        to="/system/$slug"
        params={{ slug: s.slug }}
        search={{ tab: tabFor(s.id) }}
        title={title}
        className={badgeClass}
      >
        {inner}
      </Link>
    );
  }

  // Vários sistemas com task: seletor mostrando o status de cada um.
  return (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger className={badgeClass} title={title}>
        {inner}
      </PopoverTrigger>
      <PopoverContent align="end" sideOffset={6} className="w-64 p-1">
        {withTasks.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setPickerOpen(false);
              navigate({
                to: "/system/$slug",
                params: { slug: s.slug },
                search: { tab: tabFor(s.id) },
              });
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-foreground outline-none hover:bg-muted"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted text-[10px] font-medium uppercase text-muted-foreground">
              {s.name.slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{statusFor(s.id)}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
