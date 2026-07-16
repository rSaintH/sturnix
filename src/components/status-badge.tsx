import { cn } from "@/lib/utils";

export type TaskStatus = "pending" | "in_progress" | "in_review" | "completed" | "failed";

const labels: Record<TaskStatus, string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  in_review: "Em revisão",
  completed: "Concluída",
  failed: "Falhou",
};

const styles: Record<TaskStatus, string> = {
  pending: "bg-status-pending text-status-pending-foreground",
  in_progress: "bg-status-in-progress text-status-in-progress-foreground",
  in_review: "bg-status-in-review text-status-in-review-foreground",
  completed: "bg-status-completed text-status-completed-foreground",
  failed: "bg-status-failed text-status-failed-foreground",
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
        styles[status],
        className,
      )}
    >
      {labels[status]}
    </span>
  );
}

export const statusLabel = (s: TaskStatus) => labels[s];
