import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { PERSONAS, PERSONA_LIST } from "@/lib/aria/personas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import type { Channel, PersonaId, Run } from "@/lib/aria/types";
import { getApiErrorMessage } from "@/lib/aria/client-errors";
import { getRecommendationPolicy } from "@/lib/aria/recommendation-policy";
import {
  clearEvidenceFeedback,
  normalizePairwiseWeights,
  readEvidenceFeedback,
  trainFeedbackModel,
} from "@/lib/aria/feedback-ranker";
import { readActivePairwiseState } from "@/lib/aria/activeMargin";
import { Loader2, RotateCcw } from "lucide-react";

const DELIVERY_OPTIONS: { channel: Channel; label: string }[] = [
  { channel: "discord", label: "Discord" },
  { channel: "telegram", label: "Telegram" },
];

export function RunComposer({
  initialTopic = "",
  initialPersona = "founder",
}: {
  initialTopic?: string;
  initialPersona?: PersonaId;
}) {
  const nav = useNavigate();
  const [topic, setTopic] = useState(initialTopic);
  const [persona, setPersona] = useState<PersonaId>(initialPersona);
  const [depth, setDepth] = useState(3);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedbackStorageIssue, setFeedbackStorageIssue] = useState(false);
  const evidenceTarget = getRecommendationPolicy(persona, depth).targetEvidence;

  async function startRun(useBaseline = false) {
    if (!topic.trim()) return;
    setBusy(true);
    setError("");
    setFeedbackStorageIssue(false);
    try {
      let feedbackModel;
      let activePairwiseWeights;
      if (!useBaseline) {
        try {
          feedbackModel = trainFeedbackModel(readEvidenceFeedback(), persona);
          activePairwiseWeights = normalizePairwiseWeights(readActivePairwiseState(persona).weights);
        } catch (cause) {
          console.error("Could not load personalized ARIA ranking feedback.", cause);
          setFeedbackStorageIssue(true);
          setError("Saved ranking feedback could not be loaded. Reset it, or continue with the standard ranker.");
          return;
        }
      }

      const response = await fetch("/api/aria/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, persona, depth, channels, feedbackModel, activePairwiseWeights }),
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
    <div className="border-y border-border py-6">
      <h1 className="text-[30px] font-semibold leading-tight tracking-tight text-foreground">
        What should ARIA research?
      </h1>

      <Input
        value={topic}
        onChange={(event) => setTopic(event.target.value)}
        placeholder="Enter a research topic"
        className="mt-5 h-11 border-input bg-input text-[15px] text-foreground placeholder:text-muted-foreground"
        onKeyDown={(event) => event.key === "Enter" && void startRun()}
      />

      {error && <p role="alert" className="mt-2 text-[13px] text-destructive">{error}</p>}
      {feedbackStorageIssue && (
        <div className="mt-2 flex flex-wrap gap-3 text-[13px]">
          <button
            type="button"
            onClick={() => {
              try {
                clearEvidenceFeedback();
                setFeedbackStorageIssue(false);
                setError("");
              } catch (cause) {
                setError(getApiErrorMessage(cause, "Could not clear saved ranking feedback."));
              }
            }}
            className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" /> Reset saved ranking feedback
          </button>
          <button type="button" disabled={busy} onClick={() => void startRun(true)} className="text-primary underline underline-offset-2 disabled:opacity-50">
            Continue without personal ranking
          </button>
        </div>
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-[1.2fr_0.8fr]">
        <div>
          <div className="mb-2 text-[13px] font-medium text-foreground">Persona</div>
          <div className="flex border border-border">
            {PERSONA_LIST.filter((item) => item.id !== "custom").map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPersona(item.id)}
                aria-pressed={persona === item.id}
                className={`flex-1 border-r border-border px-3 py-2 text-left text-[15px] last:border-r-0 ${
                  persona === item.id ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">{PERSONAS[persona].tagline}</p>
          <details className="mt-3">
            <summary className="cursor-pointer text-[13px] text-muted-foreground">What this persona checks</summary>
            <div className="mt-3 space-y-3 text-[13px] leading-6 text-muted-foreground">
              <p>{PERSONAS[persona].researchQuestion}</p>
              <p><span className="text-foreground">Evidence:</span> {PERSONAS[persona].preferredEvidence.slice(0, 3).join(" · ")}</p>
              <p><span className="text-foreground">Report:</span> {PERSONAS[persona].sections.join(" · ")}</p>
            </div>
          </details>
        </div>

        <div>
          <div className="mb-2 text-[13px] font-medium text-foreground">Depth <span className="text-primary">{depth}</span></div>
          <Slider
            value={[depth]}
            onValueChange={(values) => {
              const nextDepth = values[0];
              if (typeof nextDepth === "number") setDepth(nextDepth);
            }}
            min={1}
            max={5}
            step={1}
            aria-label="Research depth"
            aria-valuetext={`${depth} search ${depth === 1 ? "angle" : "angles"}`}
            className="mt-3"
          />
          <div className="mt-2 flex justify-between text-[13px] text-muted-foreground">
            <span>Quick</span>
            <span>Deep</span>
          </div>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {depth} search {depth === 1 ? "angle" : "angles"} · up to {evidenceTarget} persona-ranked evidence items
          </p>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {DELIVERY_OPTIONS.map(({ channel, label }) => (
            <label
              key={channel}
              className="flex items-center gap-2 text-[15px] text-muted-foreground"
            >
              <input
                type="checkbox"
                checked={channels.includes(channel)}
                onChange={() =>
                  setChannels((current) =>
                    current.includes(channel)
                      ? current.filter((item) => item !== channel)
                      : [...current, channel],
                  )
                }
                className="h-4 w-4 accent-[var(--color-primary)]"
              />
              Send to {label}
            </label>
          ))}
        </div>
        <Button onClick={() => void startRun()} disabled={busy || !topic.trim()} size="lg">
          {busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Starting…</> : "Start research"}
        </Button>
      </div>
    </div>
  );
}

