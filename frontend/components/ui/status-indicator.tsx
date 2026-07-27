import { cn } from "@/lib/utils";
import type { WorkflowNodeStatus } from "@/types";

export type StatusIndicatorProps = {
  status: WorkflowNodeStatus;
  className?: string;
};

const statusStyles = {
  pending: "bg-muted-foreground/40",
  running: "bg-sky-400 animate-pulse",
  completed: "bg-emerald-400",
  failed: "bg-red-400",
  rejected: "bg-amber-400",
  skipped: "bg-zinc-400",
};

export function StatusIndicator({ status, className }: StatusIndicatorProps) {
  return (
    <span
      className={cn("inline-block h-2 w-2 shrink-0 rounded-full", statusStyles[status], className)}
      aria-label={`Status: ${status}`}
    />
  );
}
