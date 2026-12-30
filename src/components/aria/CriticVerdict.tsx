import type { Verdict } from "@/lib/aria/types";
import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";

export function CriticVerdict({ verdict, retries }: { verdict?: Verdict; retries: number }) {
  if (!verdict) {
    return (
      <div className="border-b border-border py-5">
        <div className="mb-2 text-[13px] text-muted-foreground">Critic verdict</div>
        <div className="text-[15px] text-muted-foreground">Waiting for the critic...</div>
      </div>
    );
  }

  const Icon = verdict.passed ? CheckCircle2 : AlertTriangle;
  const color = verdict.passed ? "text-success" : "text-warn";
  const visibleReasons = verdict.reasons.slice(0, 2);

  return (
    <div className="border-b border-border py-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-[13px] text-muted-foreground">Critic verdict</div>
        {retries > 0 && (
          <div className="flex items-center gap-1 text-[13px] text-warn">
            <RotateCcw className="h-3 w-3" /> {retries} retry{retries === 1 ? "" : "ies"}
          </div>
        )}
      </div>
      <div className={`mb-3 flex items-center gap-2 ${color}`}>
        <Icon className="h-5 w-5" aria-hidden="true" />
        <span className="text-[15px] font-medium">{verdict.passed ? "Passed" : "Failed"}</span>
      </div>
      <ul className="space-y-2">
        {visibleReasons.map((reason, index) => (
          <li key={index} className="flex gap-2 text-[13px] text-muted-foreground">
            <span aria-hidden="true">-</span>
            {reason}
          </li>
        ))}
      </ul>
      {verdict.reasons.length > visibleReasons.length && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[13px] text-muted-foreground">
            Other reasons ({verdict.reasons.length - visibleReasons.length})
          </summary>
          <ul className="mt-2 space-y-2 text-[13px] text-muted-foreground">
            {verdict.reasons.slice(visibleReasons.length).map((reason, index) => <li key={index}>{reason}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

