import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { GitBranch, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DeploymentFavicon, DeploymentsBody } from "@/components/system-deployments";
import { useSystemDeployments } from "@/hooks/use-system-deployments";
import { latestProductionDeployment } from "@/lib/deployments";
import { useOrg } from "@/hooks/use-org";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/deployments")({
  component: DeploymentsPage,
});

type SystemRow = { id: string; name: string; slug: string; repo: string | null };

function DeploymentsPage() {
  const t = useT("deployments");
  usePageTitle(t("title"));
  const { activeOrg } = useOrg();
  const [selected, setSelected] = useState<string>("__all__");

  const { data: systems, isLoading } = useQuery({
    queryKey: ["deployments-systems", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug, repo")
        .eq("org_id", activeOrg!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SystemRow[];
    },
  });

  if (!activeOrg || isLoading) {
    return <Skeleton className="h-64 w-full rounded-lg" />;
  }

  const all = systems ?? [];
  // Só sistemas com repo têm deployments; a página foca neles.
  const withRepo = all.filter((s) => s.repo);
  const visible = selected === "__all__" ? withRepo : withRepo.filter((s) => s.id === selected);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{t("filterLabel")}</span>
          <Select value={selected} onValueChange={setSelected}>
            <SelectTrigger className="w-56">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">{t("allProjects")}</SelectItem>
              {withRepo.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {withRepo.length === 0 ? (
        <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
          {t("noSystems")}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visible.map((system) => (
            <SystemDeploymentCard key={system.id} orgId={activeOrg.id} system={system} />
          ))}
        </div>
      )}
    </div>
  );
}

function SystemDeploymentCard({ orgId, system }: { orgId: string; system: SystemRow }) {
  const t = useT("deployments");
  const query = useSystemDeployments({
    orgId,
    systemId: system.id,
    repo: system.repo,
    poll: true,
  });
  const production = latestProductionDeployment(query.data);

  return (
    <section className="overflow-hidden rounded-lg border bg-card shadow-sm dark:shadow-none">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <DeploymentFavicon deployment={production} name={system.name} className="h-8 w-8" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{system.name}</p>
            {system.repo && (
              <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                <GitBranch className="h-3 w-3 shrink-0" />
                {system.repo}
              </p>
            )}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0"
          onClick={() => query.refetch()}
          disabled={query.isFetching}
          aria-label={t("refresh")}
          title={t("refresh")}
        >
          <RefreshCw className={cn(query.isFetching && "animate-spin")} />
        </Button>
      </div>
      <DeploymentsBody query={query} repo={system.repo} limit={8} />
    </section>
  );
}
