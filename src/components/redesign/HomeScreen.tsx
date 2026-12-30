import { AlertTriangle, CheckCircle2, FileText, Loader2 } from "lucide-react";
import { useState } from "react";
import { RunComposer } from "@/components/aria/RunComposer";
import { PERSONAS } from "@/lib/aria/personas";
import type { PersonaId, Run, RunRequest } from "@/lib/aria/types";
import { AppLink, Shell, type Section } from "./Shell";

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

const STATUS = {
  pending: { label: "Queued", icon: FileText, tone: "blue" },
  running: { label: "Running", icon: Loader2, tone: "blue" },
  completed: { label: "Completed", icon: CheckCircle2, tone: "teal" },
  failed: { label: "Failed", icon: AlertTriangle, tone: "rose" },
};

function formatRunTime(value: string) {
  const date = new Date(value);
  const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

export function RunTiles({ runs, onOpen }: { runs: Run[]; onOpen: (run: Run) => void }) {
  return (
    <div className="tiles">
      {runs.map((run) => {
        const { label, icon: Icon, tone } = STATUS[run.status];
        return (
          <AppLink
            key={run.id}
            href={`/runs/${run.id}`}
            onNavigate={() => onOpen(run)}
            className="tile"
          >
            <span className={`chip ${tone}`}>
              <Icon size={18} className={run.status === "running" ? "animate-spin" : ""} />
            </span>
            <span className="min-w-0">
              <strong>{run.topic}</strong>
              {run.reportPreview && (
                <span className="meta block truncate">{run.reportPreview}</span>
              )}
              <span className="meta">
                {PERSONAS[run.persona].label} · {run.evidenceCount} sources ·{" "}
                {Math.round(run.confidence * 100)} confidence
                <br />
                {label}
                {run.retries > 0 && ` · ${run.retries} ${run.retries === 1 ? "retry" : "retries"}`}
                {" · "}
                {formatRunTime(run.createdAt)}
              </span>
            </span>
          </AppLink>
        );
      })}
    </div>
  );
}

export function HomeScreen({
  runs,
  error,
  onOpen,
  onHome,
  onStart,
  rankingIssue,
  initialPersona,
  onNavigate,
}: {
  /** Undefined until the first load finishes. */
  runs?: Run[];
  error?: string;
  onOpen: (run: Run) => void;
  onHome: () => void;
  /** Replaces the real start action; used by the design preview. */
  onStart?: (request: RunRequest) => Promise<void>;
  rankingIssue?: boolean;
  initialPersona?: PersonaId;
  onNavigate?: (href: Section) => void;
}) {
  const [preset, setPreset] = useState<(typeof PRESETS)[number] | null>(null);
  const active = (runs ?? []).filter((r) => r.status === "running" || r.status === "pending");
  const recent = (runs ?? [])
    .filter((r) => r.status === "completed" || r.status === "failed")
    .slice(0, 12);

  return (
    <Shell page="home" onHome={onHome} onNavigate={onNavigate}>
      <header className="top">
        <h1>Home</h1>
      </header>
      <div className="grid">
        <div className="stack">
          <RunComposer
            key={preset?.topic ?? "default"}
            initialTopic={preset?.topic}
            initialPersona={preset?.persona ?? initialPersona}
            initialRankingIssue={rankingIssue}
            onStart={onStart}
          />

          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {active.length > 0 && (
            <section className="card">
              <h2>Running ({active.length})</h2>
              <RunTiles runs={active} onOpen={onOpen} />
            </section>
          )}
          <section className="card">
            <h2>Recent runs</h2>
            {recent.length > 0 ? (
              <RunTiles runs={recent} onOpen={onOpen} />
            ) : (
              <p className="sub">
                {runs
                  ? "No finished runs yet. Enter a topic above to start one."
                  : error
                    ? "Runs are unavailable right now."
                    : "Loading runs…"}
              </p>
            )}
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <h2>Try a topic</h2>
            <div className="stack mt-4" style={{ gap: 10 }}>
              {PRESETS.map((item) => (
                <button
                  type="button"
                  className="btn ghost text-left"
                  key={item.topic}
                  aria-pressed={preset?.topic === item.topic}
                  onClick={() => setPreset(item)}
                >
                  {item.topic}
                </button>
              ))}
            </div>
          </section>
          <section className="card">
            <details>
              <summary>Privacy and ranking</summary>
              <p className="sub">
                API keys stay on the local server. Source ratings and pairwise comparisons are saved
                in this browser and shape the next run for the selected persona.
              </p>
            </details>
          </section>
        </aside>
      </div>
    </Shell>
  );
}
