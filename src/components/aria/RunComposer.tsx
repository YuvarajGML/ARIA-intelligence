import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { PERSONA_LIST } from "@/lib/aria/personas";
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
import { Github, Loader2, MessageSquare, RotateCcw, Sparkles, type LucideIcon } from "lucide-react";

const CHANNELS: { id: Channel; label: string; icon: LucideIcon }[] = [
  { id: "discord", label: "Discord", icon: MessageSquare },
  { id: "github", label: "GitHub", icon: Github },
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

  async function go(useBaseline = false) {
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
          const activeState = readActivePairwiseState(persona);
          activePairwiseWeights = normalizePairwiseWeights(activeState.weights);
        } catch (cause) {
          console.error("Could not load personalized ARIA ranking feedback.", cause);
          setFeedbackStorageIssue(true);
          setError(
            "Saved ranking feedback could not be loaded. Reset it, or continue with the standard ranker.",
          );
          return;
        }
      }
      const response = await fetch("/api/aria/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic,
          persona,
          depth,
          channels,
          feedbackModel,
          activePairwiseWeights,
        }),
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
    <div className="rounded-xl border border-border bg-card/60 backdrop-blur-sm p-5 relative overflow-hidden">
      <div className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-primary/15 blur-3xl pointer-events-none" />
      <div className="flex items-center gap-2 mb-4">
        <Sparkles className="h-4 w-4 text-primary" />
        <h2 className="font-mono text-sm tracking-wide uppercase text-primary">
          New autonomous run
        </h2>
      </div>

      <Input
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        placeholder="Topic — e.g. 'state of AI agents Q2 2026'"
        className="bg-background/60 border-border h-12 text-base"
        onKeyDown={(e) => e.key === "Enter" && go()}
      />
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {feedbackStorageIssue && (
        <div className="mt-2 flex flex-wrap gap-3">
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
            className="inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            <RotateCcw className="h-3 w-3" />
            Reset saved ranking feedback
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void go(true)}
            className="text-xs text-primary underline underline-offset-2 disabled:opacity-50"
          >
            Continue without personal ranking
          </button>
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-5 mt-5">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">
            Persona
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {PERSONA_LIST.filter((p) => p.id !== "custom").map((p) => (
              <button
                key={p.id}
                onClick={() => setPersona(p.id)}
                aria-pressed={persona === p.id}
                className={`text-left rounded-md px-3 py-2 text-xs border transition-colors ${
                  persona === p.id
                    ? "border-primary/60 bg-primary/10 text-foreground"
                    : "border-border bg-background/40 text-muted-foreground hover:text-foreground hover:border-border"
                }`}
              >
                <div className="font-medium">{p.label}</div>
                <div className="text-[10px] opacity-70 mt-0.5 truncate">{p.tagline}</div>
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">
            Depth · <span className="font-mono text-primary">{depth}</span>
          </div>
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
          <div className="flex justify-between font-mono text-[10px] text-muted-foreground mt-2">
            <span>quick</span>
            <span>deep</span>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            {depth} search {depth === 1 ? "angle" : "angles"} · up to {evidenceTarget}{" "}
            persona-ranked evidence items
          </p>
        </div>

        <div>
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground mb-2">
            Deliver to
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {CHANNELS.map(({ id, label, icon: Icon }) => {
              const on = channels.includes(id);
              return (
                <button
                  key={id}
                  onClick={() =>
                    setChannels((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]))
                  }
                  aria-pressed={on}
                  className={`flex items-center gap-2 rounded-md px-3 py-2 text-xs border transition-colors ${
                    on
                      ? "border-primary/60 bg-primary/10 text-foreground"
                      : "border-border bg-background/40 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="flex justify-end mt-5">
        <Button
          onClick={() => void go()}
          disabled={busy || !topic.trim()}
          size="lg"
          className="font-mono"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              dispatching
            </>
          ) : (
            "Dispatch agents →"
          )}
        </Button>
      </div>
      <p className="mt-3 text-right text-xs text-muted-foreground">
        Delivery integrations are optional. API keys stay on the local server. Evidence ratings
        train a persona-specific ranker stored only in this browser.
      </p>
    </div>
  );
}
