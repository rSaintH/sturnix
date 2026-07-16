import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge, type TaskStatus } from "@/components/status-badge";
import { Plus, Bot, Clock } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

export const Route = createFileRoute("/_authenticated/system/$slug")({
  component: SystemPage,
});

function SystemPage() {
  const { slug } = useParams({ from: "/_authenticated/system/$slug" });
  const qc = useQueryClient();

  const { data: system } = useQuery({
    queryKey: ["system", slug],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("systems")
        .select("id, name, slug, description")
        .eq("slug", slug)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const { data: tasks, isLoading } = useQuery({
    queryKey: ["tasks", "system", system?.id],
    enabled: !!system?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tasks")
        .select("id, title, status, priority, agent_name, created_at")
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
        { event: "*", schema: "public", table: "tasks", filter: `system_id=eq.${system.id}` },
        () => {
          qc.invalidateQueries({ queryKey: ["tasks", "system", system.id] });
          qc.invalidateQueries({ queryKey: ["dashboard"] });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [system?.id, qc]);

  const [tab, setTab] = useState<TaskStatus>("pending");

  if (!system) {
    return <Skeleton className="h-64 w-full rounded-xl" />;
  }

  const filtered = (tasks ?? []).filter((t) => t.status === tab);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-xs text-muted-foreground">
            <Link to="/dashboard" className="hover:underline">Sistemas</Link> / {system.slug}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{system.name}</h1>
          {system.description && (
            <p className="mt-1 text-sm text-muted-foreground">{system.description}</p>
          )}
        </div>
        <Link
          to="/new-task"
          search={{ system: system.slug }}
        >
          <Button>
            <Plus className="mr-1 h-4 w-4" /> Nova tarefa
          </Button>
        </Link>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as TaskStatus)}>
        <TabsList>
          <TabsTrigger value="pending">Pendentes</TabsTrigger>
          <TabsTrigger value="in_progress">Em andamento</TabsTrigger>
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
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              {tab === "pending"
                ? "Nenhuma tarefa pendente 🎉"
                : tab === "in_progress"
                ? "Nada em andamento agora."
                : tab === "completed"
                ? "Nenhuma tarefa concluída ainda."
                : "Sem falhas por aqui."}
            </div>
          ) : (
            <ul className="divide-y rounded-xl border bg-card">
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
