import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, GitBranch, RefreshCw, Rocket, ScrollText } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { enUS, ptBR } from "date-fns/locale";
import { supabase } from "@/lib/supabase-browser";
import { useOrg } from "@/hooks/use-org";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DeploymentSyncError,
  type SystemDeployment,
  useSystemDeployments,
} from "@/hooks/use-system-deployments";
import { useLocale, useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { deploymentFaviconUrl, latestProductionDeployment } from "@/lib/deployments";

export function DeploymentFavicon({
  deployment,
  name,
  className,
}: {
  deployment: SystemDeployment | undefined;
  name: string;
  className?: string;
}) {
  const src = deploymentFaviconUrl(deployment);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [src]);

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]",
        className,
      )}
      aria-hidden="true"
    >
      {src && !failed ? (
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="text-xs font-semibold uppercase">{name.slice(0, 1)}</span>
      )}
    </span>
  );
}

// Favicon de um sistema para listas (sidebar, command palette, breadcrumb).
// LÊ a tabela system_deployments (SELECT barato, cacheado) em vez de disparar
// o sync via edge function — importante porque a sidebar fica sempre montada.
// A tabela é mantida fresca pelos syncs do dashboard/página do sistema.
export function SystemFavicon({
  systemId,
  name,
  className,
}: {
  systemId: string;
  name: string;
  className?: string;
}) {
  const { activeOrg } = useOrg();
  const { data } = useQuery({
    queryKey: ["system-deployments-cached", activeOrg?.id, systemId],
    enabled: !!activeOrg?.id && !!systemId,
    staleTime: 300_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("system_deployments")
        .select("environment, state, environment_url, created_at")
        .eq("org_id", activeOrg!.id)
        .eq("system_id", systemId)
        .order("created_at", { ascending: false });
      return (data ?? []) as unknown as SystemDeployment[];
    },
  });
  return (
    <DeploymentFavicon
      deployment={latestProductionDeployment(data)}
      name={name}
      className={className}
    />
  );
}

function statePresentation(state: string, t: ReturnType<typeof useT<"deployments">>) {
  const values: Record<string, { label: string; dot: string }> = {
    success: { label: t("stateSuccess"), dot: "bg-status-completed" },
    failure: { label: t("stateFailure"), dot: "bg-status-failed" },
    error: { label: t("stateError"), dot: "bg-status-failed" },
    pending: { label: t("statePending"), dot: "bg-status-in-progress" },
    in_progress: { label: t("statePending"), dot: "bg-status-in-progress" },
    queued: { label: t("stateQueued"), dot: "bg-status-pending" },
    inactive: { label: t("stateInactive"), dot: "bg-muted-foreground" },
  };
  return values[state] ?? { label: t("stateUnknown"), dot: "bg-muted-foreground" };
}

export function DeploymentState({ state }: { state: string }) {
  const t = useT("deployments");
  const presentation = statePresentation(state, t);
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium">
      <span className={cn("h-1.5 w-1.5 rounded-full", presentation.dot)} />
      {presentation.label}
    </span>
  );
}

type DeploymentQuery = ReturnType<typeof useSystemDeployments>;

// Uma linha de deployment — reaproveitada pelo painel do sistema e pela
// página /deployments, para manter a apresentação idêntica em toda a shell.
function DeploymentRow({ deployment }: { deployment: SystemDeployment }) {
  const t = useT("deployments");
  const { locale } = useLocale();
  const isProduction = deployment.environment?.toLowerCase() === "production";
  const destination = deployment.environment_url;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <DeploymentFavicon
        deployment={deployment}
        name={deployment.environment ?? "V"}
        className="h-8 w-8"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">
            {isProduction ? t("production") : deployment.environment || t("preview")}
          </span>
          <DeploymentState state={deployment.state} />
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {deployment.git_ref && (
            <span className="inline-flex items-center gap-1">
              <GitBranch className="h-3 w-3" />
              {deployment.git_ref}
            </span>
          )}
          {deployment.commit_sha && (
            <code className="tabular-nums">{deployment.commit_sha.slice(0, 7)}</code>
          )}
          <span>
            {formatDistanceToNow(new Date(deployment.updated_at), {
              addSuffix: true,
              locale: locale === "pt" ? ptBR : enUS,
            })}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-1">
        {deployment.log_url && (
          <Button asChild variant="ghost" size="icon" className="h-8 w-8">
            <a
              href={deployment.log_url}
              target="_blank"
              rel="noreferrer"
              aria-label={t("openLogs")}
              title={t("openLogs")}
            >
              <ScrollText />
            </a>
          </Button>
        )}
        {destination && (
          <Button asChild variant="ghost" size="icon" className="h-8 w-8">
            <a
              href={destination}
              target="_blank"
              rel="noreferrer"
              aria-label={t("openDeployment")}
              title={t("openDeployment")}
            >
              <ExternalLink />
            </a>
          </Button>
        )}
      </div>
    </li>
  );
}

// Corpo compartilhado: resolve os estados (sem repo / carregando / erro /
// vazio / lista). Fica dentro de um card — sem borda/fundo próprios.
export function DeploymentsBody({
  query,
  repo,
  limit = 6,
}: {
  query: DeploymentQuery;
  repo: string | null | undefined;
  limit?: number;
}) {
  const t = useT("deployments");
  const deployments = useMemo(() => query.data?.slice(0, limit) ?? [], [query.data, limit]);
  const permissionRequired =
    query.error instanceof DeploymentSyncError &&
    query.error.code === "deployments_permission_required";
  const connectionRequired =
    query.error instanceof DeploymentSyncError && query.error.code === "repository_not_installed";

  if (!repo) {
    return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("noRepo")}</p>;
  }
  if (query.isLoading) {
    return (
      <div className="space-y-2 p-3">
        <Skeleton className="h-14 w-full rounded-lg" />
        <Skeleton className="h-14 w-full rounded-lg" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="px-4 py-6 text-center text-sm text-muted-foreground">
        <p>
          {permissionRequired
            ? t("permissionRequired")
            : connectionRequired
              ? t("connectionRequired")
              : t("syncError")}
        </p>
        {(permissionRequired || connectionRequired) && (
          <Link
            to="/integrations"
            search={{ provider: "github" }}
            className="mt-2 inline-block font-medium text-primary hover:underline"
          >
            {t("openGithubSettings")}
          </Link>
        )}
      </div>
    );
  }
  if (deployments.length === 0) {
    return <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("empty")}</p>;
  }
  return (
    <ul className="divide-y">
      {deployments.map((deployment) => (
        <DeploymentRow key={deployment.github_deployment_id} deployment={deployment} />
      ))}
    </ul>
  );
}

export function SystemDeploymentsPanel({
  orgId,
  systemId,
  repo,
}: {
  orgId: string | undefined;
  systemId: string | undefined;
  repo: string | null | undefined;
}) {
  const t = useT("deployments");
  const query = useSystemDeployments({ orgId, systemId, repo, poll: true });

  return (
    <section
      className="overflow-hidden rounded-lg border bg-card shadow-sm dark:shadow-none"
      aria-labelledby="deployments-title"
    >
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Rocket className="h-4 w-4 text-muted-foreground" />
          <h2 id="deployments-title" className="text-sm font-semibold">
            {t("title")}
          </h2>
          <span className="truncate text-xs text-muted-foreground">{t("provider")}</span>
        </div>
        {repo && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            aria-label={t("refresh")}
            title={t("refresh")}
          >
            <RefreshCw className={cn(query.isFetching && "animate-spin")} />
          </Button>
        )}
      </div>
      <DeploymentsBody query={query} repo={repo} />
    </section>
  );
}
