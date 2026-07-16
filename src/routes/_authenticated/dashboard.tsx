import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, ArrowRight, ListChecks } from "lucide-react";
import { slugify } from "@/lib/slug";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/dashboard")({
  component: Dashboard,
});

type SystemRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
};

type Counts = {
  pending: number;
  in_progress: number;
  in_review: number;
  completed: number;
  failed: number;
};

const emptyCounts = (): Counts => ({
  pending: 0,
  in_progress: 0,
  in_review: 0,
  completed: 0,
  failed: 0,
});

async function fetchDashboard() {
  const [{ data: systems, error: se }, { data: tasks, error: te }] = await Promise.all([
    supabase
      .from("systems")
      .select("id, name, slug, description")
      .order("created_at", { ascending: false }),
    supabase.from("tasks").select("system_id, status"),
  ]);
  if (se) throw se;
  if (te) throw te;
  const countsBySystem = new Map<string, Counts>();
  const global: Counts = emptyCounts();
  for (const t of tasks ?? []) {
    const c = countsBySystem.get(t.system_id) || emptyCounts();
    if (t.status in c) {
      c[t.status as keyof Counts]++;
      global[t.status as keyof Counts]++;
    }
    countsBySystem.set(t.system_id, c);
  }
  return {
    systems: (systems ?? []) as SystemRow[],
    countsBySystem,
    global,
  };
}

function Dashboard() {
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard"],
    queryFn: fetchDashboard,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sistemas</h1>
          <p className="text-sm text-muted-foreground">
            Organize suas tarefas por projeto ou sistema.
          </p>
        </div>
        <NewSystemDialog />
      </div>

      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-36 rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          <AllTasksCard counts={data!.global} />
          {data!.systems.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data!.systems.map((s) => (
                <SystemCard
                  key={s.id}
                  system={s}
                  counts={data!.countsBySystem.get(s.id) || emptyCounts()}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatChip({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "pending" | "in-progress" | "in-review" | "completed" | "failed";
}) {
  const toneClass = {
    pending: "bg-status-pending/20 text-status-pending",
    "in-progress": "bg-status-in-progress/20 text-status-in-progress",
    "in-review": "bg-status-in-review/20 text-status-in-review",
    completed: "bg-status-completed/20 text-status-completed",
    failed: "bg-status-failed/20 text-status-failed",
  }[tone];
  return (
    <div className={`rounded-md px-2 py-1 text-xs ${toneClass}`}>
      <span className="font-medium">{value}</span> <span className="opacity-80">{label}</span>
    </div>
  );
}

function AllTasksCard({ counts }: { counts: Counts }) {
  const total =
    counts.pending + counts.in_progress + counts.in_review + counts.completed + counts.failed;
  return (
    <div className="rounded-xl border bg-card p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/15 text-primary">
            <ListChecks className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-semibold">Todas as tarefas</h2>
            <p className="text-xs text-muted-foreground">{total} tarefas no total</p>
          </div>
        </div>
        <Link to="/new-task" className="text-sm text-primary hover:underline">
          Nova tarefa →
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <StatChip label="pendentes" value={counts.pending} tone="pending" />
        <StatChip label="em andamento" value={counts.in_progress} tone="in-progress" />
        <StatChip label="em revisão" value={counts.in_review} tone="in-review" />
        <StatChip label="concluídas" value={counts.completed} tone="completed" />
        <StatChip label="falhas" value={counts.failed} tone="failed" />
      </div>
    </div>
  );
}

function SystemCard({ system, counts }: { system: SystemRow; counts: Counts }) {
  return (
    <Link
      to="/system/$slug"
      params={{ slug: system.slug }}
      className="group rounded-xl border bg-card p-5 transition-colors hover:border-primary/50"
    >
      <div className="flex items-start justify-between">
        <div>
          <h3 className="font-semibold">{system.name}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{system.slug}</p>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
      {system.description && (
        <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{system.description}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-1.5">
        <StatChip label="pend." value={counts.pending} tone="pending" />
        <StatChip label="and." value={counts.in_progress} tone="in-progress" />
        {counts.in_review > 0 && (
          <StatChip label="rev." value={counts.in_review} tone="in-review" />
        )}
        <StatChip label="conc." value={counts.completed} tone="completed" />
        {counts.failed > 0 && <StatChip label="falhas" value={counts.failed} tone="failed" />}
      </div>
    </Link>
  );
}

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed p-10 text-center">
      <p className="text-lg font-medium">Nenhum sistema ainda</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Crie seu primeiro sistema para começar a organizar tarefas.
      </p>
    </div>
  );
}

function NewSystemDialog() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const qc = useQueryClient();

  const mut = useMutation({
    mutationFn: async () => {
      const { data: userData } = await supabase.auth.getUser();
      const user = userData.user;
      if (!user) throw new Error("Não autenticado");
      const baseSlug = slugify(name);
      // find unique slug
      let slug = baseSlug;
      let n = 2;
      while (true) {
        const { data: existing } = await supabase
          .from("systems")
          .select("id")
          .eq("user_id", user.id)
          .eq("slug", slug)
          .maybeSingle();
        if (!existing) break;
        slug = `${baseSlug}-${n++}`;
      }
      const { error } = await supabase.from("systems").insert({
        user_id: user.id,
        name,
        slug,
        description: description || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Sistema criado");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      setOpen(false);
      setName("");
      setDescription("");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-1 h-4 w-4" /> Novo sistema
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo sistema</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
          className="space-y-3"
        >
          <div className="space-y-1.5">
            <Label htmlFor="name">Nome</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Meu ERP"
              required
            />
            {name && (
              <p className="text-xs text-muted-foreground">
                slug: <code>{slugify(name)}</code>
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="desc">Descrição (opcional)</Label>
            <Textarea
              id="desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={mut.isPending || !name.trim()}>
              Criar sistema
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
