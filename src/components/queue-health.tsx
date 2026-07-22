import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { formatDistanceToNow } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { supabase } from "@/lib/supabase-browser";
import { useOrg } from "@/hooks/use-org";
import { useT, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Health = { pending: number; inProgress: number; lastClaimAt: string | null };

async function fetchHealth(orgId: string): Promise<Health> {
  const [pending, inProgress, lastClaim] = await Promise.all([
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("status", "pending"),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("status", "in_progress"),
    supabase
      .from("tasks")
      .select("started_at")
      .eq("org_id", orgId)
      .not("started_at", "is", null)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  return {
    pending: pending.count ?? 0,
    inProgress: inProgress.count ?? 0,
    lastClaimAt: (lastClaim.data as { started_at?: string } | null)?.started_at ?? null,
  };
}

// Badge de saúde da fila na topbar: pendentes, em execução e último claim.
export function QueueHealth() {
  const t = useT("topbar");
  const { locale } = useLocale();
  const dfLocale = locale === "pt" ? ptBR : enUS;
  const { activeOrg } = useOrg();
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ["queue-health", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: () => fetchHealth(activeOrg!.id),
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

  const { pending, inProgress, lastClaimAt } = data;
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

  return (
    <Link
      to="/activity"
      title={title}
      className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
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
    </Link>
  );
}
