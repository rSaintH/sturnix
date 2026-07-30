import { createFileRoute, Link, useNavigate, useParams } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { RepoPicker } from "@/components/repo-picker";
import { SystemFavicon } from "@/components/system-deployments";
import { TaskComposerPanel } from "@/components/task-composer-panel";
import { DeployFailureTriggerDialog } from "@/components/deploy-failure-trigger-dialog";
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
import { Plus, Bot, Clock, Settings2, GitBranch, Zap } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { toast } from "sonner";
import { useOrg } from "@/hooks/use-org";
import { useT, useLocale } from "@/lib/i18n";

const TAB_VALUES: TaskStatus[] = [
  "awaiting_approval",
  "pending",
  "in_progress",
  "in_review",
  "completed",
  "failed",
];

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
  const { activeOrg, activeRole, setActiveOrg } = useOrg();
  const t = useT("system");
  const { locale } = useLocale();

  // Painel acoplado (docked) de nova task. Persistente: fecha só no X ou ao
  // clicar em uma área vazia fora dele. Fora do Cmd+K.
  const [composerOpen, setComposerOpen] = useState(false);
  const composerRef = useRef<HTMLElement>(null);

  const setTab = (value: TaskStatus) => {
    // replace: mantém um único registro no histórico, então o "Voltar" do
    // detalhe da tarefa retorna direto para a aba que estava ativa.
    navigate({ search: { tab: value }, replace: true });
  };

  // Trocar o sistema invalida o destino do formulário; filtros de status não.
  useEffect(() => {
    setComposerOpen(false);
  }, [slug]);

  // O painel é acoplado, não modal: um clique em espaço vazio o dispensa, mas
  // controles, links e overlays interativos não podem apagar um rascunho.
  useEffect(() => {
    if (!composerOpen) return;

    const closeOnBlankPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || composerRef.current?.contains(target)) return;

      const interactive = target.closest(
        "button, a, input, textarea, select, label, [role='button'], [role='dialog'], [role='menu'], [role='menuitem'], [role='listbox'], [contenteditable='true']",
      );
      if (!interactive) setComposerOpen(false);
    };

    document.addEventListener("pointerdown", closeOnBlankPointer);
    return () => document.removeEventListener("pointerdown", closeOnBlankPointer);
  }, [composerOpen]);

  const { data: system, isLoading: systemLoading } = useQuery({
    queryKey: ["system", activeOrg?.id, slug],
    enabled: !!activeOrg,
    queryFn: async () => {
      // Resolve o slug em TODAS as orgs do usuário (RLS já filtra o que ele vê),
      // priorizando a org ativa. Assim um deep-link para um sistema de outra org
      // não cai em tela vazia — trocamos a org ativa no efeito abaixo.
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug, description, repo, require_pr, require_signed_task, org_id")
        .eq("slug", slug);
      if (error) throw error;
      if (!data?.length) return null;
      return data.find((s) => s.org_id === activeOrg!.id) ?? data[0];
    },
  });

  // Se o sistema pertence a outra org, ativa essa org (mantém topo e página em sincronia).
  useEffect(() => {
    if (system && activeOrg && system.org_id !== activeOrg.id) {
      setActiveOrg(system.org_id);
    }
  }, [system, activeOrg, setActiveOrg]);

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["tasks", activeOrg?.id, "system", system?.id],
    enabled: !!activeOrg && !!system?.id && system?.org_id === activeOrg?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, status, priority, agent_name, created_at, pr_url, trigger_id")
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

  // Lote: tarefas que compartilham o mesmo pr_url (várias tasks, um único PR).
  // Deriva o identificador do lote pelo número do PR na URL. Antes dos early
  // returns abaixo — hooks precisam rodar em toda renderização.
  const batchByPrUrl = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of tasks ?? []) {
      if (t.pr_url) counts.set(t.pr_url, (counts.get(t.pr_url) ?? 0) + 1);
    }
    const map = new Map<string, string>();
    for (const [prUrl, count] of counts) {
      if (count < 2) continue; // lote = 2+ tasks no mesmo PR
      const num = prUrl.match(/\/pull\/(\d+)/)?.[1];
      map.set(prUrl, num ? `Lote · PR #${num}` : "Lote");
    }
    return map;
  }, [tasks]);

  // Ainda carregando ou trocando de org (deep-link para outra org).
  if (systemLoading || (system && activeOrg && system.org_id !== activeOrg.id)) {
    return <Skeleton className="h-64 w-full rounded-lg" />;
  }

  // Slug não existe em nenhuma org do usuário.
  if (!system) {
    return (
      <div className="rounded-lg border border-dashed p-10 text-center">
        <p className="text-sm text-muted-foreground">{t("notFound", { slug })}</p>
        <Link
          to="/dashboard"
          className="mt-2 inline-block text-sm font-medium text-primary hover:underline"
        >
          {t("breadcrumbSystems")}
        </Link>
      </div>
    );
  }

  const filtered = (tasks ?? []).filter((t) => t.status === tab);
  // A lista sombreia `t` com a tarefa do map; o rótulo é resolvido antes.
  const autoLabel = t("triggerBadge");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">
            <Link to="/dashboard" className="hover:underline">
              {t("breadcrumbSystems")}
            </Link>{" "}
            / {system.slug}
          </div>
          <div className="mt-1 flex items-center gap-2.5">
            <SystemFavicon systemId={system.id} name={system.name} className="h-8 w-8" />
            <h1 className="text-2xl font-semibold tracking-tight">{system.name}</h1>
          </div>
          {system.description && (
            <p className="mt-1 text-sm text-muted-foreground">{system.description}</p>
          )}
          {system.repo && (
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
              <GitBranch className="h-3 w-3" />
              {system.repo}
              {system.require_pr && (
                <span className="rounded bg-muted px-1.5 py-0.5">{t("prRequired")}</span>
              )}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {(activeRole === "admin" || activeRole === "owner") && (
            <DeployFailureTriggerDialog
              system={{
                id: system.id,
                name: system.name,
                repo: system.repo,
                require_signed_task: system.require_signed_task,
              }}
              orgId={activeOrg!.id}
            />
          )}
          {(activeRole === "admin" || activeRole === "owner") && (
            <SystemSettingsDialog
              system={system}
              onSaved={() => {
                qc.invalidateQueries({ queryKey: ["system", activeOrg?.id, slug] });
                qc.invalidateQueries({ queryKey: ["dashboard"] });
              }}
            />
          )}
          <Button onClick={() => setComposerOpen(true)}>
            <Plus className="mr-1 h-4 w-4" /> {t("newTask")}
          </Button>
        </div>
      </div>

      <div
        className="flex flex-col gap-6 xl:grid xl:items-start xl:[grid-template-columns:var(--composer-cols)] xl:transition-[grid-template-columns] xl:duration-300 xl:ease-out"
        style={
          {
            "--composer-cols": composerOpen ? "minmax(0,1fr) 400px" : "minmax(0,1fr) 0px",
          } as CSSProperties
        }
      >
        <Tabs value={tab} onValueChange={(v) => setTab(v as TaskStatus)}>
          <TabsList className="h-auto flex-wrap justify-start">
            <TabsTrigger value="awaiting_approval">{t("tabAwaitingApproval")}</TabsTrigger>
            <TabsTrigger value="pending">{t("tabPending")}</TabsTrigger>
            <TabsTrigger value="in_progress">{t("tabInProgress")}</TabsTrigger>
            <TabsTrigger value="in_review">{t("tabInReview")}</TabsTrigger>
            <TabsTrigger value="completed">{t("tabCompleted")}</TabsTrigger>
            <TabsTrigger value="failed">{t("tabFailed")}</TabsTrigger>
          </TabsList>
          <TabsContent value={tab} className="mt-4">
            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full rounded-lg" />
                <Skeleton className="h-16 w-full rounded-lg" />
              </div>
            ) : filtered.length === 0 ? (
              <div className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
                {tab === "awaiting_approval"
                  ? t("emptyAwaitingApproval")
                  : tab === "pending"
                    ? t("emptyPending")
                    : tab === "in_progress"
                      ? t("emptyInProgress")
                      : tab === "in_review"
                        ? t("emptyInReview")
                        : tab === "completed"
                          ? t("emptyCompleted")
                          : t("emptyFailed")}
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
                          {t.trigger_id && (
                            <span className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                              <Zap className="h-3 w-3" />
                              {autoLabel}
                            </span>
                          )}
                          {t.pr_url && batchByPrUrl.has(t.pr_url) && (
                            <span className="flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                              <GitBranch className="h-3 w-3" />
                              {batchByPrUrl.get(t.pr_url)}
                            </span>
                          )}
                          <span className="truncate font-medium">{t.title}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatDistanceToNow(new Date(t.created_at), {
                              addSuffix: true,
                              locale: locale === "pt" ? ptBR : enUS,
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

        {composerOpen && (
          <div ref={composerRef} className="min-w-0">
            <TaskComposerPanel
              system={{
                id: system.id,
                slug: system.slug,
                name: system.name,
                require_signed_task: system.require_signed_task,
              }}
              onClose={() => setComposerOpen(false)}
            />
          </div>
        )}
      </div>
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
    require_signed_task: boolean;
  };
  onSaved: () => void;
}) {
  const { activeOrg } = useOrg();
  const t = useT("system");
  const [open, setOpen] = useState(false);
  const [repo, setRepo] = useState(system.repo ?? "");
  const [requirePr, setRequirePr] = useState(system.require_pr);
  const [requireSignedTask, setRequireSignedTask] = useState(system.require_signed_task);

  useEffect(() => {
    if (open) {
      setRepo(system.repo ?? "");
      setRequirePr(system.require_pr);
      setRequireSignedTask(system.require_signed_task);
    }
  }, [open, system.repo, system.require_pr, system.require_signed_task]);

  const mut = useMutation({
    mutationFn: async () => {
      const trimmed = repo.trim();
      if (trimmed && !/^[\w.-]+\/[\w.-]+$/.test(trimmed)) {
        throw new Error(t("repoFormatError"));
      }
      const { error } = await supabase
        .from("systems")
        .update({
          repo: trimmed || null,
          require_pr: requirePr,
          require_signed_task: requireSignedTask,
        })
        .eq("id", system.id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("settingsSaved"));
      setOpen(false);
      onSaved();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Settings2 className="mr-1 h-4 w-4" /> {t("configure")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("settingsTitle", { name: system.name })}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label>{t("repoLabel")}</Label>
            <RepoPicker value={repo} onChange={setRepo} orgId={activeOrg?.id} />
            <p className="text-xs text-muted-foreground">{t("repoHelp")}</p>
          </div>
          <div className="rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="require-pr">{t("requirePr")}</Label>
                <p className="text-xs text-muted-foreground">{t("requirePrHelp")}</p>
              </div>
              <Switch id="require-pr" checked={requirePr} onCheckedChange={setRequirePr} />
            </div>
            {!requirePr && (
              <p className="mt-2 rounded-md bg-status-failed/10 px-2.5 py-1.5 text-xs text-status-failed">
                {t("requirePrWarn")}
              </p>
            )}
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <div>
              <Label htmlFor="require-signed">{t("requireSigned")}</Label>
              <p className="text-xs text-muted-foreground">{t("requireSignedHelp")}</p>
            </div>
            <Switch
              id="require-signed"
              checked={requireSignedTask}
              onCheckedChange={setRequireSignedTask}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={mut.isPending}>
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
