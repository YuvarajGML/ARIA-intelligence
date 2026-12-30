import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/aria/AppShell";
import { RunComposer } from "@/components/aria/RunComposer";
import { RunCard } from "@/components/aria/RunCard";
import type { Run } from "@/lib/aria/types";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/aria/client-errors";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ARIA — Autonomous Intelligence" },
      { name: "description", content: "Live web research, evidence validation, and reporting." },
      { property: "og:title", content: "ARIA — Autonomous Intelligence" },
      { property: "og:description", content: "Live web research and evidence validation." },
    ],
  }),
  component: Page,
});

const PRESETS = [
  { topic: "OpenAI gpt-5 launch — what it changes for vertical AI startups", persona: "founder" as const },
  { topic: "Diffusion world models 2026 — current SOTA and open problems", persona: "student" as const },
  { topic: "Cursor's enterprise traction and pricing strategy", persona: "investor" as const },
];

function Page() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [selectedPreset, setSelectedPreset] = useState<(typeof PRESETS)[number] | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/aria/runs");
        if (!response.ok) throw new Error(`Could not load runs (${response.status}).`);
        const data = (await response.json()) as { runs: Run[] };
        if (active) {
          setRuns(data.runs);
          setError("");
        }
      } catch (cause) {
        console.error("Could not load ARIA runs.", cause);
        if (active) setError(getApiErrorMessage(cause, "Could not load runs."));
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const active = runs.filter((run) => run.status === "running" || run.status === "pending");
  const recent = runs.filter((run) => run.status === "completed" || run.status === "failed").slice(0, 12);

  return (
    <AppShell>
      <div className="mx-auto max-w-[880px] space-y-10">
        <section>
          <RunComposer
            key={selectedPreset?.topic ?? "default"}
            initialTopic={selectedPreset?.topic ?? ""}
            initialPersona={selectedPreset?.persona ?? "founder"}
          />
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Privacy and ranking</summary>
            <p className="mt-3 max-w-2xl leading-6 text-muted-foreground">
              API keys stay on the local server. Source ratings and pairwise comparisons are saved in this browser and shape the next run for the selected persona.
            </p>
          </details>
        </section>

        <section>
          <h2 className="mb-3 text-xl font-semibold text-foreground">Try a topic</h2>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {PRESETS.map((preset) => (
              <Button
                key={preset.topic}
                type="button"
                variant="link"
                aria-pressed={selectedPreset?.topic === preset.topic}
                onClick={() => setSelectedPreset(preset)}
                className="h-auto whitespace-normal p-0 text-left text-sm font-normal text-muted-foreground hover:text-primary"
              >
                {preset.topic}
              </Button>
            ))}
          </div>
        </section>

        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        {active.length > 0 && (
          <section>
            <h2 className="mb-2 text-xl font-semibold text-foreground">Running ({active.length})</h2>
            <div className="divide-y divide-border border-y border-border">
              {active.map((run) => <RunCard key={run.id} run={run} />)}
            </div>
          </section>
        )}

        <section>
          <h2 className="mb-2 text-xl font-semibold text-foreground">Recent runs</h2>
          {recent.length === 0 ? (
            <div className="border-y border-border py-5 text-sm text-muted-foreground">
              No runs yet. Enter a topic above to start one.
            </div>
          ) : (
            <div>
              <div className="hidden grid-cols-[minmax(0,1fr)_110px_100px_140px] border-y border-border py-2 text-[13px] text-muted-foreground sm:grid">
                <span>Topic</span>
                <span>Persona</span>
                <span>Confidence</span>
                <span>Sources · time</span>
              </div>
              <div className="divide-y divide-border border-b border-border">
                {recent.map((run) => <RunCard key={run.id} run={run} />)}
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

