import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { CheckCircle2, ExternalLink, Github } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOrg } from "@/hooks/use-org";
import { supabase, SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";

export const Route = createFileRoute("/_authenticated/github")({ component: GithubPage });

function GithubPage() {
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

  const { data: installation, isLoading: loadingInstallation } = useQuery({
    queryKey: ["github-installation", activeOrg?.id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("github_installations")
        .select("installation_id, account_login, installed_at")
        .eq("org_id", activeOrg!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (query) => (query.state.data ? false : 5000),
  });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("installed") === "1") {
      toast.success("GitHub App instalado!");
      window.history.replaceState(null, "", window.location.pathname);
      void queryClient.invalidateQueries({ queryKey: ["github-installation"] });
    }
  }, [queryClient]);

  if (!activeOrg || loadingApp || loadingInstallation) {
    return <Skeleton className="mx-auto h-48 w-full max-w-2xl rounded-lg" />;
  }

  const functionBase = `https://${SUPABASE_PROJECT_REF}.supabase.co/functions/v1`;
  const callbackUrl = `${functionBase}/github-app/callback`;
  const setupUrl = `${functionBase}/github-app/setup`;
  const webhookUrl = `${functionBase}/github-webhook`;
  const state = `${window.location.origin}::${activeOrg.id}`;
  const manifest = JSON.stringify({
    name: `AgentQueue ${SUPABASE_PROJECT_REF.slice(0, 8)}`,
    url: window.location.origin,
    redirect_url: callbackUrl,
    hook_attributes: { url: webhookUrl, active: true },
    setup_url: setupUrl,
    setup_on_update: true,
    public: false,
    default_permissions: { metadata: "read", pull_requests: "read" },
    default_events: ["pull_request"],
  });
  const installUrl = app?.slug
    ? `https://github.com/apps/${app.slug}/installations/new?state=${encodeURIComponent(activeOrg.id)}`
    : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Github className="h-6 w-6" /> Integração GitHub
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Instale o App da plataforma nos repositórios de {activeOrg.name}. PRs mergeados concluem
          as tarefas desta organização automaticamente.
        </p>
      </div>

      <StepCard step={1} title="GitHub App da plataforma" done={!!app?.slug} doneLabel="Criado">
        {app?.slug ? (
          <>
            <p className="text-sm text-muted-foreground">
              App <code className="rounded bg-muted px-1">{app.slug}</code>
              {app.org ? ` registrado por ${app.org}` : ""}. As credenciais globais ficam protegidas
              no Supabase.
            </p>
            {app.html_url && (
              <a
                href={app.html_url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
              >
                Abrir o App no GitHub <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </>
        ) : canManage ? (
          <>
            <p className="text-sm text-muted-foreground">
              Crie uma única vez o GitHub App usado pela plataforma. O GitHub configurará webhook,
              permissões e URLs de setup pelo manifest.
            </p>
            <form
              action={`https://github.com/settings/apps/new?state=${encodeURIComponent(state)}`}
              method="post"
              className="mt-3"
            >
              <input type="hidden" name="manifest" value={manifest} />
              <Button type="submit">
                <Github className="mr-1 h-4 w-4" /> Criar GitHub App
              </Button>
            </form>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            O App ainda não foi criado. Um administrador da organização precisa iniciar o fluxo.
          </p>
        )}
      </StepCard>

      <StepCard
        step={2}
        title="Repositórios da organização"
        done={!!installation}
        doneLabel={
          installation ? `Instalado em ${installation.account_login ?? "conta GitHub"}` : ""
        }
      >
        <p className="text-sm text-muted-foreground">
          A seleção dos repositórios é feita no GitHub e fica vinculada somente a {activeOrg.name}.
        </p>
        {installation && (
          <p className="mt-1 text-xs text-muted-foreground">
            Installation {installation.installation_id} ·{" "}
            {new Date(installation.installed_at).toLocaleString("pt-BR")}
          </p>
        )}
        {canManage && installUrl && (
          <a href={installUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block">
            <Button variant={installation ? "outline" : "default"}>
              <ExternalLink className="mr-1 h-4 w-4" />
              {installation ? "Gerenciar repositórios no GitHub" : "Instalar nos repositórios"}
            </Button>
          </a>
        )}
      </StepCard>

      <StepCard step={3} title="Apontar cada sistema para o repositório" done={false} doneLabel="">
        <p className="text-sm text-muted-foreground">
          Na página de cada sistema, clique em <strong>Configurar</strong> e preencha o repositório
          (<code className="rounded bg-muted px-1">org/nome-repo</code>). O ciclo fica: agente abre
          PR → tarefa em revisão → merge → concluída.
        </p>
      </StepCard>
    </div>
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
    <section className="rounded-lg border bg-card p-4">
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
