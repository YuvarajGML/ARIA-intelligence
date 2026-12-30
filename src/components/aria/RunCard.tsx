import { Link } from "@tanstack/react-router";
import type { Run } from "@/lib/aria/types";
import { Activity, AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { PERSONAS } from "@/lib/aria/personas";

function formatRunTime(value: string) {
  const date = new Date(value);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const today = new Date();
  return date.toDateString() === today.toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

function statusLabel(status: Run["status"]) {
  if (status === "pending") return "Queued";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function RunCard({ run }: { run: Run }) {
  const Icon =
    run.status === "completed" ? CheckCircle2 :
    run.status === "failed" ? AlertTriangle :
    run.status === "running" ? Loader2 : Activity;
  const statusColor =
    run.status === "completed" ? "text-success" :
    run.status === "failed" ? "text-destructive" :
    run.status === "running" ? "text-primary" : "text-muted-foreground";

  return (
    <Link to="/runs/$id" params={{ id: run.id }} className="block py-4 text-left hover:text-foreground">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px_100px_140px] sm:items-center">
        <div className="min-w-0">
          <div className={`mb-1 flex items-center gap-2 text-[13px] ${statusColor}`}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{statusLabel(run.status)}</span>
            {run.retries > 0 && <span className="text-muted-foreground">· {run.retries} retry{run.retries === 1 ? "" : "ies"}</span>}
          </div>
          <div className="truncate text-[15px] font-medium text-foreground">{run.topic}</div>
          {run.reportPreview && <div className="mt-1 truncate text-[13px] text-muted-foreground">{run.reportPreview}</div>}
        </div>
        <div className="text-[13px] text-muted-foreground">{PERSONAS[run.persona].label}</div>
        <div className="text-[13px]">
          <span className={run.confidence >= 0.7 ? "text-success" : run.confidence >= 0.5 ? "text-warn" : "text-muted-foreground"}>
            {Math.round(run.confidence * 100)}
          </span>
          <span className="ml-1 text-muted-foreground">confidence</span>
        </div>
        <div className="text-[13px] text-muted-foreground">
          {run.evidenceCount} sources · <span className="font-mono">{formatRunTime(run.createdAt)}</span>
        </div>
      </div>
    </Link>
  );
}

