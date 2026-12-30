import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/aria/AppShell";
import { AgentPipeline } from "@/components/aria/AgentPipeline";
import { LiveEventLog } from "@/components/aria/LiveEventLog";
import { EvidenceCard } from "@/components/aria/EvidenceCard";
import { ConfidenceMeter } from "@/components/aria/ConfidenceMeter";
import { CriticVerdict } from "@/components/aria/CriticVerdict";
import { ReportView } from "@/components/aria/ReportView";
import { MaxShapleySourceChart } from "@/components/aria/MaxShapleySourceChart";
import { EpistemicMeter } from "@/components/aria/EpistemicMeter";
import { ContestableGraphPanel } from "@/components/aria/ContestableGraphPanel";
import { DeliveryChips } from "@/components/aria/DeliveryChips";
import { subscribeRunEvents } from "@/lib/aria/sse";
import type { AriaEvent, Delivery, Evidence, Run, Verdict } from "@/lib/aria/types";
import { ChevronLeft } from "lucide-react";
import { PERSONAS } from "@/lib/aria/personas";
import { getApiErrorMessage, LOCAL_API_UNAVAILABLE_MESSAGE } from "@/lib/aria/client-errors";
import { getRecommendationPolicy } from "@/lib/aria/recommendation-policy";
import {
  createEvidenceFeedback,
  getRunFeedbackLabels,
  readEvidenceFeedback,
  saveEvidenceFeedback,
  trainFeedbackModel,
  type FeedbackLabel,
  getFeedbackFeatures,
  clearEvidenceFeedback,
} from "@/lib/aria/feedback-ranker";
import type { FeedbackRankingModel } from "@/lib/aria/types";
import {
  clearActivePairwiseState,
  pickMostUncertainPair,
  readActivePairwiseState,
  saveActivePairwiseState,
  updatePairwiseWeights,
  type MarginPair,
} from "@/lib/aria/activeMargin";
import { computeMaxShapleyBootstrap, distillPersonaWeightsKL } from "@/lib/aria/maxShapley";
import { fuseYagerCalibrated } from "@/lib/aria/evidentialFusion";
import { extractReasoningModel } from "@/lib/aria/reasoning";

type RunTab = "report" | "evidence" | "reasoning" | "activity";

