import { useCallback } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export type TaskStatus =
  "awaiting_approval" | "pending" | "in_progress" | "in_review" | "completed" | "failed";

const labelKeys = {
  awaiting_approval: "statusAwaitingApproval",
  pending: "statusPending",
  in_progress: "statusInProgress",
  in_review: "statusInReview",
  completed: "statusCompleted",
  failed: "statusFailed",
} as const;

const dots: Record<TaskStatus, string> = {
  awaiting_approval: "bg-status-awaiting-approval",
  pending: "bg-status-pending",
  in_progress: "bg-status-in-progress",
  in_review: "bg-status-in-review",
  completed: "bg-status-completed",
  failed: "bg-status-failed",
};

export function StatusBadge({ status, className }: { status: TaskStatus; className?: string }) {
  const t = useT("statusBadge");
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        className,
      )}
    >
      <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dots[status])} />
      {t(labelKeys[status])}
    </span>
  );
}

export function useStatusLabel() {
  const t = useT("statusBadge");
  return useCallback((s: TaskStatus) => t(labelKeys[s]), [t]);
}

export const statusDotClass = (s: TaskStatus) => dots[s];
