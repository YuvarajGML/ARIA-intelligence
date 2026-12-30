import type { Evidence } from "@/lib/aria/types";
import type { FeedbackLabel } from "@/lib/aria/feedback-ranker";
import { ExternalLink, ThumbsDown, ThumbsUp } from "lucide-react";

export function EvidenceCard({
  evidence,
  feedback,
  onFeedback,
}: {
  evidence: Evidence;
  feedback?: FeedbackLabel;
  onFeedback?: (label: FeedbackLabel) => void;
}) {
  const score = Math.round(evidence.score * 100);
  const tier = score >= 80 ? "text-success" : score >= 60 ? "text-warn" : "text-muted-foreground";
  return (
    <div className="rounded-md border border-border bg-card/40 p-3 hover:bg-card hover:border-primary/40 transition-colors group">
      <a href={evidence.url} target="_blank" rel="noreferrer" className="block">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground flex items-center gap-2">
              <span>{evidence.source}</span>
              <span className={`font-bold ${tier}`}>rank {score}%</span>
              {evidence.clusterSize && evidence.clusterSize > 1 && (
                <span>
                  {evidence.isClusterRoot
                    ? `Primary · ${evidence.clusterSize - 1} echo${evidence.clusterSize > 2 ? "es" : ""}`
                    : `Echo · ${evidence.attributedOrigin ? `also cited by ${evidence.attributedOrigin}` : "collapsed origin"}`}
                </span>
              )}
            </div>
            <div className="text-sm font-medium mt-0.5 group-hover:text-primary transition-colors line-clamp-2">
              {evidence.title}
            </div>
            <div className="text-xs text-muted-foreground mt-1 line-clamp-2">
              {evidence.snippet}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9px] uppercase tracking-wide text-muted-foreground">
              <span>Relevance {Math.round(evidence.scoreBreakdown.relevance * 100)}%</span>
              <span>Authority {Math.round(evidence.scoreBreakdown.authority * 100)}%</span>
              <span>Recency {Math.round(evidence.scoreBreakdown.recency * 100)}%</span>
              <span>Quality {Math.round(evidence.scoreBreakdown.quality * 100)}%</span>
              <span>Persona fit {Math.round(evidence.scoreBreakdown.personaFit * 100)}%</span>
              {evidence.scoreBreakdown.personalizedFit !== undefined && (
                <span>
                  Learned fit {Math.round(evidence.scoreBreakdown.personalizedFit * 100)}%
                </span>
              )}
            </div>
          </div>
          <ExternalLink className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-1" />
        </div>
      </a>
      {onFeedback && (
        <div className="mt-2 flex items-center gap-2 border-t border-border/70 pt-2">
          <span className="mr-auto text-[10px] text-muted-foreground">
            Useful for this persona?
          </span>
          <button
            type="button"
            aria-label="Mark evidence useful"
            aria-pressed={feedback === "helpful"}
            onClick={() => onFeedback("helpful")}
            className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[10px] transition-colors ${
              feedback === "helpful"
                ? "bg-success/15 text-success"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <ThumbsUp className="h-3 w-3" />
            Useful
          </button>
          <button
            type="button"
            aria-label="Mark evidence not useful"
            aria-pressed={feedback === "not-helpful"}
            onClick={() => onFeedback("not-helpful")}
            className={`inline-flex h-7 items-center gap-1 rounded px-2 text-[10px] transition-colors ${
              feedback === "not-helpful"
                ? "bg-destructive/15 text-destructive"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <ThumbsDown className="h-3 w-3" />
            Not useful
          </button>
        </div>
      )}
    </div>
  );
}
