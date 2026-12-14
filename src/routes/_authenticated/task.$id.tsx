import {
  createFileRoute,
  useParams,
  useNavigate,
  useRouter,
  useCanGoBack,
  Link,
} from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase-browser";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge, type TaskStatus } from "@/components/status-badge";
import {
  Copy,
  RotateCcw,
  Trash2,
  Download,
  Bot,
  Calendar,
  Play,
  CheckCircle2,
  AlertCircle,
  GitPullRequest,
  GitMerge,
  ExternalLink,
  FileDiff,
  ArrowLeft,
  Rocket,
  ScrollText,
  Loader2,
  ChevronRight,
  ShieldCheck,
  ShieldOff,
  ShieldAlert,
  PenLine,
  UserRound,
  KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import { format, formatDistanceToNow, type Locale } from "date-fns";
import { ptBR, enUS } from "date-fns/locale";
import { useT, useLocale } from "@/lib/i18n";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { useOrg } from "@/hooks/use-org";
import { useAuth } from "@/hooks/use-auth";
import { useDeviceSigning } from "@/hooks/use-device-signing";
import { signTask } from "@/lib/signing";
import { useSystemDeployments } from "@/hooks/use-system-deployments";
import { DeploymentState, SystemFavicon } from "@/components/system-deployments";
import type { Database } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/task/$id")({
  component: TaskDetail,
});

const BUCKET = "task-attachments";

type TaskEventName =
  | "claimed"
  | "progress"
  | "pr_submitted"
  | "completed"
  | "failed"
  | "released"
  | "pr_opened"
  | "pr_merged"
  | "pr_closed";

type TaskEvent = {
  id: string;
  event: TaskEventName | string;
  detail: {
    message?: string;
    phase?: string;
    agent_name?: string;
    tokens_used?: number | null;
    files_touched?: string[] | null;
    step?: number;
    of?: number;
    error_message?: string;
    pr_url?: string;
  } | null;
  created_at: string;
};

type TaskCreatorProfile =
  Database["public"]["Functions"]["task_creator_profile"]["Returns"][number];
type TaskTranslator = ReturnType<typeof useT<"task">>;

