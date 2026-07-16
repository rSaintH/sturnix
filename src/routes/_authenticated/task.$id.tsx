import { createFileRoute, useParams, useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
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
} from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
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

export const Route = createFileRoute("/_authenticated/task/$id")({
  component: TaskDetail,
});

const BUCKET = "task-attachments";

function TaskDetail() {
  const { id } = useParams({ from: "/_authenticated/task/$id" });
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: task, isLoading } = useQuery({
    queryKey: ["task", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select(
          "id, title, prompt, status, priority, agent_name, result_notes, error_message, pr_url, branch, created_at, started_at, completed_at, systems(slug, name, repo)",
        )
        .eq("id", id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: attachments } = useQuery({
    queryKey: ["task-attachments", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("task_attachments")
        .select("id, file_name, storage_path, mime_type, size_bytes")
        .eq("task_id", id);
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
        })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Tarefa reaberta");
      qc.invalidateQueries({ queryKey: ["task", id] });
    },
  });

  const del = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("tasks").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Tarefa excluída");
      navigate({ to: "/dashboard" });
    },
  });

  if (isLoading || !task) {
    return <Skeleton className="h-96 w-full rounded-xl" />;
  }

  const copyPrompt = () => {
    navigator.clipboard.writeText(task.prompt);
    toast.success("Prompt copiado");
  };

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

  return (
    <div className="space-y-6">
      <div>
        <div className="text-xs text-muted-foreground">
          <Link to="/dashboard" className="hover:underline">
            Sistemas
          </Link>
          {sys && (
            <>
              {" / "}
              <Link to="/system/$slug" params={{ slug: sys.slug }} className="hover:underline">
                {sys.name}
              </Link>
            </>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <StatusBadge status={task.status as TaskStatus} />
          {task.priority > 0 && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
              Prioridade {task.priority}
            </span>
          )}
          <h1 className="text-2xl font-semibold tracking-tight">{task.title}</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-xl border bg-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Prompt</h2>
              <Button variant="ghost" size="sm" onClick={copyPrompt}>
                <Copy className="mr-1 h-3.5 w-3.5" /> Copiar
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {task.prompt}
            </pre>
          </section>

          {attachments && attachments.length > 0 && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-3 text-sm font-semibold">Anexos ({attachments.length})</h2>
              <ul className="space-y-2">
                {attachments.map((a) => (
                  <li
                    key={a.id}
                    className="flex items-center justify-between rounded-md border p-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{a.file_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {a.mime_type ?? "arquivo"}
                        {a.size_bytes ? ` · ${(a.size_bytes / 1024).toFixed(1)} KB` : ""}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => download(a.storage_path, a.file_name)}
                    >
                      <Download className="h-4 w-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {task.pr_url && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                <GitPullRequest className="h-4 w-4 text-status-in-review" />
                Pull Request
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
                    Branch: <code className="rounded bg-muted px-1">{task.branch}</code>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {task.status === "in_review"
                    ? "Aguardando merge — a tarefa será concluída automaticamente quando o PR for mergeado."
                    : task.status === "completed"
                      ? "PR mergeado."
                      : "PR registrado."}
                </p>
              </div>
            </section>
          )}

          {task.result_notes && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 text-sm font-semibold text-status-completed">Relato do agente</h2>
              <p className="whitespace-pre-wrap text-sm">{task.result_notes}</p>
            </section>
          )}

          {task.error_message && (
            <section className="rounded-xl border bg-card p-4">
              <h2 className="mb-2 text-sm font-semibold text-status-failed">Erro</h2>
              <p className="whitespace-pre-wrap text-sm">{task.error_message}</p>
            </section>
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Linha do tempo</h2>
            <ol className="space-y-3 text-sm">
              <TimelineItem
                icon={<Calendar className="h-3.5 w-3.5" />}
                label="Criada"
                at={task.created_at}
              />
              {task.started_at && (
                <TimelineItem
                  icon={<Play className="h-3.5 w-3.5" />}
                  label="Iniciada"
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
                        ? "PR mergeado"
                        : e.event === "pr_closed"
                          ? "PR fechado sem merge"
                          : "PR aberto"
                    }
                    at={e.created_at}
                  />
                ))}
              {task.completed_at && task.status === "completed" && (
                <TimelineItem
                  icon={<CheckCircle2 className="h-3.5 w-3.5 text-status-completed" />}
                  label="Concluída"
                  at={task.completed_at}
                />
              )}
              {task.completed_at && task.status === "failed" && (
                <TimelineItem
                  icon={<AlertCircle className="h-3.5 w-3.5 text-status-failed" />}
                  label="Falhou"
                  at={task.completed_at}
                />
              )}
            </ol>
            {task.agent_name && (
              <div className="mt-4 flex items-center gap-2 border-t pt-3 text-sm">
                <Bot className="h-4 w-4 text-muted-foreground" />
                <span className="text-muted-foreground">Agente:</span>
                <span className="font-medium">{task.agent_name}</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Ações</h2>
            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => reopen.mutate()}
                disabled={reopen.isPending || task.status === "pending"}
              >
                <RotateCcw className="mr-1 h-4 w-4" /> Reabrir (pendente)
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" className="w-full text-destructive">
                    <Trash2 className="mr-1 h-4 w-4" /> Excluir
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Excluir tarefa?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Esta ação não pode ser desfeita. Os anexos também serão removidos.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction onClick={() => del.mutate()}>Excluir</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

function TimelineItem({ icon, label, at }: { icon: React.ReactNode; label: string; at: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className="grid h-6 w-6 place-items-center rounded-full bg-muted">{icon}</span>
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-xs text-muted-foreground">
          {format(new Date(at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
        </p>
      </div>
    </li>
  );
}
