import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { ArrowLeft, CheckCircle2, ExternalLink, Github, Rocket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/use-org";
import { supabase, SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";
import { useT } from "@/lib/i18n";
import { usePageTitle } from "@/lib/page-title";
import { githubInstallationSettingsUrl } from "@/lib/github-installation";

type Provider = "github" | "vercel";

export const Route = createFileRoute("/_authenticated/integrations")({
  validateSearch: (search: Record<string, unknown>): { provider?: Provider } => ({
    provider:
      search.provider === "github" || search.provider === "vercel"
        ? (search.provider as Provider)
        : undefined,
  }),
  component: IntegrationsPage,
});

function IntegrationsPage() {
  const t = useT("github");
  const { provider } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  usePageTitle(
    provider
      ? t(provider === "github" ? "sectionGithubTitle" : "sectionVercelTitle")
      : t("pageTitle"),
  );
  const queryClient = useQueryClient();
  const { activeOrg, activeRole } = useOrg();
  const canManage = activeRole === "admin" || activeRole === "owner";

  const { data: app, isLoading: loadingApp } = useQuery({
    queryKey: ["github-app"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("github_app")
        .select("app_id, slug, html_url, org, site_origin")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: installations = [], isLoading: loadingInstallation } = useQuery({
    queryKey: ["github-installations", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("github_installations")
        .select("installation_id, account_login, account_type, installed_at")
        .eq("org_id", activeOrg!.id)
        .order("installed_at");
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) => (query.state.data?.length ? false : 5000),
  });

  const { data: vercelStatus, isLoading: loadingVercel } = useQuery({
    queryKey: ["vercel-status", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("vercel-app", {
        body: { action: "status", org_id: activeOrg!.id },
      });
      if (error) throw error;
      return data as { connected: boolean; team_id: string | null };
    },
  });

  const connectVercel = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("vercel-app", {
        body: {
          action: "authorize_url",
          org_id: activeOrg!.id,
          site_origin: window.location.origin,
        },
      });
      if (error) throw error;
      return data as { url: string };
    },
    onSuccess: (data) => {
      window.location.href = data.url;
    },
    onError: () => toast.error(t("vercelConnectError")),
  });

  // Instalações antigas podem ter account_login/account_type nulos — sem isso
  // o link "Gerenciar" aponta para a URL de usuário e dá 404 quando é org.
  // Re-lê a conta no GitHub uma vez e preenche (self-healing, org ou usuário).
  const refreshInstallations = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.functions.invoke("github-app", {
        body: { action: "refresh_installations", org_id: activeOrg!.id },
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["github-installations"] });
    },
  });

  useEffect(() => {
    if (!activeOrg) return;
    if (installations.some((i) => !i.account_login) && !refreshInstallations.isPending) {
      refreshInstallations.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrg, installations]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("installed") === "1") {
      toast.success(t("appInstalled"));
      window.history.replaceState(null, "", window.location.pathname);
      void queryClient.invalidateQueries({ queryKey: ["github-installations"] });
    }
    if (params.get("vercel_installed") === "1") {
      toast.success(t("vercelInstalled"));
      window.history.replaceState(null, "", window.location.pathname);
      void queryClient.invalidateQueries({ queryKey: ["vercel-status"] });
    }
  }, [queryClient, t]);

  if (!activeOrg || loadingApp || loadingInstallation || loadingVercel) {
    return <Skeleton className="mx-auto h-48 w-full max-w-2xl rounded-lg" />;
  }

  const functionBase = `https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1`;
  const callbackUrl = `${functionBase}/github-app/callback`;
  const setupUrl = `${functionBase}/github-app/setup`;
  const webhookUrl = `${functionBase}/github-webhook`;
  const state = `${window.location.origin}::${activeOrg.id}`;
  const manifest = JSON.stringify({
    name: `workaegis ${SUPABASE_PROJECT_REF.slice(0, 8)}`,
    url: window.location.origin,
    redirect_url: callbackUrl,
    hook_attributes: { url: webhookUrl, active: true },
    setup_url: setupUrl,
    setup_on_update: true,
    public: false,
    default_permissions: { metadata: "read", pull_requests: "read", deployments: "read" },
    default_events: ["pull_request", "deployment_status"],
  });
  const installUrl = app?.slug
    ? `https://github.com/apps/${app.slug}/installations/new?state=${encodeURIComponent(activeOrg.id)}`
    : null;

  if (!provider) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <ProviderCard
          icon={<Github className="h-5 w-5" />}
          title={t("sectionGithubTitle")}
          description={t("intro", { name: activeOrg.name })}
          connected={!!app?.slug && installations.length > 0}
          onSelect={() => navigate({ search: { provider: "github" } })}
        />
        <ProviderCard
          icon={<Rocket className="h-5 w-5" />}
          title={t("sectionVercelTitle")}
          description={t("step4Description")}
          connected={!!vercelStatus?.connected}
          onSelect={() => navigate({ search: { provider: "vercel" } })}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="px-2 text-muted-foreground"
        onClick={() => navigate({ search: {} })}
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        {t("backToIntegrations")}
      </Button>

      {provider === "github" && (
        <IntegrationSection title={t("sectionGithubTitle")}>
          <StepCard
            step={1}
            title={t("step1Title")}
            done={!!app?.slug}
            doneLabel={t("createdLabel")}
          >
            {app?.slug ? (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("appLabel")} <code className="rounded bg-muted px-1">{app.slug}</code>
                  {app.org ? t("registeredBy", { org: app.org }) : ""}
                  {t("credentialsProtected")}
                </p>
                {app.html_url && (
                  <a
                    href={app.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
                  >
                    {t("openAppOnGithub")} <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <p className="mt-3 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                  {t("deploymentsPermissionNote")}
                </p>
              </>
            ) : canManage ? (
              <>
                <p className="text-sm text-muted-foreground">{t("createAppDescription")}</p>
                <form
                  action={`https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`}
                  method="post"
                  className="mt-3"
                >
                  <input type="hidden" name="manifest" value={manifest} />
                  <Button type="submit">
                    <Github className="mr-1 h-4 w-4" /> {t("createGithubApp")}
                  </Button>
                </form>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("appNotCreated")}</p>
            )}
          </StepCard>

          <StepCard
            step={2}
            title={t("step2Title")}
            done={installations.length > 0}
            doneLabel={
              installations.length
                ? `${installations.length} ${installations.length === 1 ? t("accountConnected") : t("accountsConnected")}`
                : ""
            }
          >
            <p className="text-sm text-muted-foreground">
              {t("step2Description", { name: activeOrg.name })}
            </p>
            {installations.map((installation) => (
              <div
                key={installation.installation_id}
                className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 px-3 py-2"
              >
                <div>
                  <p className="text-sm font-medium">
                    {installation.account_login ?? t("githubAccount")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("connectedOn", {
                      date: new Date(installation.installed_at).toLocaleString("pt-BR"),
                    })}
                  </p>
                </div>
                <a
                  href={githubInstallationSettingsUrl({
                    id: installation.installation_id,
                    accountLogin: installation.account_login,
                    accountType: installation.account_type,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  {t("manage")} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
            {canManage && installUrl && (
              <a href={installUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block">
                <Button variant={installations.length ? "outline" : "default"}>
                  <ExternalLink className="mr-1 h-4 w-4" />
                  {installations.length ? t("connectAnotherOrg") : t("installOnRepos")}
                </Button>
              </a>
            )}
          </StepCard>

          <StepCard step={3} title={t("step3Title")} done={false} doneLabel="">
            <p className="text-sm text-muted-foreground">
              {t("step3Before")}
              <strong>{t("step3Configure")}</strong>
              {t("step3After")}
            </p>
          </StepCard>
        </IntegrationSection>
      )}

      {provider === "vercel" && (
        <IntegrationSection title={t("sectionVercelTitle")}>
          <StepCard
            step={1}
            title={t("step4Title")}
            done={!!vercelStatus?.connected}
            doneLabel={t("vercelConnected")}
          >
            <p className="text-sm text-muted-foreground">{t("step4Description")}</p>
            {vercelStatus?.connected && vercelStatus.team_id && (
              <p className="mt-2 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                {t("vercelConnectedTeam", { team: vercelStatus.team_id })}
              </p>
            )}
            {canManage && (
              <Button
                className="mt-3"
                variant={vercelStatus?.connected ? "outline" : "default"}
                onClick={() => connectVercel.mutate()}
                disabled={connectVercel.isPending}
              >
                <Rocket className="mr-1 h-4 w-4" />
                {vercelStatus?.connected ? t("reconnectVercel") : t("connectVercel")}
              </Button>
            )}
          </StepCard>
        </IntegrationSection>
      )}
    </div>
  );
}

function ProviderCard({
  icon,
  title,
  description,
  connected,
  onSelect,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  connected: boolean;
  onSelect: () => void;
}) {
  const t = useT("github");
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex w-full items-center gap-3 rounded-lg border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/50 hover:shadow-md dark:shadow-none dark:hover:shadow-none"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="font-medium">{title}</p>
          {connected && (
            <span className="inline-flex items-center gap-1 text-xs text-status-completed">
              <CheckCircle2 className="h-3 w-3" />
              {t("vercelConnected")}
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-sm text-muted-foreground">{description}</p>
      </div>
    </button>
  );
}

function IntegrationSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h2>
      <div className="divide-y rounded-lg border bg-card px-4">{children}</div>
    </section>
  );
}

function StepCard({
  step,
  title,
  done,
  doneLabel,
  children,
}: {
  step: number;
  title: string;
  done: boolean;
  doneLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="py-6">
      <div className="mb-2 flex items-center gap-2">
        <span
          className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${
            done ? "bg-status-completed text-status-completed-foreground" : "bg-muted"
          }`}
        >
          {done ? <CheckCircle2 className="h-4 w-4" /> : step}
        </span>
        <h2 className="text-sm font-semibold">{title}</h2>
        {done && doneLabel && (
          <span className="ml-auto text-xs text-status-completed">{doneLabel}</span>
        )}
      </div>
      {children}
    </section>
  );
}
