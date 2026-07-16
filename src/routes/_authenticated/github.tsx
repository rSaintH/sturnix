import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CheckCircle2, ExternalLink, Github } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/github")({
  component: GithubPage,
});

const DEFAULT_ORG = "Giacomoni-Contabilidade";
// App criado manualmente na org. O banco (se preenchido pelo fluxo de
// manifest) tem prioridade; senão usa este slug fixo.
const FALLBACK_APP_SLUG = "agentqueue-giacomoni";

function GithubPage() {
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

  const appSlug = app?.slug ?? FALLBACK_APP_SLUG;
  const installed = !!app?.installation_id;
  const installUrl = `https://github.com/apps/${appSlug}/installations/new`;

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
          <StepCard step={1} title="GitHub App" done doneLabel="Criado">
            <p className="text-sm text-muted-foreground">
              App <code className="rounded bg-muted px-1">{appSlug}</code> criado na organização{" "}
              {DEFAULT_ORG}. O webhook aponta para esta função e a assinatura é validada pelo secret
              guardado no Supabase.
            </p>
            <a
              href={`https://github.com/organizations/${DEFAULT_ORG}/settings/apps/${appSlug}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Abrir configurações do App <ExternalLink className="h-3 w-3" />
            </a>
          </StepCard>

          <StepCard
            step={2}
            title="Escolher repositórios"
            done={installed}
            doneLabel={installed ? `Instalado (installation ${app!.installation_id})` : ""}
          >
            <p className="text-sm text-muted-foreground">
              Escolha no GitHub em quais repositórios o App atua (por segurança, essa seleção é
              sempre feita lá). PRs mergeados nesses repos concluem as tarefas automaticamente.
            </p>
            <a href={installUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block">
              <Button variant={installed ? "outline" : "default"}>
                <ExternalLink className="mr-1 h-4 w-4" />
                {installed ? "Gerenciar repositórios no GitHub" : "Escolher repositórios no GitHub"}
              </Button>
            </a>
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
