import { Bar, BarChart, ErrorBar, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Evidence } from "@/lib/aria/types";
import type { MaxShapleyBootstrapResult } from "@/lib/aria/maxShapley";

export function MaxShapleySourceChart({
  result,
  evidence,
}: {
  result: MaxShapleyBootstrapResult;
  evidence: Evidence[];
}) {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const unstable = new Set(result.unstablePairs.flatMap((pair) => [pair.sourceA, pair.sourceB]));
  const data = result.base.scores.map((score) => {
    const item = evidenceById.get(score.sourceId);
    const interval = result.intervals[score.sourceId];
    let domain = score.sourceId;
    if (item) {
      try {
        domain = new URL(item.url).hostname.replace(/^www\./, "");
      } catch {
        domain = item.source;
      }
    }
    const lowerBound = interval?.p05SharePct ?? score.sharePct;
    const upperBound = interval?.p95SharePct ?? score.sharePct;
    return {
      domain,
      sharePct: score.sharePct,
      range: [
        Math.max(0, score.sharePct - lowerBound),
        Math.max(0, upperBound - score.sharePct),
      ],
      uniqueKeypoints: score.uniqueKeypoints,
      rankTie: unstable.has(score.sourceId),
    };
  });

  return (
    <div className="rounded-xl border border-border bg-card/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            MaxShapley source credit
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Exact causal credit with bootstrap judge-noise intervals
          </p>
        </div>
        <span className="text-[10px] text-muted-foreground">{result.draws} draws</span>
      </div>
      {data.length ? (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} layout="vertical" margin={{ left: 18, right: 18 }}>
              <XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} />
              <YAxis type="category" dataKey="domain" width={110} tick={{ fontSize: 10 }} />
              <Tooltip
                formatter={(value: number | string, name: string) => [
                  name === "sharePct" ? `${Number(value).toFixed(1)}%` : value,
                  name === "sharePct" ? "Credit" : name,
                ]}
                contentStyle={{ color: "#161A1D" }}
                labelStyle={{ color: "#161A1D" }}
                itemStyle={{ color: "#161A1D" }}
              />
              <Bar dataKey="sharePct" fill="hsl(var(--primary))" radius={[0, 4, 4, 0]}>
                <ErrorBar dataKey="range" width={5} stroke="hsl(var(--foreground))" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No source attribution available.</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {data.map((item) => (
          <span
            key={item.domain}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-[10px]"
          >
            {item.domain}: {item.uniqueKeypoints} unique
            {item.rankTie && <b className="ml-1 text-warn">Rank tie</b>}
          </span>
        ))}
      </div>
    </div>
  );
}
