import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase, SUPABASE_PROJECT_REF } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle2, ExternalLink, Github } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/github")({
  component: GithubPage,
});

const PROJECT_REF = (import.meta.env.VITE_SUPABASE_PROJECT_ID as string | undefined) || SUPABASE_PROJECT_REF;
const FUNCTIONS_BASE = `https://${PROJECT_REF}.supabase.co/functions/v1`;
const DEFAULT_ORG = "Giacomoni-Contabilidade";

function GithubPage() {
  const [org, setOrg] = useState(DEFAULT_ORG);

  const { data: app, isLoading } = useQuery({
    queryKey: ["github-app"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("github_app")
        .select("app_id, slug, html_url, org, installation_id, installed_at")
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    refetchInterval: (q) => (q.state.data?.installed_at ? false : 5000),
  });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("installed") === "1") {
      toast.success("GitHub App instalado!");
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const configured = !!app?.app_id;
  const installed = !!app?.installation_id;

  const manifest = JSON.stringify({
    name: "AgentQueue Giacomoni",
    url: typeof window !== "undefined" ? window.location.origin : "",
    hook_attributes: { url: `${FUNCTIONS_BASE}/github-webhook` },
    redirect_url: `${FUNCTIONS_BASE}/github-app/callback`,
    setup_url: `${FUNCTIONS_BASE}/github-app/setup`,
    setup_on_update: false,
    public: false,
    default_permissions: { pull_requests: "read", metadata: "read" },
    default_events: ["pull_request"],
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Github className="h-6 w-6" /> Integração GitHub
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Conecte um GitHub App para o webhook de PRs ser configurado automaticamente em todos os
          repositórios instalados — sem cadastro manual de webhook por repo.
        </p>
      </div>

      {isLoading ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : (
        <>
          <StepCard
            step={1}
            title="Criar o GitHub App na organização"
            done={configured}
            doneLabel={
              app?.slug
                ? `App "${app.slug}" criado${app.org ? ` em ${app.org}` : ""}`
                : "App criado"
            }
          >
            <p className="text-sm text-muted-foreground">
              Você será redirecionado ao GitHub para confirmar a criação (1 clique). O webhook e o
              secret são configurados automaticamente.
            </p>
            <form
              method="post"
              action={`https://github.com/organizations/${org.trim()}/settings/apps/new?state=${encodeURIComponent(
                typeof window !== "undefined" ? window.location.origin : "",
              )}`}
              className="mt-3 space-y-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="org">Organização</Label>
                <Input id="org" value={org} onChange={(e) => setOrg(e.target.value)} required />
              </div>
              <input type="hidden" name="manifest" value={manifest} />
              <Button type="submit" disabled={!org.trim()}>
                <Github className="mr-1 h-4 w-4" /> Criar GitHub App
              </Button>
            </form>
          </StepCard>

          <StepCard
            step={2}
            title="Instalar nos repositórios"
            done={installed}
            doneLabel={
              installed
                ? `Instalado (installation ${app!.installation_id})`
                : "Aguardando instalação"
            }
          >
            <p className="text-sm text-muted-foreground">
              Escolha em quais repositórios o App atua. PRs mergeados nesses repos concluem as
              tarefas automaticamente.
            </p>
            {configured && (
              <a
                href={`https://github.com/apps/${app!.slug}/installations/new`}
                className="mt-3 inline-block"
              >
                <Button variant={installed ? "outline" : "default"}>
                  <ExternalLink className="mr-1 h-4 w-4" />
                  {installed ? "Gerenciar repositórios" : "Instalar App"}
                </Button>
              </a>
            )}
            {!configured && (
              <p className="mt-3 text-sm text-muted-foreground">Complete o passo 1 primeiro.</p>
            )}
          </StepCard>

          <StepCard
            step={3}
            title="Apontar cada sistema para o repositório"
            done={false}
            doneLabel=""
          >
            <p className="text-sm text-muted-foreground">
              Na página de cada sistema, clique em <strong>Configurar</strong> e preencha o
              repositório (<code className="rounded bg-muted px-1">org/nome-repo</code>). Com isso o
              ciclo fecha: agente abre PR → tarefa em revisão → merge → concluída.
            </p>
          </StepCard>

          {app?.html_url && (
            <p className="text-xs text-muted-foreground">
              App no GitHub:{" "}
              <a
                href={app.html_url}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
              >
                {app.html_url}
              </a>
            </p>
          )}
        </>
      )}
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
    <section className="rounded-xl border bg-card p-4">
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
