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
      { title: "ARIA — Autonomous Intelligence Control Room" },
      {
        name: "description",
        content: "Live multi-agent research, evidence validation, and AI-powered reporting.",
      },
      { property: "og:title", content: "ARIA — Autonomous Intelligence" },
      { property: "og:description", content: "Live multi-agent research and evidence validation." },
    ],
  }),
  component: Page,
});

const PRESETS = [
  {
    topic: "OpenAI gpt-5 launch — what it changes for vertical AI startups",
    persona: "founder" as const,
  },
  {
    topic: "Diffusion world models 2026 — current SOTA and open problems",
    persona: "student" as const,
  },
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

  const active = runs.filter((r) => r.status === "running" || r.status === "pending");
  const recent = runs.filter((r) => r.status === "completed" || r.status === "failed").slice(0, 12);

  return (
    <AppShell>
      <div className="space-y-8">
        <section>
          <div className="flex items-end justify-between mb-4">
            <div>
              <h1 className="text-2xl font-bold tracking-tight">Mission control</h1>
              <p className="text-sm text-muted-foreground mt-1">
                Research live sources, validate confidence, and generate a cited report with Gemini.
              </p>
            </div>
          </div>
          <RunComposer
            key={selectedPreset?.topic ?? "default"}
            initialTopic={selectedPreset?.topic ?? ""}
            initialPersona={selectedPreset?.persona ?? "founder"}
          />
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-mono text-sm uppercase tracking-wider text-muted-foreground">
              Suggested topics
            </h2>
          </div>
          <p className="text-xs text-muted-foreground mb-3">
            Choose a suggestion to fill the form, then adjust its persona and depth before dispatch.
          </p>
          <div className="grid md:grid-cols-3 gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.topic}
                type="button"
                variant={selectedPreset?.topic === p.topic ? "default" : "outline"}
                aria-pressed={selectedPreset?.topic === p.topic}
                onClick={() => setSelectedPreset(p)}
                className="h-auto py-3 px-4 text-left flex flex-col items-start gap-1 border-border hover:border-primary/40 bg-card/40"
              >
                <span className="font-mono text-[10px] uppercase tracking-wider text-primary">
                  {p.persona}
                </span>
                <span className="text-xs text-foreground whitespace-normal">{p.topic}</span>
                <span className="text-[10px] text-muted-foreground">Load into form</span>
              </Button>
            ))}
          </div>
        </section>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {active.length > 0 && (
          <section>
            <h2 className="font-mono text-sm uppercase tracking-wider text-primary mb-3">
              ● Active · {active.length}
            </h2>
            <div className="grid md:grid-cols-2 gap-3">
              {active.map((r) => (
                <RunCard key={r.id} run={r} />
              ))}
            </div>
          </section>
        )}

        <section>
          <h2 className="font-mono text-sm uppercase tracking-wider text-muted-foreground mb-3">
            Recent runs
          </h2>
          {recent.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No runs yet. Dispatch a research topic above or choose a suggestion.
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {recent.map((r) => (
                <RunCard key={r.id} run={r} />
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
