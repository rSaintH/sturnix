import { cn } from "@/lib/utils";

export type TaskStatus = "pending" | "in_progress" | "in_review" | "completed" | "failed";

const labels: Record<TaskStatus, string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  in_review: "Em revisão",
  completed: "Concluída",
  failed: "Falhou",
};

const dots: Record<TaskStatus, string> = {
  pending: "bg-status-pending",
  in_progress: "bg-status-in-progress",
  in_review: "bg-status-in-review",
  completed: "bg-status-completed",
  failed: "bg-status-failed",
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dots[status])} />
      {labels[status]}
    </span>
  );
}

export const statusLabel = (s: TaskStatus) => labels[s];
export const statusDotClass = (s: TaskStatus) => dots[s];
