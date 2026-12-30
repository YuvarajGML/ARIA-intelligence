import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  GraduationCap,
  LineChart,
  Loader2,
  MessageSquare,
  Rocket,
  RotateCcw,
  Send,
} from "lucide-react";
import { useState } from "react";
import { Slider } from "@/components/ui/slider";
import { PERSONAS } from "@/lib/aria/personas";
import { getRecommendationPolicy } from "@/lib/aria/recommendation-policy";
import type { Channel, PersonaId, Run } from "@/lib/aria/types";
import { Shell } from "./Shell";

const LOOK = {
  student: { icon: GraduationCap, tone: "violet" },
  founder: { icon: Rocket, tone: "teal" },
  investor: { icon: LineChart, tone: "amber" },
} as const;
const IDS = ["student", "founder", "investor"] as const;
const PRESETS: { topic: string; persona: PersonaId }[] = [
  { topic: "OpenAI gpt-5 launch — what it changes for vertical AI startups", persona: "founder" },
  { topic: "Diffusion world models 2026 — current SOTA and open problems", persona: "student" },
  { topic: "Cursor's enterprise traction and pricing strategy", persona: "investor" },
];

export function HomeScreen({
  runs,
  rankingError,
  onOpen,
}: {
  runs: Run[];
  rankingError?: boolean;
  onOpen: (run: Run) => void;
}) {
  const [topic, setTopic] = useState(rankingError ? "Heat pumps in cold climates" : "");
  const [persona, setPersona] = useState<(typeof IDS)[number]>("founder");
  const [depth, setDepth] = useState(3);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(Boolean(rankingError));
  const flip = (name: Channel) =>
    setChannels((all) => (all.includes(name) ? all.filter((c) => c !== name) : [...all, name]));
  // Design preview only: shows the busy state without starting anything.
  const start = () => {
    if (!topic.trim()) return;
    setError(false);
    setBusy(true);
    window.setTimeout(() => setBusy(false), 1500);
  };
  const active = runs.filter((r) => r.status === "running" || r.status === "pending");
  const recent = runs.filter((r) => r.status === "completed" || r.status === "failed");

  const tiles = (list: Run[]) => (
    <div className="tiles">
      {list.map((run) => {
        const Icon =
          run.status === "completed"
            ? CheckCircle2
            : run.status === "failed"
              ? AlertTriangle
              : run.status === "running"
                ? Loader2
                : FileText;
        return (
          <button type="button" className="tile" key={run.id} onClick={() => onOpen(run)}>
            <span
              className={`chip ${run.status === "completed" ? "teal" : run.status === "failed" ? "rose" : "blue"}`}
            >
              <Icon size={18} className={run.status === "running" ? "animate-spin" : ""} />
            </span>
            <span>
              <strong>{run.topic}</strong>
              {run.reportPreview && (
                <span className="meta block truncate">{run.reportPreview}</span>
              )}
              <span className="meta">
                {PERSONAS[run.persona].label} · {run.evidenceCount} sources ·{" "}
                {Math.round(run.confidence * 100)} confidence
                <br />
                {run.status}
                {run.retries > 0 && ` · ${run.retries} retry`} · 22:56
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <Shell page="home" onHome={() => setTopic("")}>
      <header className="top">
        <h1>Home</h1>
      </header>
      <div className="grid">
        <div className="stack">
          <section className="card">
            <h2>What should ARIA research?</h2>
            <p className="sub">Live web search, evidence checks and a cited report.</p>
            <input
              className="topic"
              aria-label="Research topic"
              placeholder="Enter a research topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && start()}
            />
            {error && (
              <div className="mb-4">
                <p role="alert" className="text-destructive">
                  Saved ranking feedback could not be loaded. Reset it, or continue with the
                  standard ranker.
                </p>
                <div className="row mt-2">
                  <button type="button" className="link" onClick={() => setError(false)}>
                    <RotateCcw size={12} className="inline" /> Reset saved ranking feedback
                  </button>
                  <button type="button" className="link" onClick={start}>
                    Continue without personal ranking
                  </button>
                </div>
              </div>
            )}
            <div className="label">Persona</div>
            <div className="choices">
              {IDS.map((id) => {
                const { icon: Icon, tone } = LOOK[id];
                return (
                  <button
                    type="button"
                    className="choice"
                    key={id}
                    aria-pressed={persona === id}
                    onClick={() => setPersona(id)}
                  >
                    <span className={`chip ${tone}`}>
                      <Icon size={20} />
                    </span>
                    {PERSONAS[id].label}
                    <small>{PERSONAS[id].tagline}</small>
                  </button>
                );
              })}
            </div>
            <details className="mb-6">
              <summary>What this persona checks</summary>
              <div className="meta mt-3 space-y-2">
                <p>{PERSONAS[persona].researchQuestion}</p>
                <p>Evidence: {PERSONAS[persona].preferredEvidence.slice(0, 3).join(" · ")}</p>
                <p>Report: {PERSONAS[persona].sections.join(" · ")}</p>
              </div>
            </details>
            <div className="label">Depth {depth}</div>
            <Slider
              value={[depth]}
              onValueChange={([next]) => setDepth(next)}
              min={1}
              max={5}
              step={1}
              aria-label="Research depth"
            />
            <div className="row between meta mt-2">
              <span>Quick</span>
              <span>Deep</span>
            </div>
            <p className="meta mt-1">
              {depth} search {depth === 1 ? "angle" : "angles"} · up to{" "}
              {getRecommendationPolicy(persona, depth).targetEvidence} persona-ranked evidence items
            </p>
            <div className="row between mt-6">
              <div className="row">
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={channels.includes("discord")}
                  onClick={() => flip("discord")}
                >
                  <MessageSquare size={16} /> Discord
                </button>
                <button
                  type="button"
                  className="toggle"
                  aria-pressed={channels.includes("telegram")}
                  onClick={() => flip("telegram")}
                >
                  <Send size={16} /> Telegram
                </button>
              </div>
              <button
                type="button"
                className="btn"
                disabled={busy || !topic.trim()}
                onClick={start}
              >
                {busy && <Loader2 size={16} className="animate-spin" />}
                {busy ? "Starting…" : "Start research"}
              </button>
            </div>
          </section>

          {active.length > 0 && (
            <section className="card">
              <h2>Running ({active.length})</h2>
              {tiles(active)}
            </section>
          )}
          <section className="card">
            <h2>Recent runs</h2>
            {recent.length === 0 ? (
              <p className="sub">No runs yet. Enter a topic above to start one.</p>
            ) : (
              tiles(recent)
            )}
          </section>
        </div>

        <aside className="stack">
          <section className="card">
            <h2>Try a topic</h2>
            <div className="stack mt-4" style={{ gap: 10 }}>
              {PRESETS.map((preset) => (
                <button
                  type="button"
                  className="btn ghost text-left"
                  key={preset.topic}
                  aria-pressed={topic === preset.topic}
                  onClick={() => {
                    setTopic(preset.topic);
                    setPersona(preset.persona as (typeof IDS)[number]);
                  }}
                >
                  {preset.topic}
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