export const Route = createFileRoute("/runs/$id")({
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  const [run, setRun] = useState<Run | null>(null);
  const [events, setEvents] = useState<AriaEvent[]>([]);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [report, setReport] = useState("");
  const [confidence, setConfidence] = useState(0);
  const [verdict, setVerdict] = useState<Verdict | undefined>();
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [retries, setRetries] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [feedbackError, setFeedbackError] = useState("");
  const [feedbackLabels, setFeedbackLabels] = useState<Record<string, FeedbackLabel>>({});
  const [feedbackModel, setFeedbackModel] = useState<FeedbackRankingModel>();
  const [marginPair, setMarginPair] = useState<MarginPair | null>(null);
  const [selectedTab, setSelectedTab] = useState<RunTab>("activity");
  const tabPicked = useRef(false);
  const distilledRuns = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    setRun(null);
    setEvents([]);
    setEvidence([]);
    setReport("");
    setConfidence(0);
    setVerdict(undefined);
    setDeliveries([]);
    setRetries(0);
    setError("");
    setFeedbackError("");
    setFeedbackLabels({});
    setFeedbackModel(undefined);
    setMarginPair(null);
    setSelectedTab("activity");
    tabPicked.current = false;
    setLoaded(false);

    const refreshRun = async () => {
      const response = await fetch(`/api/aria/runs/${id}`);
      if (!response.ok) throw new Error(`Could not load run (${response.status}).`);
      const data = (await response.json()) as { run: Run | null };
      if (active) {
        setRun(data.run);
        if (data.run) {
          try {
            const feedback = readEvidenceFeedback();
            setFeedbackLabels(getRunFeedbackLabels(feedback, id));
            setFeedbackModel(trainFeedbackModel(feedback, data.run.persona));
          } catch (cause) {
            console.error("Could not read ARIA recommendation feedback.", cause);
            setFeedbackError("Saved feedback could not be loaded. Recommendations will use the standard ranker.");
          }
        }
      }
      if (!data.run) throw new Error("Run not found.");
    };

    void refreshRun()
      .then(() => {
        if (!active) return;
        unsubscribe = subscribeRunEvents(
          id,
          (event) => {
            if (!active) return;
            setEvents((previous) => [...previous, event]);
            if (event.type === "evidence.added") {
              setEvidence((previous) => {
                const next = new Map(previous.map((item) => [item.id, item]));
                next.set(event.evidence.id, event.evidence);
                return Array.from(next.values());
              });
            }
            if (event.type === "confidence.updated") setConfidence(event.score);
            if (event.type === "critic.verdict") setVerdict(event.verdict);
            if (event.type === "retry.scheduled") {
              setRetries(event.attempt);
              setEvidence([]);
            }
            if (event.type === "report.chunk") setReport((previous) => previous + event.token);
            if (event.type === "delivery.sent") setDeliveries((previous) => [...previous, event.delivery]);
            if (event.type === "run.failed") setError(event.error);
            if (event.type === "run.completed" || event.type === "run.failed") {
              void refreshRun().catch((cause) => console.error("Could not refresh completed ARIA run.", cause));
            }
          },
          (message) => {
            if (active) setError(message || LOCAL_API_UNAVAILABLE_MESSAGE);
          },
        );
      })
      .catch((cause) => {
        console.error("Could not open ARIA run.", cause);
        if (active) setError(getApiErrorMessage(cause, "Could not load this run."));
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [id]);

  useEffect(() => {
    if (run && !tabPicked.current) {
      setSelectedTab(run.status === "running" || run.status === "pending" ? "activity" : "report");
    }
  }, [run?.status]);

  const sortedEvidence = useMemo(() => [...evidence].sort((a, b) => b.score - a.score), [evidence]);
  const reasoningModel = useMemo(
    () => (run?.status === "completed" && report.trim() ? extractReasoningModel(report, evidence) : null),
    [run?.status, report, evidence],
  );
  const shapleyResult = useMemo(
    () => (reasoningModel ? computeMaxShapleyBootstrap(reasoningModel.keypoints, 500) : null),
    [reasoningModel],
  );
  const evidentialResult = useMemo(
    () => (reasoningModel ? fuseYagerCalibrated(reasoningModel.evidentialInputs) : null),
    [reasoningModel],
  );

  useEffect(() => {
    if (!run || run.status !== "completed" || !shapleyResult || !reasoningModel || evidence.length === 0 || distilledRuns.current.has(run.id)) return;
    distilledRuns.current.add(run.id);
    try {
      const activeState = readActivePairwiseState(run.persona);
      const priorWeights = activeState.weights.length === 5 ? activeState.weights : [0, 0, 0, 0, 0];
      const sourceEvidence = reasoningModel.keypoints.sourceIds
        .map((sourceId) => evidence.find((item) => item.id === sourceId))
        .filter((item): item is Evidence => Boolean(item));
      const featureMatrix = sourceEvidence.map((item) => Array.from(getFeedbackFeatures(item)));
      const targetScores = sourceEvidence.map((item) => shapleyResult.base.scores.find((score) => score.sourceId === item.id)?.rawValue ?? 0);
      const weights = distillPersonaWeightsKL(featureMatrix, targetScores, priorWeights);
      saveActivePairwiseState({ persona: run.persona, weights, pairCount: activeState.pairCount });
    } catch (cause) {
      console.error("Could not distill ARIA persona weights.", cause);
    }
  }, [run, shapleyResult, reasoningModel, evidence]);

  useEffect(() => {
    if (!run || evidence.length < 2) {
      setMarginPair(null);
      return;
    }
    setMarginPair(
      pickMostUncertainPair(
        sortedEvidence.map((item) => ({
          id: item.id,
          domain: new URL(item.url).hostname.replace(/^www\./, ""),
          title: item.title,
          score: item.score,
          clusterId: item.clusterId ?? item.id,
          features: [...getFeedbackFeatures(item)],
        })),
      ),
    );
  }, [run, sortedEvidence, feedbackModel, evidence.length]);

  function chooseMarginWinner(winner: "a" | "b") {
    if (!run || !marginPair) return;
    try {
      const activeState = readActivePairwiseState(run.persona);
      const initialWeights = activeState.weights.length === 5 ? activeState.weights : [0, 0, 0, 0, 0];
      const winnerSource = winner === "a" ? marginPair.sourceA : marginPair.sourceB;
      const loserSource = winner === "a" ? marginPair.sourceB : marginPair.sourceA;
      const weights = updatePairwiseWeights(initialWeights, winnerSource.features, loserSource.features);
      saveActivePairwiseState({ persona: run.persona, weights, pairCount: activeState.pairCount + 1 });
      setFeedbackError("");
      setMarginPair(null);
    } catch (cause) {
      console.error("Could not save active pairwise tuning.", cause);
      setFeedbackError(cause instanceof Error ? cause.message : "Could not save pairwise tuning.");
    }
  }

  function rateEvidence(item: Evidence, label: FeedbackLabel) {
    if (!run) return;
    try {
      const feedback = saveEvidenceFeedback(createEvidenceFeedback(run.id, run.persona, item, label));
      setFeedbackLabels(getRunFeedbackLabels(feedback, run.id));
      setFeedbackModel(trainFeedbackModel(feedback, run.persona));
      setFeedbackError("");
    } catch (cause) {
      console.error("Could not save ARIA recommendation feedback.", cause);
      setFeedbackError(cause instanceof Error ? cause.message : "Could not save your ranking feedback.");
    }
  }

  function resetPersonaFeedback() {
    if (!run || !window.confirm(`Reset all saved ${PERSONAS[run.persona].label} ranking feedback?`)) return;
    try {
      clearEvidenceFeedback(run.persona);
      clearActivePairwiseState(run.persona);
      setFeedbackLabels({});
      setFeedbackModel(undefined);
      setFeedbackError("");
    } catch (cause) {
      console.error("Could not reset ARIA recommendation feedback.", cause);
      setFeedbackError(cause instanceof Error ? cause.message : "Could not reset ranking feedback.");
    }
  }

  const isRunning = run?.status === "running" || run?.status === "pending";
  const currentConfidence = confidence || (run?.confidence ?? 0);
  const tabs: Array<[RunTab, string]> = [
    ["report", "Report"],
    ["evidence", `Evidence ${sortedEvidence.length}`],
    ["reasoning", "Reasoning"],
    ["activity", "Activity"],
  ];

  return (
    <AppShell>
      <div className="space-y-8">
        <div>
          <Link to="/" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-primary">
            <ChevronLeft className="h-4 w-4" /> Back to runs
          </Link>
          <h1 className="mt-5 max-w-4xl text-[30px] font-semibold leading-tight tracking-tight text-foreground">
            {run?.topic ?? (loaded ? "Run not found" : "Loading…")}
          </h1>
          {run && (
            <p className="mt-2 text-[13px] text-muted-foreground">
              {PERSONAS[run.persona].label}, depth {run.depth}, <span className="font-mono">{run.id}</span>
            </p>
          )}
        </div>

        {error && <p role="alert" className="text-[15px] text-destructive">{error}</p>}
        <AgentPipeline events={events} />

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
          <aside className="order-first self-start lg:order-last lg:sticky lg:top-6">
            <ConfidenceMeter
              score={currentConfidence}
              threshold={run ? getRecommendationPolicy(run.persona, run.depth).minimumConfidence : undefined}
            />
            <CriticVerdict verdict={verdict ?? run?.verdict} retries={retries || (run?.retries ?? 0)} />
            <DeliveryChips deliveries={deliveries} />
          </aside>

          <div className="order-last min-w-0 lg:order-first">
            <div role="tablist" aria-label="Run details" className="flex overflow-x-auto border-b border-border">
              {tabs.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selectedTab === value}
                  onClick={() => {
                    tabPicked.current = true;
                    setSelectedTab(value);
                  }}
                  className={`shrink-0 border-b-2 px-3 py-3 text-[15px] ${selectedTab === value ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <section role="tabpanel" aria-hidden={selectedTab !== "report"} className="aria-tabpanel aria-report-tabpanel pt-5">
              <ReportView
                markdown={report}
                streaming={isRunning}
                failedVerdict={run?.status === "failed" && Boolean(report.trim())}
                marginPair={marginPair}
                onMarginChoice={chooseMarginWinner}
                onMarginSkip={() => setMarginPair(null)}
              />
            </section>

            <section role="tabpanel" aria-hidden={selectedTab !== "evidence"} className="aria-tabpanel pt-5">
              <p className="mb-4 text-[15px] text-muted-foreground">Ratings affect your next run for this persona.</p>
              {feedbackModel && (
                <p className="mb-4 text-[13px] text-muted-foreground">
                  Personal ranker: {feedbackModel.positiveCount} useful and {feedbackModel.negativeCount} not useful ratings.
                </p>
              )}
              <button type="button" onClick={resetPersonaFeedback} className="mb-4 text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground">
                Reset this persona's learned ranking
              </button>
              {feedbackError && <p role="alert" className="mb-4 text-[13px] text-destructive">{feedbackError}</p>}
              <div className="divide-y divide-border border-y border-border">
                {sortedEvidence.length === 0 && <div className="py-5 text-[15px] text-muted-foreground">Waiting for sources…</div>}
                {sortedEvidence.map((item) => (
                  <EvidenceCard key={item.id} evidence={item} feedback={feedbackLabels[item.id]} onFeedback={(label) => rateEvidence(item, label)} />
                ))}
              </div>
            </section>

            <section role="tabpanel" aria-hidden={selectedTab !== "reasoning"} className="aria-tabpanel space-y-5 pt-5">
              <p className="text-[15px] text-muted-foreground">See which sources carry the answer, how much uncertainty remains, and how to challenge the argument.</p>
              {run?.status === "completed" && shapleyResult && evidentialResult && reasoningModel ? (
                <>
                  <MaxShapleySourceChart result={shapleyResult} evidence={evidence} />
                  <EpistemicMeter result={evidentialResult} />
                  <ContestableGraphPanel graph={reasoningModel.qbaf} />
                </>
              ) : (
                <div className="border-y border-border py-5 text-[15px] text-muted-foreground">Reasoning panels will appear after the report is complete.</div>
              )}
            </section>

            <section role="tabpanel" aria-hidden={selectedTab !== "activity"} className="aria-tabpanel pt-5">
              <LiveEventLog events={events} />
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
