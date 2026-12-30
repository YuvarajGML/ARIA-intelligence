import { CRITIC_CONFIDENCE_THRESHOLD } from "@/lib/aria/critic";

export function ConfidenceMeter({
  score,
  threshold = CRITIC_CONFIDENCE_THRESHOLD,
}: {
  score: number;
  threshold?: number;
}) {
  const pct = Math.max(0, Math.min(1, score));
  const color = pct >= threshold ? "text-success" : pct >= 0.5 ? "text-warn" : "text-destructive";
  return (
    <div className="border-b border-border pb-5">
      <div className="mb-3 text-[13px] text-muted-foreground">Confidence</div>
      <div className="flex items-baseline gap-2">
        <div className={`text-4xl font-semibold ${color}`}>{Math.round(pct * 100)}</div>
        <div className="text-[13px] text-muted-foreground">/ 100</div>
      </div>
      <div className="relative mt-4 h-2 bg-muted" aria-label={`Confidence ${Math.round(pct * 100)} out of 100`} role="meter" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${pct >= threshold ? "bg-success" : "bg-warn"}`} style={{ width: `${pct * 100}%` }} />
        <span className="absolute -top-1 h-4 w-px bg-foreground" style={{ left: `${threshold * 100}%` }} title={`Critic threshold ${Math.round(threshold * 100)}`} />
      </div>
      <p className="mt-3 text-[13px] leading-6 text-muted-foreground">
        Critic threshold: {Math.round(threshold * 100)}%. The score blends evidence quality, source diversity, search coverage and evidence volume.
      </p>
    </div>
  );
}