function TaskDetail() {
  const { id } = useParams({ from: "/_authenticated/task/$id" });
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const qc = useQueryClient();
  const { activeOrg, activeRole } = useOrg();
  const { user } = useAuth();
  const { isTrusted } = useDeviceSigning();
  const t = useT("task");

  const { data: task, isLoading } = useQuery({
    queryKey: ["task", activeOrg?.id, id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id, title, prompt, status, priority, agent_name, result_notes, error_message, pr_url, branch, base_commit_sha, commit_sha, git_diff_stat, tokens_used, duration_seconds, files_touched, model, reasoning_effort, created_at, started_at, completed_at, system_id, org_id, user_id, prompt_sig, signer_key_id, sig_nonce, created_by_api_key_id, systems(slug, name, repo)",
        )
        .eq("id", id)
        .eq("org_id", activeOrg!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const {
    data: creatorProfile,
    isLoading: isCreatorProfileLoading,
    isError: isCreatorProfileError,
  } = useQuery({
    queryKey: ["task-creator-profile", activeOrg?.id, task?.id],
    enabled: !!activeOrg && !!task,
    queryFn: async () => {
      const { data, error } = await supabase
        .rpc("task_creator_profile", { p_task: task!.id })
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Mantém a verificação de confiança independente do card de proveniência:
  // uma falha ao carregar o perfil nunca pode transformar um alerta em verde.
  const { data: sigStatus } = useQuery({
    queryKey: ["sig-status", task?.org_id, task?.signer_key_id],
    enabled: !!task?.prompt_sig && !!task?.signer_key_id && !!task?.org_id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("signing_key_status", {
        p_org: task!.org_id,
        p_key_id: task!.signer_key_id!,
      });
      if (error) throw error;
      return data as string;
    },
  });

  const { data: attachments } = useQuery({
    queryKey: ["task-attachments", activeOrg?.id, id],
    enabled: !!activeOrg,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_attachments")
        .select("id, file_name, storage_path, mime_type, size_bytes, kind")
        .eq("task_id", id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
      return data;
    },
  });

  const { data: events } = useQuery({
    queryKey: ["task-events", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_events")
        .select("id, event, detail, created_at")
        .eq("task_id", id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  // Deployments do sistema (Vercel via GitHub) para cruzar pelo commit da task.
  const sysRepo = (task?.systems as { repo?: string | null } | null)?.repo ?? null;
  const deploymentsQuery = useSystemDeployments({
    orgId: activeOrg?.id,
    systemId: task?.system_id ?? undefined,
    repo: sysRepo,
  });
  // Agente pode mandar SHA curto (7) e o deployment guarda o SHA completo (40);
  // casa por prefixo do menor dos dois.
  const taskDeployment = task?.commit_sha
    ? deploymentsQuery.data?.find((d) => {
        if (!d.commit_sha) return false;
        const n = Math.min(d.commit_sha.length, task.commit_sha!.length);
        return n >= 7 && d.commit_sha.slice(0, n) === task.commit_sha!.slice(0, n);
      })
    : undefined;

  // Realtime: stream de task_events (execução ao vivo) + refresh da task.
  useEffect(() => {
    if (!activeOrg) return;
    const ch = supabase
      .channel(`task:${id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "task_events",
          filter: `task_id=eq.${id}`,
        },
        (payload) => {
          const ev = payload.new as TaskEvent;
          qc.setQueryData<TaskEvent[]>(["task-events", id], (old = []) =>
            old.some((e) => e.id === ev.id) ? old : [...old, ev],
          );
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tasks", filter: `id=eq.${id}` },
        () => qc.invalidateQueries({ queryKey: ["task", activeOrg.id, id] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [id, activeOrg, qc]);

  const reopen = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("tasks")
        .update({
          status: "pending",
          agent_name: null,
          started_at: null,
          completed_at: null,
          error_message: null,
          pr_url: null,
          branch: null,
          commit_sha: null,
          git_diff_stat: null,
          tokens_used: null,
          duration_seconds: null,
          files_touched: null,
          model: null,
          reasoning_effort: null,
        })
        .eq("id", id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("taskReopened"));
      qc.invalidateQueries({ queryKey: ["task", activeOrg?.id, id] });
    },
    onError: (error) => toast.error((error as Error).message),
  });

  const approve = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("approve_task", { p_task: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("taskApproved"));
      void qc.invalidateQueries({ queryKey: ["task", activeOrg?.id, id] });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => toast.error((error as Error).message),
  });

  // One click for agent-created tasks: sign the prompt with THIS device's key
  // (the private key never leaves the browser, so the server cannot sign for the
  // agent) and then approve it into the queue. Guarded by a review dialog, like
  // re-signing, because signing means vouching for the prompt as shown.
  const signAndApprove = useMutation({
    mutationFn: async () => {
      if (!isTrusted) throw new Error(t("resignNeedsTrusted"));
      const sig = await signTask({
        org_id: task!.org_id,
        system_id: task!.system_id,
        title: task!.title,
        prompt: task!.prompt,
      });
      const { error: signError } = await supabase
        .from("tasks")
        .update({
          prompt_sig: sig.prompt_sig,
          signer_key_id: sig.signer_key_id,
          sig_nonce: sig.sig_nonce,
        })
        .eq("id", id)
        .eq("org_id", activeOrg!.id);
      if (signError) throw signError;
      const { error } = await supabase.rpc("approve_task", { p_task: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("signedAndApproved"));
      void qc.invalidateQueries({ queryKey: ["task", activeOrg?.id, id] });
      void qc.invalidateQueries({ queryKey: ["sig-status"] });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => {
      toast.error((error as Error).message);
      void qc.invalidateQueries({ queryKey: ["task", activeOrg?.id, id] });
    },
  });

  const del = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("tasks")
        .delete()
        .eq("id", id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("taskDeleted"));
      navigate({ to: "/dashboard" });
    },
  });

  // Reassina o prompt da task pendente com a chave DESTE dispositivo. Só faz
  // sentido quando a chave está confiável (badge verde) — uma assinatura com
  // chave não confiável seria recusada de novo no claim. Reassinar = avalizar
  // o prompt como está; por isso exige revisão humana (dialog de confirmação).
  const resign = useMutation({
    mutationFn: async () => {
      if (!isTrusted) throw new Error(t("resignNeedsTrusted"));
      const sig = await signTask({
        org_id: task!.org_id,
        system_id: task!.system_id,
        title: task!.title,
        prompt: task!.prompt,
      });
      const { error } = await supabase
        .from("tasks")
        .update({
          prompt_sig: sig.prompt_sig,
          signer_key_id: sig.signer_key_id,
          sig_nonce: sig.sig_nonce,
        })
        .eq("id", id)
        .eq("org_id", activeOrg!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("resigned"));
      qc.invalidateQueries({ queryKey: ["task", activeOrg?.id, id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  if (isLoading || !task) {
    return <Skeleton className="h-96 w-full rounded-lg" />;
  }

  const copyPrompt = () => {
    navigator.clipboard.writeText(task.prompt);
    toast.success(t("promptCopied"));
  };

  // Reassinar aparece em qualquer task pendente para quem pode editá-la (dono ou
  // admin/owner). Não dá pra condicionar à "badge não confiável": a badge só
  // reflete a confiança da CHAVE, não a validade da assinatura — uma task com
  // conteúdo alterado após assinar fica verde mas falha no claim. O botão fica
  // habilitado apenas com chave confiável (badge verde) neste dispositivo.
  const canManageTask =
    user?.id === task.user_id || activeRole === "admin" || activeRole === "owner";
  const canResign =
    (task.status === "pending" || task.status === "awaiting_approval") && canManageTask;
  const canApprove =
    task.status === "awaiting_approval" && (activeRole === "admin" || activeRole === "owner");

  const download = async (path: string, fileName: string) => {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60);
    if (error) {
      toast.error(error.message);
      return;
    }
    const a = document.createElement("a");
    a.href = data.signedUrl;
    a.download = fileName;
    a.click();
  };

  const sys = task.systems as { slug: string; name: string } | null;
  const isRunning = task.status === "in_progress";
  const liveEvents = ((events ?? []) as TaskEvent[]).filter((e) =>
    ["claimed", "progress", "completed", "failed", "pr_submitted", "released"].includes(e.event),
  );
  const showLive = isRunning || liveEvents.length > 0;
  const inputAttachments = (attachments ?? []).filter((a) => a.kind !== "output");
  const outputAttachments = (attachments ?? []).filter((a) => a.kind === "output");
  const hasExecution =
    task.duration_seconds != null ||
    task.tokens_used != null ||
    task.git_diff_stat ||
    task.commit_sha ||
    task.base_commit_sha ||
    task.model ||
    (task.files_touched?.length ?? 0) > 0;

  const goBack = () => {
    if (canGoBack) {
      router.history.back();
      return;
    }

    if (sys) {
      navigate({
        to: "/system/$slug",
        params: { slug: sys.slug },
        search: { tab: task.status as TaskStatus },
      });
      return;
    }

    navigate({ to: "/dashboard" });
  };

  return (
    <div className="space-y-6">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mb-2 px-2 text-muted-foreground"
          onClick={goBack}
        >
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t("back")}
        </Button>
        <div className="text-xs text-muted-foreground">
          <Link to="/dashboard" className="hover:underline">
            {t("systems")}
          </Link>
          {sys && (
            <>
              {" / "}
              <Link
                to="/system/$slug"
                params={{ slug: sys.slug }}
                search={{ tab: task.status as TaskStatus }}
                className="inline-flex items-center gap-1 align-middle hover:underline"
              >
                <SystemFavicon systemId={task.system_id} name={sys.name} className="h-4 w-4" />
                {sys.name}
              </Link>
            </>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status as TaskStatus} />
          {task.created_by_api_key_id && (
            <span className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
              <Bot className="h-3 w-3" /> {t("createdByAgent")}
            </span>
          )}
          {task.priority > 0 && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
              {t("priority", { n: task.priority })}
            </span>
          )}
          <h1 className="text-2xl font-semibold tracking-tight">{task.title}</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {showLive && <LiveExecution events={liveEvents} isRunning={isRunning} />}

          <section className="rounded-lg border bg-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">{t("prompt")}</h2>
                {!task.prompt_sig ? (
                  <span className="flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                    <ShieldOff className="h-3 w-3" /> {t("unsigned")}
                  </span>
                ) : sigStatus && sigStatus !== "trusted" ? (
                  // Assinada, mas por chave revogada/comprometida/desconhecida.
                  <span className="flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
                    <ShieldAlert className="h-3 w-3" /> {t("signedUntrusted")}
                  </span>
                ) : (
                  // Confiável (ou verificação ainda em andamento).
                  <span className="flex items-center gap-1 rounded bg-status-completed/10 px-1.5 py-0.5 text-xs font-medium text-status-completed">
                    <ShieldCheck className="h-3 w-3" /> {t("signed")}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                {canResign &&
                  (isTrusted ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="ghost" size="sm" disabled={resign.isPending}>
                          <PenLine className="mr-1 h-3.5 w-3.5" /> {t("resign")}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>{t("resignConfirmTitle")}</AlertDialogTitle>
                          <AlertDialogDescription>{t("resignConfirmDesc")}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                          <AlertDialogAction onClick={() => resign.mutate()}>
                            {t("resignAction")}
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled
                      title={t("resignNeedsTrusted")}
                      className="text-muted-foreground"
                    >
                      <PenLine className="mr-1 h-3.5 w-3.5" /> {t("resign")}
                    </Button>
                  ))}
                <Button variant="ghost" size="sm" onClick={copyPrompt}>
                  <Copy className="mr-1 h-3.5 w-3.5" /> {t("copy")}
                </Button>
              </div>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {task.prompt}
            </pre>
          </section>

          {inputAttachments.length > 0 && (
            <AttachmentSection
              title={t("taskAttachments", { count: inputAttachments.length })}
              attachments={inputAttachments}
              onDownload={download}
            />
          )}

          {outputAttachments.length > 0 && (
            <AttachmentSection
              title={t("agentOutput", { count: outputAttachments.length })}
              attachments={outputAttachments}
              onDownload={download}
            />
          )}

          {task.pr_url && (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <GitPullRequest className="h-4 w-4 text-status-in-review" />
                {t("pullRequest")}
              </h2>
              <div className="space-y-1 text-sm">
                <a
                  href={task.pr_url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-primary hover:underline"
                >
                  {task.pr_url} <ExternalLink className="h-3 w-3" />
                </a>
                {task.branch && (
                  <p className="text-xs text-muted-foreground">
                    {t("branch")}: <code className="rounded bg-muted px-1">{task.branch}</code>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {task.status === "in_review"
                    ? t("prWaitingMerge")
                    : task.status === "completed"
                      ? t("prMerged")
                      : t("prRegistered")}
                </p>
              </div>
            </section>
          )}

          {taskDeployment && (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <Rocket className="h-4 w-4 text-muted-foreground" />
                {t("deployment")}
              </h2>
              <p className="mb-3 text-xs text-muted-foreground">{t("deploymentDesc")}</p>
              <div className="flex items-center gap-3 rounded-md border px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium">
                      {taskDeployment.environment?.toLowerCase() === "production"
                        ? "Production"
                        : taskDeployment.environment || "Preview"}
                    </span>
                    <DeploymentState state={taskDeployment.state} />
                  </div>
                  {taskDeployment.commit_sha && (
                    <code className="text-xs tabular-nums text-muted-foreground">
                      {taskDeployment.commit_sha.slice(0, 10)}
                    </code>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {taskDeployment.log_url && (
                    <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                      <a
                        href={taskDeployment.log_url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t("openLogs")}
                        title={t("openLogs")}
                      >
                        <ScrollText className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                  {taskDeployment.environment_url && (
                    <Button asChild variant="ghost" size="icon" className="h-8 w-8">
                      <a
                        href={taskDeployment.environment_url}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={t("openDeployment")}
                        title={t("openDeployment")}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </section>
          )}

          {hasExecution && (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-3 text-sm font-semibold">{t("execution")}</h2>
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {task.duration_seconds != null && (
                  <ExecFact label={t("duration")} value={formatDuration(task.duration_seconds)} />
                )}
                {task.tokens_used != null && (
                  <ExecFact label={t("tokens")} value={task.tokens_used.toLocaleString("pt-BR")} />
                )}
                {task.model && <ExecFact label={t("model")} value={task.model} mono />}
                {task.reasoning_effort && (
                  <ExecFact label={t("reasoningEffort")} value={task.reasoning_effort} mono />
                )}
                {task.branch && <ExecFact label={t("branch")} value={task.branch} mono />}
                {task.commit_sha && (
                  <ExecFact label={t("commit")} value={task.commit_sha.slice(0, 10)} mono />
                )}
                {task.base_commit_sha && (
                  <ExecFact
                    label={t("baseCommit")}
                    value={task.base_commit_sha.slice(0, 10)}
                    mono
                  />
                )}
              </dl>
              {task.git_diff_stat && (
                <div className="mt-3">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">{t("diffStat")}</p>
                  <pre className="overflow-x-auto rounded-lg bg-muted p-2 font-mono text-xs whitespace-pre-wrap">
                    {task.git_diff_stat}
                  </pre>
                </div>
              )}
              {(task.files_touched?.length ?? 0) > 0 && (
                <div className="mt-3">
                  <p className="mb-1 text-xs font-medium text-muted-foreground">
                    {t("filesTouched", { count: task.files_touched!.length })}
                  </p>
                  <ul className="max-h-48 overflow-y-auto rounded-lg bg-muted p-2 font-mono text-xs">
                    {task.files_touched!.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {task.result_notes && (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-2 text-sm font-semibold text-status-completed">
                {t("agentReport")}
              </h2>
              <p className="whitespace-pre-wrap text-sm">{task.result_notes}</p>
            </section>
          )}

          {task.error_message && (
            <section className="rounded-lg border bg-card p-4">
              <h2 className="mb-2 text-sm font-semibold text-status-failed">{t("error")}</h2>
              <p className="whitespace-pre-wrap text-sm">{task.error_message}</p>
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-lg border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">{t("timeline")}</h2>
            <ol className="space-y-3 text-sm">
              <TimelineItem
                icon={<Calendar className="h-3.5 w-3.5" />}
                label={t("created")}
                at={task.created_at}
              />
              {task.started_at && (
                <TimelineItem
                  icon={<Play className="h-3.5 w-3.5" />}
                  label={t("started")}
                  at={task.started_at}
                />
              )}
              {(events ?? [])
                .filter((e) =>
                  ["pr_submitted", "pr_opened", "pr_merged", "pr_closed"].includes(e.event),
                )
                // pr_submitted (agente) e pr_opened (webhook) são o mesmo momento
                .filter(
                  (e, _, all) =>
                    e.event !== "pr_opened" || !all.some((o) => o.event === "pr_submitted"),
                )
                .map((e) => (
                  <TimelineItem
                    key={e.id}
                    icon={
                      e.event === "pr_merged" ? (
                        <GitMerge className="h-3.5 w-3.5 text-status-completed" />
                      ) : (
                        <GitPullRequest className="h-3.5 w-3.5 text-status-in-review" />
                      )
                    }
                    label={
                      e.event === "pr_merged"
                        ? t("prMergedLabel")
                        : e.event === "pr_closed"
                          ? t("prClosedLabel")
                          : t("prOpenedLabel")
                    }
                    at={e.created_at}
                  />
                ))}
              {task.completed_at && task.status === "completed" && (
                <TimelineItem
                  icon={<CheckCircle2 className="h-3.5 w-3.5 text-status-completed" />}
                  label={t("completed")}
                  at={task.completed_at}
                />
              )}
              {task.completed_at && task.status === "failed" && (
                <TimelineItem
                  icon={<AlertCircle className="h-3.5 w-3.5 text-status-failed" />}
                  label={t("failed")}
                  at={task.completed_at}
                />
              )}
            </ol>
            {task.agent_name && (
              <div className="mt-4 flex items-center gap-2 border-t pt-3 text-sm">
                <Bot className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">{t("agent")}</span>
                <span className="font-medium">{task.agent_name}</span>
              </div>
            )}
          </div>

          <div className="rounded-lg border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">{t("actions")}</h2>
            <div className="space-y-2">
              {canApprove && isTrusted && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      className="w-full"
                      disabled={signAndApprove.isPending || approve.isPending}
                    >
                      <PenLine className="mr-1 h-4 w-4" /> {t("signAndApprove")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("signAndApproveConfirmTitle")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("signAndApproveConfirmDesc")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => signAndApprove.mutate()}>
                        {t("signAndApproveAction")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              {canApprove && (
                <Button
                  className="w-full"
                  variant={isTrusted ? "outline" : "default"}
                  onClick={() => approve.mutate()}
                  disabled={approve.isPending || signAndApprove.isPending}
                  title={isTrusted ? undefined : t("resignNeedsTrusted")}
                >
                  <CheckCircle2 className="mr-1 h-4 w-4" />{" "}
                  {isTrusted ? t("approveWithoutSigning") : t("approve")}
                </Button>
              )}
              <Button
                variant="outline"
                className="w-full"
                onClick={() => reopen.mutate()}
                disabled={
                  reopen.isPending ||
                  task.status === "pending" ||
                  task.status === "awaiting_approval"
                }
              >
                <RotateCcw className="mr-1 h-4 w-4" /> {t("reopen")}
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" className="w-full text-destructive">
                    <Trash2 className="mr-1 h-4 w-4" /> {t("delete")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("deleteConfirmTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>{t("deleteConfirmDesc")}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                    <AlertDialogAction onClick={() => del.mutate()}>
                      {t("delete")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </aside>
      </div>

      <TaskCreatorCard
        profile={creatorProfile ?? null}
        promptSignature={task.prompt_sig}
        signatureNonce={task.sig_nonce}
        isLoading={isCreatorProfileLoading}
        isError={isCreatorProfileError}
      />
    </div>
  );
}

function TaskCreatorCard({
  profile,
  promptSignature,
  signatureNonce,
  isLoading,
  isError,
}: {
  profile: TaskCreatorProfile | null;
  promptSignature: string | null;
  signatureNonce: string | null;
  isLoading: boolean;
  isError: boolean;
}) {
  const t = useT("task");
  const { locale } = useLocale();

  const formatDate = (value: string) =>
    format(new Date(value), "dd/MM/yyyy HH:mm", { locale: locale === "pt" ? ptBR : enUS });

  const status = profile?.signer_key_status ?? (promptSignature ? "unknown" : "unsigned");
  const statusTone =
    status === "trusted"
      ? "bg-status-completed/10 text-status-completed"
      : status === "unsigned"
        ? "bg-muted text-muted-foreground"
        : "bg-destructive/10 text-destructive";
  const signerIsCreator =
    !!profile?.signer_user_id && profile.signer_user_id === profile.creator_user_id;

  return (
    <section className="overflow-hidden rounded-lg border bg-card">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <UserRound className="h-4 w-4 text-muted-foreground" />
            {t("creatorAndSignature")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("creatorAndSignatureDesc")}</p>
        </div>
        {!isLoading && !isError && (
          <span
            className={`rounded px-2 py-1 text-xs font-medium ${statusTone}`}
            data-testid="task-signature-status"
          >
            {signatureStatusLabel(status, t)}
          </span>
        )}
      </header>

      {isLoading ? (
        <div className="grid gap-6 p-4 md:grid-cols-2">
          <div className="space-y-3">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
          <div className="space-y-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ) : isError || !profile ? (
        <p className="p-4 text-sm text-muted-foreground">{t("creatorProfileUnavailable")}</p>
      ) : (
        <div className={signerIsCreator ? "" : "grid md:grid-cols-2"}>
          <div className={signerIsCreator ? "p-4" : "p-4 md:border-r"}>
            <div className="mb-4">
              <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                {signerIsCreator ? t("taskCreatorAndSigner") : t("taskCreator")}
              </p>
              <p className="mt-1 break-all text-sm font-semibold">
                {profile.creator_email ?? t("emailUnavailable")}
              </p>
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <ProfileFact label={t("userId")} value={profile.creator_user_id} mono />
              <ProfileFact label={t("orgRole")} value={userRoleLabel(profile.creator_role, t)} />
              <ProfileFact
                label={t("memberSince")}
                value={
                  profile.creator_member_since
                    ? formatDate(profile.creator_member_since)
                    : t("notAnOrgMember")
                }
              />
              <ProfileFact
                label={t("accountCreated")}
                value={formatDate(profile.creator_account_created_at)}
              />
            </dl>

            {signerIsCreator && (
              <div className="mt-5 border-t pt-4">
                <TaskSignatureDetails
                  profile={profile}
                  promptSignature={promptSignature}
                  signatureNonce={signatureNonce}
                  formatDate={formatDate}
                  showSignerIdentity={false}
                />
              </div>
            )}
          </div>

          {!signerIsCreator && (
            <div className="border-t p-4 md:border-t-0">
              <TaskSignatureDetails
                profile={profile}
                promptSignature={promptSignature}
                signatureNonce={signatureNonce}
                formatDate={formatDate}
                showSignerIdentity
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function TaskSignatureDetails({
  profile,
  promptSignature,
  signatureNonce,
  formatDate,
  showSignerIdentity,
}: {
  profile: TaskCreatorProfile;
  promptSignature: string | null;
  signatureNonce: string | null;
  formatDate: (value: string) => string;
  showSignerIdentity: boolean;
}) {
  const t = useT("task");

  return (
    <>
      <div className="mb-4 flex items-start gap-2">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {t("taskSignature")}
          </p>
          {showSignerIdentity && (
            <p className="mt-1 break-all text-sm font-semibold">
              {profile.signer_email ?? t("noSigner")}
            </p>
          )}
        </div>
      </div>

      {profile.signer_key_id ? (
        <>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <ProfileFact label={t("keyId")} value={profile.signer_key_id} mono />
            <ProfileFact label={t("keyLabel")} value={profile.signer_key_label ?? t("noLabel")} />
            {showSignerIdentity && profile.signer_user_id && (
              <ProfileFact label={t("signerUserId")} value={profile.signer_user_id} mono />
            )}
            {showSignerIdentity && (
              <ProfileFact
                label={t("signerOrgRole")}
                value={userRoleLabel(profile.signer_role, t)}
              />
            )}
            {profile.signer_key_created_at && (
              <ProfileFact
                label={t("keyCreated")}
                value={formatDate(profile.signer_key_created_at)}
              />
            )}
            {profile.signer_key_revoked_at && (
              <ProfileFact
                label={t("keyRevoked")}
                value={formatDate(profile.signer_key_revoked_at)}
              />
            )}
            {profile.signer_key_compromised_at && (
              <ProfileFact
                label={t("keyCompromised")}
                value={formatDate(profile.signer_key_compromised_at)}
              />
            )}
            {profile.signer_key_distrust_pr_opened_at && (
              <ProfileFact
                label={t("distrustPrOpened")}
                value={formatDate(profile.signer_key_distrust_pr_opened_at)}
              />
            )}
          </dl>

          {(profile.signer_public_key || promptSignature || signatureNonce) && (
            <details className="mt-4 rounded-md bg-muted">
              <summary className="cursor-pointer px-3 py-2 text-xs font-medium">
                {t("cryptographicDetails")}
              </summary>
              <dl className="space-y-3 border-t px-3 py-3">
                {profile.signer_public_key && (
                  <ProfileFact label={t("publicKey")} value={profile.signer_public_key} mono />
                )}
                {promptSignature && (
                  <ProfileFact label={t("promptSignature")} value={promptSignature} mono />
                )}
                {signatureNonce && (
                  <ProfileFact label={t("signatureNonce")} value={signatureNonce} mono />
                )}
              </dl>
            </details>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {promptSignature ? t("signingKeyUnknown") : t("taskNotSigned")}
        </p>
      )}
    </>
  );
}

function ProfileFact({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 break-all ${mono ? "font-mono text-xs" : "font-medium"}`}>{value}</dd>
    </div>
  );
}

function userRoleLabel(role: string | null, t: TaskTranslator) {
  switch (role) {
    case "owner":
      return t("roleOwner");
    case "admin":
      return t("roleAdmin");
    case "member":
      return t("roleMember");
    case "requester":
      return t("roleRequester");
    default:
      return t("notAnOrgMember");
  }
}

function signatureStatusLabel(status: string, t: TaskTranslator) {
  switch (status) {
    case "trusted":
      return t("signatureTrusted");
    case "revoked":
      return t("signatureRevoked");
    case "compromised":
      return t("signatureCompromised");
    case "unsigned":
      return t("unsigned");
    default:
      return t("signatureUnknown");
  }
}

type AttachmentRow = {
  id: string;
  file_name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  kind: string;
};

const isDiffFile = (name: string) => /\.(patch|diff)$/i.test(name);

function AttachmentSection({
  title,
  attachments,
  onDownload,
}: {
  title: string;
  attachments: AttachmentRow[];
  onDownload: (path: string, fileName: string) => void;
}) {
  return (
    <section className="rounded-lg border bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      <ul className="space-y-2">
        {attachments.map((a) => (
          <AttachmentItem key={a.id} attachment={a} onDownload={onDownload} />
        ))}
      </ul>
    </section>
  );
}

function AttachmentItem({
  attachment: a,
  onDownload,
}: {
  attachment: AttachmentRow;
  onDownload: (path: string, fileName: string) => void;
}) {
  const [diff, setDiff] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const t = useT("task");

  const toggleDiff = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (diff == null) {
      setLoading(true);
      const { data, error } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(a.storage_path, 60);
      if (error) {
        toast.error(error.message);
        setLoading(false);
        return;
      }
      try {
        const res = await fetch(data.signedUrl);
        setDiff(await res.text());
      } catch {
        toast.error(t("diffLoadFailed"));
        setLoading(false);
        return;
      }
      setLoading(false);
    }
    setOpen(true);
  };

  return (
    <li className="rounded-md border p-2">
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{a.file_name}</p>
          <p className="text-xs text-muted-foreground">
            {a.mime_type ?? t("file")}
            {a.size_bytes ? ` · ${(a.size_bytes / 1024).toFixed(1)} KB` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {isDiffFile(a.file_name) && (
            <Button variant="ghost" size="sm" onClick={toggleDiff} disabled={loading}>
              <FileDiff className="mr-1 h-4 w-4" />
              {open ? t("hide") : loading ? t("loading") : t("viewDiff")}
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => onDownload(a.storage_path, a.file_name)}>
            <Download className="h-4 w-4" />
          </Button>
        </div>
      </div>
      {open && diff != null && <DiffViewer content={diff} />}
    </li>
  );
}

function DiffViewer({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <pre className="mt-2 max-h-96 overflow-auto rounded-lg bg-muted p-2 font-mono text-xs leading-relaxed">
      {lines.map((line, i) => {
        const cls =
          line.startsWith("+++") || line.startsWith("---")
            ? "font-semibold text-muted-foreground"
            : line.startsWith("+")
              ? "bg-status-completed/15 text-status-completed"
              : line.startsWith("-")
                ? "bg-status-failed/15 text-status-failed"
                : line.startsWith("@@")
                  ? "text-status-in-progress"
                  : line.startsWith("diff ")
                    ? "font-semibold"
                    : "";
        return (
          <div key={i} className={`whitespace-pre-wrap ${cls}`}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

function LiveExecution({ events, isRunning }: { events: TaskEvent[]; isRunning: boolean }) {
  const t = useT("task");
  const { locale } = useLocale();
  const dfLocale = locale === "pt" ? ptBR : enUS;
  const scrollRef = useRef<HTMLOListElement>(null);
  const atBottomRef = useRef(true);

  // Auto-scroll pro fim ao chegar evento, só se o usuário já estava no fim.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [events.length]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  // Tokens parciais: último evento de progresso que reportou tokens.
  const partialTokens = [...events]
    .reverse()
    .find((e) => e.event === "progress" && e.detail?.tokens_used != null)?.detail?.tokens_used;

  return (
    <section className="rounded-lg border bg-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          {t("liveExecution")}
          {isRunning && (
            <span className="flex items-center gap-1 text-xs font-medium text-status-in-progress">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-status-in-progress opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-status-in-progress" />
              </span>
              {t("live")}
            </span>
          )}
        </h2>
        {partialTokens != null && (
          <span className="text-xs text-muted-foreground">
            {partialTokens.toLocaleString(locale === "pt" ? "pt-BR" : "en-US")} {t("tokensSoFar")}
          </span>
        )}
      </div>

      {isRunning && events.length === 0 && (
        <p className="py-2 text-sm text-muted-foreground">{t("waitingAgent")}</p>
      )}

      <ol
        ref={scrollRef}
        onScroll={onScroll}
        className="max-h-72 space-y-2.5 overflow-y-auto text-sm"
      >
        {events.map((e) => (
          <LiveEventItem key={e.id} event={e} dfLocale={dfLocale} t={t} />
        ))}
      </ol>
    </section>
  );
}

function LiveEventItem({
  event: e,
  dfLocale,
  t,
}: {
  event: TaskEvent;
  dfLocale: Locale;
  t: (k: string, v?: Record<string, string | number>) => string;
}) {
  let icon: React.ReactNode;
  let text: string;
  switch (e.event) {
    case "claimed":
      icon = <Bot className="h-3.5 w-3.5 text-status-in-progress" />;
      text = e.detail?.agent_name
        ? `${t("eventClaimed")} — ${e.detail.agent_name}`
        : t("eventClaimed");
      break;
    case "completed":
      icon = <CheckCircle2 className="h-3.5 w-3.5 text-status-completed" />;
      text = t("eventCompleted");
      break;
    case "failed":
      icon = <AlertCircle className="h-3.5 w-3.5 text-status-failed" />;
      text = e.detail?.error_message
        ? `${t("eventFailed")} — ${e.detail.error_message}`
        : t("eventFailed");
      break;
    case "pr_submitted":
      icon = <GitPullRequest className="h-3.5 w-3.5 text-status-in-review" />;
      text = t("eventPrSubmitted");
      break;
    case "released":
      icon = <RotateCcw className="h-3.5 w-3.5 text-muted-foreground" />;
      text = e.detail?.agent_name
        ? `${t("eventReleased")} — ${e.detail.agent_name}`
        : t("eventReleased");
      break;
    default: // progress
      icon = <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />;
      text = e.detail?.message ?? "";
  }

  const phase = e.event === "progress" ? e.detail?.phase : undefined;
  const step =
    e.event === "progress" && e.detail?.step != null && e.detail?.of != null
      ? `${e.detail.step}/${e.detail.of}`
      : undefined;

  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center">
        {e.event === "progress" && !text ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        ) : (
          icon
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words">
          {phase && <span className="mr-1.5 font-medium">[{phase}]</span>}
          {text}
          {step && <span className="ml-1.5 text-xs text-muted-foreground">({step})</span>}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatDistanceToNow(new Date(e.created_at), { addSuffix: true, locale: dfLocale })}
        </p>
      </div>
    </li>
  );
}

function ExecFact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2 sm:block">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={mono ? "font-mono text-xs" : "font-medium"}>{value}</dd>
    </div>
  );
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return s ? `${m}min ${s}s` : `${m}min`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}min`;
}

function TimelineItem({ icon, label, at }: { icon: React.ReactNode; label: string; at: string }) {
  const { locale } = useLocale();
  return (
    <li className="flex items-center gap-2">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-muted">{icon}</span>
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">
          {format(new Date(at), "dd/MM/yyyy HH:mm", { locale: locale === "pt" ? ptBR : enUS })}
        </p>
      </div>
    </li>
  );
}
