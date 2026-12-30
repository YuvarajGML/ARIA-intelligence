import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { PERSONAS } from "@/lib/aria/personas";
import { Button } from "@/components/ui/button";
import type { Channel, PersonaId, Run, RunRequest } from "@/lib/aria/types";
import { getApiErrorMessage } from "@/lib/aria/client-errors";
import { getRecommendationPolicy } from "@/lib/aria/recommendation-policy";
import {
  clearEvidenceFeedback,
  normalizePairwiseWeights,
  readEvidenceFeedback,
  trainFeedbackModel,
} from "@/lib/aria/feedback-ranker";
import { readActivePairwiseState } from "@/lib/aria/activeMargin";
import {
  GraduationCap,
  LineChart,
  Loader2,
  MessageSquare,
  Rocket,
  RotateCcw,
  Send,
} from "lucide-react";

const DELIVERY_OPTIONS: { channel: Channel; label: string; icon: typeof Send }[] = [
  { channel: "discord", label: "Discord", icon: MessageSquare },
  { channel: "telegram", label: "Telegram", icon: Send },
];

const PERSONA_OPTIONS = [
  { id: "student", icon: GraduationCap, tone: "violet" },
  { id: "founder", icon: Rocket, tone: "teal" },
  { id: "investor", icon: LineChart, tone: "amber" },
] as const;

const RANKING_ISSUE =
  "Saved ranking feedback could not be loaded. Reset it, or continue with the standard ranker.";

export function RunComposer({
  initialTopic = "",
  initialPersona = "founder",
  initialRankingIssue = false,
  onStart,
}: {
  initialTopic?: string;
  initialPersona?: PersonaId;
  initialRankingIssue?: boolean;
  /** Replaces starting a real run; used by the design preview. */
  onStart?: (request: RunRequest) => Promise<void>;
}) {
  const nav = useNavigate();
  const [topic, setTopic] = useState(initialTopic);
  const [persona, setPersona] = useState<PersonaId>(initialPersona);
  const [depth, setDepth] = useState(3);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialRankingIssue ? RANKING_ISSUE : "");
  const [feedbackStorageIssue, setFeedbackStorageIssue] = useState(initialRankingIssue);
  const evidenceTarget = getRecommendationPolicy(persona, depth).targetEvidence;

  async function startRun(useBaseline = false) {
    if (busy || !topic.trim()) return;
    setBusy(true);
    setError("");
    setFeedbackStorageIssue(false);
    try {
      let feedbackModel;
      let activePairwiseWeights;
      if (!useBaseline) {
        try {
          feedbackModel = trainFeedbackModel(readEvidenceFeedback(), persona);
          activePairwiseWeights = normalizePairwiseWeights(
            readActivePairwiseState(persona).weights,
          );
        } catch (cause) {
          console.error("Could not load personalized ARIA ranking feedback.", cause);
          setFeedbackStorageIssue(true);
          setError(RANKING_ISSUE);
          return;
        }
      }

      const request = { topic, persona, depth, channels, feedbackModel, activePairwiseWeights };
      if (onStart) {
        await onStart(request);
        return;
      }
      const response = await fetch("/api/aria/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new Error(await response.text());
      const data = (await response.json()) as { run: Run };
      nav({ to: "/runs/$id", params: { id: data.run.id } });
    } catch (cause) {
      setError(getApiErrorMessage(cause, "Could not start the run."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <h2>What should ARIA research?</h2>
      <p className="sub">Live web search, evidence checks and a cited report.</p>
      <input
        className="topic"
        aria-label="Research topic"
        placeholder="Enter a research topic"
        value={topic}
        onChange={(event) => setTopic(event.target.value)}
        onKeyDown={(event) => event.key === "Enter" && void startRun()}
      />

      {error && (
        <p role="alert" className="mb-4 text-destructive">
          {error}
        </p>
      )}
      {feedbackStorageIssue && (
        <div className="row mb-4">
          <button
            type="button"
            className="link"
            onClick={() => {
              try {
                clearEvidenceFeedback();
                setFeedbackStorageIssue(false);
                setError("");
              } catch (cause) {
                setError(getApiErrorMessage(cause, "Could not clear saved ranking feedback."));
              }
            }}
          >
            <RotateCcw size={12} className="inline" /> Reset saved ranking feedback
          </button>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => void startRun(true)}
          >
            Continue without personal ranking
          </button>
        </div>
      )}

      <div className="label">Persona</div>
      <div className="choices">
        {PERSONA_OPTIONS.map(({ id, icon: Icon, tone }) => (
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
        ))}
      </div>
      <details className="mb-6">
        <summary>What this persona checks</summary>
        <div className="meta mt-3 space-y-2">
          <p>{PERSONAS[persona].researchQuestion}</p>
          <p>Evidence: {PERSONAS[persona].preferredEvidence.slice(0, 3).join(" · ")}</p>
          <p>Report: {PERSONAS[persona].sections.join(" · ")}</p>
        </div>
      </details>

      <div className="depth">
        <span className="label" id="depth-label">
          Depth
        </span>
        <div className="seg" role="radiogroup" aria-labelledby="depth-label">
          {[1, 2, 3, 4, 5].map((level) => (
            <label key={level}>
              <input
                type="radio"
                name="depth"
                className="sr-only"
                value={level}
                checked={depth === level}
                onChange={() => setDepth(level)}
              />
              {level}
            </label>
          ))}
        </div>
        <span className="meta">
          {depth} search {depth === 1 ? "angle" : "angles"} · up to {evidenceTarget} sources
        </span>
      </div>

      <div className="row between mt-6">
        <div className="row">
          {DELIVERY_OPTIONS.map(({ channel, label, icon: Icon }) => (
            <label key={channel} className="toggle">
              <input
                type="checkbox"
                className="sr-only"
                aria-label={`Send to ${label}`}
                checked={channels.includes(channel)}
                onChange={() =>
                  setChannels((current) =>
                    current.includes(channel)
                      ? current.filter((item) => item !== channel)
                      : [...current, channel],
                  )
                }
              />
              <Icon size={16} /> {label}
            </label>
          ))}
        </div>
        <Button
          onClick={() => void startRun()}
          disabled={busy || !topic.trim()}
          className="btn h-auto rounded-xl bg-[var(--btn)] px-5 py-3 text-[15px] text-[var(--btn-ink)] hover:bg-[var(--btn)]/85"
        >
          {busy && <Loader2 className="animate-spin" />}
          {busy ? "Starting…" : "Start research"}
        </Button>
      </div>
    </section>
  );
}
