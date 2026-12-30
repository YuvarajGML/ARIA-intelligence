import {
  Check,
  ChevronLeft,
  FileSearch,
  PenLine,
  Search,
  Send,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { ConfidenceMeter } from "@/components/aria/ConfidenceMeter";
import { ContestableGraphPanel } from "@/components/aria/ContestableGraphPanel";
import { CriticVerdict } from "@/components/aria/CriticVerdict";
import { DeliveryChips } from "@/components/aria/DeliveryChips";
import { EpistemicMeter } from "@/components/aria/EpistemicMeter";
import { EvidenceCard } from "@/components/aria/EvidenceCard";
import { LiveEventLog } from "@/components/aria/LiveEventLog";
import { MaxShapleySourceChart } from "@/components/aria/MaxShapleySourceChart";
import { ReportView } from "@/components/aria/ReportView";
import type { MarginPair } from "@/lib/aria/activeMargin";
import type { CalibratedEvidentialResult } from "@/lib/aria/evidentialFusion";
import type { FeedbackLabel } from "@/lib/aria/feedback-ranker";
import type { MaxShapleyBootstrapResult } from "@/lib/aria/maxShapley";
import { PERSONAS } from "@/lib/aria/personas";
import type { QBAFGraph } from "@/lib/aria/qbaf";
import { getRecommendationPolicy } from "@/lib/aria/recommendation-policy";
import type {
  AgentName,
  AriaEvent,
  Delivery,
  Evidence,
  FeedbackRankingModel,
  Run,
  Verdict,
} from "@/lib/aria/types";
import { AppLink, Shell, type Section } from "./Shell";

export type RunTab = "report" | "evidence" | "reasoning" | "activity";

const AGENTS: { name: AgentName; icon: LucideIcon }[] = [
  { name: "Researcher", icon: Search },
  { name: "Validator", icon: FileSearch },
  { name: "Critic", icon: ShieldCheck },
  { name: "Synthesizer", icon: PenLine },
  { name: "Deliverer", icon: Send },
];

function AgentSteps({ events, ended }: { events: AriaEvent[]; ended: boolean }) {
  const states = new Map<AgentName, "running" | "done">();
  for (const event of events) {
    if (event.type === "agent.started") states.set(event.agent, "running");
    if (event.type === "agent.completed") states.set(event.agent, "done");
  }
  return (
    <div className="pipeline">
      {AGENTS.map(({ name, icon: Icon }) => {
        const latest = states.get(name);
        // A run can end while an agent is working, or without needing every agent.
        const state = latest === "done" ? "done" : latest && !ended ? "running" : "idle";
        const label =
          state === "done"
            ? "Done"
            : state === "running"
              ? "Working"
              : !ended
                ? "Waiting"
                : latest
                  ? "Stopped"
                  : "Not run";
        return (
          <div className={`step ${state}`} key={name}>
            <span className={`chip ${state === "done" ? "teal" : "violet"}`}>
              {state === "done" ? <Check size={18} /> : <Icon size={18} />}
            </span>
            <span>
              {name}
              <br />
              <span className="meta">{label}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export interface RunScreenProps {
  run: Run | null;
  loaded: boolean;
  error?: string;
  events: AriaEvent[];
  evidence: Evidence[];
  report: string;
  confidence: number;
  verdict?: Verdict;
  retries: number;
  deliveries: Delivery[];
  reasoning: {
    graph: QBAFGraph;
    credit: MaxShapleyBootstrapResult;
    fusion: CalibratedEvidentialResult;
  } | null;
  tab: RunTab;
  onTab: (tab: RunTab) => void;
  feedbackLabels: Record<string, FeedbackLabel>;
  feedbackModel?: FeedbackRankingModel;
  feedbackError?: string;
  onRate: (evidence: Evidence, label: FeedbackLabel) => void;
  onResetRanking: () => void;
  marginPair: MarginPair | null;
  onMarginChoice: (winner: "a" | "b") => void;
  onMarginSkip: () => void;
  onHome: () => void;
  onNavigate?: (href: Section) => void;
}

export function RunScreen({
  run,
  loaded,
  error,
  events,
  evidence,
  report,
  confidence,
  verdict,
  retries,
  deliveries,
  reasoning,
  tab,
  onTab,
  feedbackLabels,
  feedbackModel,
  feedbackError,
  onRate,
  onResetRanking,
  marginPair,
  onMarginChoice,
  onMarginSkip,
  onHome,
  onNavigate,
}: RunScreenProps) {
  const running = run?.status === "running" || run?.status === "pending";
  const ended = run?.status === "completed" || run?.status === "failed";
  const tabs: [RunTab, string][] = [
    ["report", "Report"],
    ["evidence", `Evidence ${evidence.length}`],
    ["reasoning", "Reasoning"],
    ["activity", "Activity"],
  ];

  return (
    <Shell page="run" onHome={onHome} onNavigate={onNavigate}>
      <header className="top">
        <div className="min-w-0">
          <AppLink href="/" onNavigate={onHome} className="back">
            <ChevronLeft size={16} /> Back to runs
          </AppLink>
          <h1>{run?.topic ?? (loaded ? "Run not found" : "Loading…")}</h1>
          {run && (
            <p className="sub">
              {PERSONAS[run.persona].label}, depth {run.depth}, {run.id} · {run.status}
            </p>
          )}
        </div>
      </header>
      {error && (
        <p role="alert" className="mb-4 text-destructive">
          {error}
        </p>
      )}

      <AgentSteps events={events} ended={ended} />

      <div className="grid">
        <div className="stack">
          <div className="seg justify-self-start" role="tablist" aria-label="Run details">
            {tabs.map(([value, label]) => (
              <button
                type="button"
                role="tab"
                key={value}
                aria-selected={tab === value}
                onClick={() => onTab(value)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* The report stays laid out for printing, and the reasoning panels for their charts and
              the user's contested sources. */}
          <section
            role="tabpanel"
            aria-hidden={tab !== "report"}
            inert={tab !== "report"}
            className="aria-tabpanel aria-report-tabpanel panel"
          >
            <ReportView
              markdown={report}
              streaming={running}
              failedVerdict={run?.status === "failed" && Boolean(report.trim())}
              marginPair={marginPair}
              onMarginChoice={onMarginChoice}
              onMarginSkip={onMarginSkip}
            />
          </section>

          <section role="tabpanel" hidden={tab !== "evidence"} className="card">
            <p className="sub">Ratings affect your next run for this persona.</p>
            {feedbackModel && (
              <p className="meta mt-2">
                Personal ranker: {feedbackModel.positiveCount} useful and{" "}
                {feedbackModel.negativeCount} not useful ratings.
              </p>
            )}
            <button type="button" className="link mt-3" onClick={onResetRanking}>
              Reset this persona's learned ranking
            </button>
            {feedbackError && (
              <p role="alert" className="mt-3 text-destructive">
                {feedbackError}
              </p>
            )}
            <div className="divide-y divide-border">
              {evidence.length === 0 && (
                <p className="sub">{ended ? "No sources were kept." : "Waiting for sources…"}</p>
              )}
              {evidence.map((item) => (
                <EvidenceCard
                  key={item.id}
                  evidence={item}
                  feedback={feedbackLabels[item.id]}
                  onFeedback={(label) => onRate(item, label)}
                />
              ))}
            </div>
          </section>

          <section
            role="tabpanel"
            aria-hidden={tab !== "reasoning"}
            inert={tab !== "reasoning"}
            className="aria-tabpanel stack"
          >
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
              <div className="card">
                <p className="sub">Reasoning panels will appear after the report is complete.</p>
              </div>
            )}
          </section>

          {tab === "activity" && (
            <section role="tabpanel" className="panel">
              <LiveEventLog events={events} />
            </section>
          )}
        </div>

        <aside className="stack">
          <div className="panel">
            <ConfidenceMeter
              score={confidence}
              threshold={
                run ? getRecommendationPolicy(run.persona, run.depth).minimumConfidence : undefined
              }
            />
          </div>
          <div className="panel">
            <CriticVerdict verdict={verdict} retries={retries} />
          </div>
          <div className="panel">
            <DeliveryChips deliveries={deliveries} />
          </div>
        </aside>
      </div>
    </Shell>
  );
}
