import { Check, ChevronLeft, FileSearch, PenLine, Search, Send, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { ConfidenceMeter } from "@/components/aria/ConfidenceMeter";
import { ContestableGraphPanel } from "@/components/aria/ContestableGraphPanel";
import { CriticVerdict } from "@/components/aria/CriticVerdict";
import { DeliveryChips } from "@/components/aria/DeliveryChips";
import { EpistemicMeter } from "@/components/aria/EpistemicMeter";
import { EvidenceCard } from "@/components/aria/EvidenceCard";
import { LiveEventLog } from "@/components/aria/LiveEventLog";
import { MaxShapleySourceChart } from "@/components/aria/MaxShapleySourceChart";
import { ReportView } from "@/components/aria/ReportView";
import { fuseYagerCalibrated } from "@/lib/aria/evidentialFusion";
import type { FeedbackLabel } from "@/lib/aria/feedback-ranker";
import { computeMaxShapleyBootstrap } from "@/lib/aria/maxShapley";
import { PERSONAS } from "@/lib/aria/personas";
import { extractReasoningModel } from "@/lib/aria/reasoning";
import type { Run } from "@/lib/aria/types";
import { Shell } from "./Shell";
import { deliveries, events, evidence, report, verdict } from "./sample";

const AGENTS = [
  { name: "Researcher", icon: Search },
  { name: "Validator", icon: FileSearch },
  { name: "Critic", icon: ShieldCheck },
  { name: "Synthesizer", icon: PenLine },
  { name: "Deliverer", icon: Send },
];

export function RunScreen({ run, onHome }: { run: Run; onHome: () => void }) {
  const live = run.status === "running" || run.status === "pending";
  const failed = run.status === "failed";
  const [tab, setTab] = useState(live ? "Activity" : "Report");
  const [ratings, setRatings] = useState<Record<string, FeedbackLabel>>({});
  const [tune, setTune] = useState(true);
  const sources = live ? [] : evidence;
  const reasoning = useMemo(() => {
    if (run.status !== "completed") return null;
    const model = extractReasoningModel(report, evidence);
    return {
      graph: model.qbaf,
      credit: computeMaxShapleyBootstrap(model.keypoints, 500),
      fusion: fuseYagerCalibrated(model.evidentialInputs),
    };
  }, [run.status]);
  const pair = { domain: "", id: "", title: "", score: 0, clusterId: "", features: [] };
  const done = live ? 1 : AGENTS.length;

  return (
    <Shell page="run" onHome={onHome}>
      <header className="top">
        <div>
          <button type="button" className="back" onClick={onHome}>
            <ChevronLeft size={16} /> Back to runs
          </button>
          <h1>{run.topic}</h1>
          <p className="sub">
            {PERSONAS[run.persona].label}, depth {run.depth}, {run.id} · {run.status}
          </p>
        </div>
      </header>
      {failed && (
        <p role="alert" className="mb-4 text-destructive">
          The report provider did not respond.
        </p>
      )}

      <div className="pipeline">
        {AGENTS.map(({ name, icon: Icon }, i) => {
          const state = i < done ? "done" : i === done ? "running" : "idle";
          return (
            <div className={`step ${state}`} key={name}>
              <span className={`chip ${state === "done" ? "teal" : "violet"}`}>
                {state === "done" ? <Check size={18} /> : <Icon size={18} />}
              </span>
              <span>
                {name}
                <br />
                <span className="meta">
                  {state === "done" ? "Done" : state === "running" ? "Working" : "Waiting"}
                </span>
              </span>
            </div>
          );
        })}
      </div>

      <div className="grid">
        <div className="stack">
          <div className="seg justify-self-start" role="tablist" aria-label="Run details">
            {["Report", "Evidence", "Reasoning", "Activity"].map((name) => (
              <button
                type="button"
                role="tab"
                key={name}
                aria-selected={tab === name}
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
              >
                {name === "Evidence" ? `Evidence ${sources.length}` : name}
              </button>
            ))}
          </div>

          {tab === "Report" && (
            <div className="panel">
              <ReportView
                markdown={live ? "" : report}
                streaming={live}
                failedVerdict={failed}
                marginPair={
                  tune && !live
                    ? {
                        sourceA: { ...pair, domain: evidence[0].source },
                        sourceB: { ...pair, domain: evidence[1].source },
                        margin: 0,
                      }
                    : null
                }
                onMarginChoice={() => setTune(false)}
                onMarginSkip={() => setTune(false)}
              />
            </div>
          )}

          {tab === "Evidence" && (
            <section className="card">
              <p className="sub">Ratings affect your next run for this persona.</p>
              <button
                type="button"
                className="link mt-3"
                onClick={() =>
                  window.confirm(
                    `Reset all saved ${PERSONAS[run.persona].label} ranking feedback?`,
                  ) && setRatings({})
                }
              >
                Reset this persona's learned ranking
              </button>
              <div className="divide-y divide-border">
                {sources.length === 0 && <p className="sub">Waiting for sources…</p>}
                {sources.map((item) => (
                  <EvidenceCard
                    key={item.id}
                    evidence={item}
                    feedback={ratings[item.id]}
                    onFeedback={(label) => setRatings((all) => ({ ...all, [item.id]: label }))}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Kept mounted so muted and flipped sources survive tab changes, as in the app. */}
          <div className="stack" hidden={tab !== "Reasoning"}>
            <p className="sub">
              See which sources carry the answer, how much uncertainty remains, and how to challenge
              the argument.
            </p>
            {reasoning ? (
              <>
                <div className="panel credit">
                  <MaxShapleySourceChart result={reasoning.credit} evidence={evidence} />
                </div>
                <div className="panel">
                  <EpistemicMeter result={reasoning.fusion} />
                </div>
                <div className="panel">
                  <ContestableGraphPanel graph={reasoning.graph} />
                </div>
              </>
            ) : (
              <section className="card">
                <p className="sub">Reasoning panels will appear after the report is complete.</p>
              </section>
            )}
          </div>

          {tab === "Activity" && (
            <div className="panel">
              <LiveEventLog
                events={
                  live
                    ? events
                    : [
                        ...events,
                        failed
                          ? {
                              type: "run.failed",
                              error: "The report provider did not respond.",
                              at: Date.now(),
                            }
                          : { type: "run.completed", at: Date.now() },
                      ]
                }
              />
            </div>
          )}
        </div>

        <aside className="stack">
          <div className="panel">
            <ConfidenceMeter score={run.confidence} />
          </div>
          <div className="panel">
            <CriticVerdict
              verdict={
                live
                  ? undefined
                  : failed
                    ? { ...verdict, passed: false, score: run.confidence }
                    : verdict
              }
              retries={run.retries}
            />
          </div>
          <div className="panel">{live ? null : <DeliveryChips deliveries={deliveries} />}</div>
        </aside>
      </div>
    </Shell>
  );
}
