import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge, type TaskStatus } from "@/components/status-badge";
import {
  Plus,
  Bot,
  Check,
  ChevronsUpDown,
  Clock,
  ExternalLink,
  Github,
  LoaderCircle,
  Settings2,
  GitBranch,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { useOrg } from "@/hooks/use-org";

const TAB_VALUES: TaskStatus[] = ["pending", "in_progress", "in_review", "completed", "failed"];

export const Route = createFileRoute("/_authenticated/system/$slug")({
  validateSearch: (search: Record<string, unknown>): { tab: TaskStatus } => ({
    tab: TAB_VALUES.includes(search.tab as TaskStatus) ? (search.tab as TaskStatus) : "pending",
  }),
  component: SystemPage,
});

function SystemPage() {
  const { slug } = useParams({ from: "/_authenticated/system/$slug" });
  const { tab } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const qc = useQueryClient();
  const { activeOrg, activeRole } = useOrg();

  const setTab = (value: TaskStatus) => {
    // replace: mantém um único registro no histórico, então o "Voltar" do
    // detalhe da tarefa retorna direto para a aba que estava ativa.
    navigate({ search: { tab: value }, replace: true });
  };

  const { data: system } = useQuery({
    queryKey: ["system", activeOrg?.id, slug],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug, description, repo, require_pr")
        .eq("org_id", activeOrg!.id)
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["tasks", activeOrg?.id, "system", system?.id],
    enabled: !!activeOrg && !!system?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, status, priority, agent_name, created_at")
        .eq("org_id", activeOrg!.id)
        .eq("system_id", system!.id)
        .order("priority", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!system?.id) return;
    const channel = supabase
      .channel(`tasks:${system.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tasks", filter: `org_id=eq.${activeOrg!.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["tasks", "system", system.id] });
          qc.invalidateQueries({ queryKey: ["dashboard"] });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeOrg, system?.id, qc]);

  if (!system) {
    return <Skeleton className="h-64 w-full rounded-lg" />;
  }

  const filtered = (tasks ?? []).filter((t) => t.status === tab);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">
            <Link to="/dashboard" className="hover:underline">
              Sistemas
            </Link>{" "}
            / {system.slug}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{system.name}</h1>
          {system.description && (
            <p className="mt-1 text-sm text-muted-foreground">{system.description}</p>
          )}
          {system.repo && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <GitBranch className="h-3 w-3" />
              {system.repo}
              {system.require_pr && (
                <span className="rounded bg-muted px-1.5 py-0.5">PR obrigatório</span>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {(activeRole === "admin" || activeRole === "owner") && (
            <SystemSettingsDialog
              system={system}
              onSaved={() => {
                qc.invalidateQueries({ queryKey: ["system", activeOrg?.id, slug] });
                qc.invalidateQueries({ queryKey: ["dashboard"] });
              }}
            />
          )}
          <Link to="/new-task" search={{ system: system.slug }}>
            <Button>
              <Plus className="mr-1 h-4 w-4" /> Nova tarefa
            </Button>
          </Link>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TaskStatus)}>
        <TabsList>
          <TabsTrigger value="pending">Pendentes</TabsTrigger>
          <TabsTrigger value="in_progress">Em andamento</TabsTrigger>
          <TabsTrigger value="in_review">Em revisão</TabsTrigger>
          <TabsTrigger value="completed">Concluídas</TabsTrigger>
          <TabsTrigger value="failed">Falhas</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="mt-4">
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full rounded-lg" />
              <Skeleton className="h-16 w-full rounded-lg" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
              {tab === "pending"
                ? "Nenhuma tarefa pendente 🎉"
                : tab === "in_progress"
                  ? "Nada em andamento agora."
                  : tab === "in_review"
                    ? "Nenhum PR aguardando revisão."
                    : tab === "completed"
                      ? "Nenhuma tarefa concluída ainda."
                      : "Sem falhas por aqui."}
            </div>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {filtered.map((t) => (
                <li key={t.id}>
                  <Link
                    to="/task/$id"
                    params={{ id: t.id }}
                    className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-accent/40"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={t.status as TaskStatus} />
                        {t.priority > 0 && (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                            P{t.priority}
                          </span>
                        )}
                        <span className="truncate font-medium">{t.title}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDistanceToNow(new Date(t.created_at), {
                            addSuffix: true,
                            locale: ptBR,
                          })}
                        </span>
                        {t.agent_name && (
                          <span className="flex items-center gap-1">
                            <Bot className="h-3 w-3" /> {t.agent_name}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SystemSettingsDialog({
  system,
  onSaved,
}: {
  system: {
    id: string;
    name: string;
    description: string | null;
    repo: string | null;
    require_pr: boolean;
  };
  onSaved: () => void;
}) {
  const { activeOrg } = useOrg();
  const [open, setOpen] = useState(false);
  const [repo, setRepo] = useState(system.repo ?? "");
  const [requirePr, setRequirePr] = useState(system.require_pr);
  const [repoPickerOpen, setRepoPickerOpen] = useState(false);
  const [repoSearch, setRepoSearch] = useState("");

  const {
    data: github,
    isLoading: loadingRepositories,
    isError: repositoriesUnavailable,
  } = useQuery({
    queryKey: ["github-repositories", activeOrg?.id],
    enabled: open && !!activeOrg,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("github-app", {
        body: { action: "list_repositories", org_id: activeOrg!.id },
      });
      if (error) throw error;
      return data as {
        installations: Array<{ id: number; account_login: string | null }>;
        app_slug: string | null;
        repositories: Array<{
          id: number;
          full_name: string;
          private: boolean;
          account_login: string | null;
        }>;
      };
    },
  });

  useEffect(() => {
    if (open) {
      setRepo(system.repo ?? "");
      setRequirePr(system.require_pr);
      setRepoSearch("");
    }
  }, [open, system.repo, system.require_pr]);

  const mut = useMutation({
    mutationFn: async () => {
      const trimmed = repo.trim();
      if (trimmed && !/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
        throw new Error("Repositório deve estar no formato org/nome-repo");
      }
      const { error } = await supabase
        .from("systems")
        .update({ repo: trimmed || null, require_pr: requirePr })
        .eq("id", system.id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Configurações salvas");
      setOpen(false);
      onSaved();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Settings2 className="mr-1 h-4 w-4" /> Configurar
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configurações — {system.name}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label id="repo-label">Repositório GitHub</Label>
            <Popover open={repoPickerOpen} onOpenChange={setRepoPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  role="combobox"
                  aria-labelledby="repo-label"
                  aria-expanded={repoPickerOpen}
                  className="h-10 w-full justify-between px-3 font-normal"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GitBranch className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className={repo ? "truncate" : "truncate text-muted-foreground"}>
                      {repo || "Selecione um repositório"}
                    </span>
                  </span>
                  {loadingRepositories ? (
                    <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
                <Command shouldFilter>
                  <CommandInput
                    value={repoSearch}
                    onValueChange={setRepoSearch}
                    placeholder="Buscar por organização ou repositório..."
                  />
                  <CommandList>
                    <CommandEmpty>
                      {loadingRepositories
                        ? "Carregando repositórios..."
                        : repositoriesUnavailable
                          ? "Não foi possível carregar os repositórios."
                          : github?.installations.length
                            ? "Nenhum repositório encontrado."
                            : "Conecte o GitHub para listar repositórios."}
                    </CommandEmpty>
                    {Object.entries(
                      (github?.repositories ?? []).reduce<
                        Record<string, NonNullable<typeof github>["repositories"]>
                      >((groups, repository) => {
                        const account = repository.account_login ?? "Conta GitHub";
                        (groups[account] ??= []).push(repository);
                        return groups;
                      }, {}),
                    ).map(([account, repositories]) => (
                      <CommandGroup key={account} heading={account}>
                        {repositories.map((repository) => (
                          <CommandItem
                            key={`${account}-${repository.id}`}
                            value={repository.full_name}
                            onSelect={(value) => {
                              setRepo(value);
                              setRepoPickerOpen(false);
                            }}
                          >
                            <Github className="text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{repository.full_name}</span>
                            {repository.private && (
                              <span className="text-[11px] text-muted-foreground">privado</span>
                            )}
                            <Check
                              className={
                                repo === repository.full_name ? "opacity-100" : "opacity-0"
                              }
                            />
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    ))}
                    <CommandGroup heading="Repositório atual">
                      {repo && !github?.repositories.some((item) => item.full_name === repo) && (
                        <CommandItem value={repo} onSelect={() => setRepoPickerOpen(false)}>
                          <GitBranch className="text-muted-foreground" />
                          <span className="min-w-0 flex-1 truncate">{repo}</span>
                          <span className="text-[11px] text-muted-foreground">atual</span>
                          <Check />
                        </CommandItem>
                      )}
                    </CommandGroup>
                    {repoSearch && /^[\w.-]+\/[\w.-]+$/.test(repoSearch.trim()) && (
                      <>
                        <CommandSeparator />
                        <CommandGroup heading="Entrada manual">
                          <CommandItem
                            value={`manual-${repoSearch}`}
                            onSelect={() => {
                              setRepo(repoSearch.trim());
                              setRepoPickerOpen(false);
                            }}
                          >
                            <Plus /> Usar {repoSearch.trim()}
                          </CommandItem>
                        </CommandGroup>
                      </>
                    )}
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            <p className="text-xs text-muted-foreground">
              Usado pelo loop de PR: o webhook do GitHub conclui a tarefa quando o PR é mergeado.
            </p>
            {repositoriesUnavailable && (
              <p className="text-xs text-destructive">
                A lista está indisponível agora. Digite org/repositório na busca para continuar
                manualmente.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs">
              {github?.installations.length ? (
                <>
                  {github.installations.map((installation) => (
                    <a
                      key={installation.id}
                      href={`https://github.com/settings/installations/${installation.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Gerenciar {installation.account_login ?? "repositórios"}{" "}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                  {github.app_slug && (
                    <a
                      href={`https://github.com/apps/${github.app_slug}/installations/new?state=${encodeURIComponent(activeOrg!.id)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      Vincular outra organização do GitHub <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </>
              ) : github?.app_slug ? (
                <a
                  href={`https://github.com/apps/${github.app_slug}/installations/new?state=${encodeURIComponent(activeOrg!.id)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                >
                  Conectar uma organização do GitHub <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label htmlFor="require-pr">Exigir PR</Label>
              <p className="text-xs text-muted-foreground">
                Agentes não podem concluir sem abrir um PR (status vira "Em revisão").
              </p>
            </div>
            <Switch id="require-pr" checked={requirePr} onCheckedChange={setRequirePr} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={mut.isPending}>
              Salvar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
