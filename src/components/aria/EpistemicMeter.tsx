import { useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { CalibratedEvidentialResult } from "@/lib/aria/evidentialFusion";

export function EpistemicMeter({ result }: { result: CalibratedEvidentialResult }) {
  const [mode, setMode] = useState<"raw" | "calibrated">("calibrated");
  const verdict = result[mode];
  const data = [
    {
      name: mode === "raw" ? "Raw" : "Calibrated",
      Belief: verdict.beliefConfirmed + verdict.beliefRefuted,
      Conflict: verdict.conflict,
      Ignorance: verdict.ignorance,
    },
  ];

  return (
    <div className="rounded-xl border border-border bg-card/60 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Evidential epistemic meter
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Belief / active conflict / missing evidence
          </p>
        </div>
        <div className="flex gap-1">
          {(["raw", "calibrated"] as const).map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={mode === option ? "default" : "outline"}
              onClick={() => setMode(option)}
            >
              {option === "raw" ? "Raw" : "Calibrated"}
            </Button>
          ))}
        </div>
      </div>
      {verdict.shouldAbstain && (
        <Alert className="mb-3 border-warn/30 bg-warn/5">
          <AlertTitle>
            {verdict.label === "high_conflict" ? "High source conflict" : "Insufficient evidence"}
          </AlertTitle>
          <AlertDescription>
            ARIA should abstain or limit the strength of this conclusion.
          </AlertDescription>
        </Alert>
      )}
      <div className="h-28">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ left: 12, right: 12 }}>
            <XAxis type="number" domain={[0, 1]} hide />
            <YAxis type="category" dataKey="name" width={70} tick={{ fontSize: 10 }} />
            <Tooltip
              formatter={(value: number | string) => `${(Number(value) * 100).toFixed(1)}%`}
            />
            <Bar dataKey="Belief" stackId="a" fill="#10b981" />
            <Bar dataKey="Conflict" stackId="a" fill="#f59e0b" />
            <Bar dataKey="Ignorance" stackId="a" fill="#64748b" />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[10px]">
        <span>Belief {(verdict.beliefConfirmed * 100).toFixed(1)}%</span>
        <span>Conflict {(verdict.conflict * 100).toFixed(1)}%</span>
        <span>Ignorance {(verdict.ignorance * 100).toFixed(1)}%</span>
      </div>
    </div>
  );
}
