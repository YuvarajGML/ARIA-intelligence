import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/aria/AppShell";
import { AgentTimeline } from "@/components/aria/AgentTimeline";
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
  clearEvidenceFeedback,
  createEvidenceFeedback,
  getRunFeedbackLabels,
  readEvidenceFeedback,
  saveEvidenceFeedback,
  trainFeedbackModel,
  type FeedbackLabel,
  getFeedbackFeatures,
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

const MIN_EVALUATED_PAIRS_FOR_ACCURACY = 10;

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
  const [reportValidation, setReportValidation] = useState<
    { passed: boolean; attempts: number; issues: string[] } | undefined
  >();
  const [marginPair, setMarginPair] = useState<MarginPair | null>(null);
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
    setReportValidation(undefined);
    setMarginPair(null);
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
            setFeedbackError(
              "Saved feedback could not be loaded. Recommendations will use the standard ranker.",
            );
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
            setEvents((prev) => [...prev, event]);
            if (event.type === "evidence.added") {
              setEvidence((prev) => {
                const next = new Map(prev.map((item) => [item.id, item]));
                next.set(event.evidence.id, event.evidence);
                return Array.from(next.values());
              });
            }
            if (event.type === "confidence.updated") setConfidence(event.score);
            if (event.type === "critic.verdict") setVerdict(event.verdict);
            if (event.type === "report.validation") {
              setReportValidation({
                passed: event.passed,
                attempts: event.attempts,
                issues: event.issues,
              });
            }
            if (event.type === "retry.scheduled") {
              setRetries(event.attempt);
              setEvidence([]);
            }
            if (event.type === "report.chunk") setReport((prev) => prev + event.token);
            if (event.type === "delivery.sent") setDeliveries((prev) => [...prev, event.delivery]);
            if (event.type === "run.failed") setError(event.error);
            if (event.type === "run.completed" || event.type === "run.failed") {
              void refreshRun().catch((cause) => {
                console.error("Could not refresh completed ARIA run.", cause);
              });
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

  const sortedEvidence = useMemo(() => [...evidence].sort((a, b) => b.score - a.score), [evidence]);

  const reasoningModel = useMemo(
    () =>
      run?.status === "completed" && report.trim() ? extractReasoningModel(report, evidence) : null,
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
    if (
      !run ||
      run.status !== "completed" ||
      !shapleyResult ||
      !reasoningModel ||
      evidence.length === 0 ||
      distilledRuns.current.has(run.id)
    ) {
      return;
    }
    distilledRuns.current.add(run.id);
    try {
      const activeState = readActivePairwiseState(run.persona);
      const priorWeights =
        activeState.weights.length === 5
          ? activeState.weights
          : feedbackModel?.weights?.length === 5
            ? feedbackModel.weights
            : [0, 0, 0, 0, 0];
      const sourceEvidence = reasoningModel.keypoints.sourceIds
        .map((sourceId) => evidence.find((item) => item.id === sourceId))
        .filter((item): item is Evidence => Boolean(item));
      const featureMatrix = sourceEvidence.map((item) => Array.from(getFeedbackFeatures(item)));
      const targetScores = sourceEvidence.map(
        (item) =>
          shapleyResult.base.scores.find((score) => score.sourceId === item.id)?.rawValue ?? 0,
      );
      const weights = distillPersonaWeightsKL(featureMatrix, targetScores, priorWeights);
      saveActivePairwiseState({
        persona: run.persona,
        weights,
        pairCount: activeState.pairCount,
      });
    } catch (cause) {
      console.error("Could not distill ARIA persona weights.", cause);
    }
  }, [run, shapleyResult, reasoningModel, evidence, feedbackModel]);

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
      const initialWeights =
        activeState.weights.length === 5
          ? activeState.weights
          : feedbackModel?.weights?.length === 5
            ? feedbackModel.weights
            : [0, 0, 0, 0, 0];
      const winnerSource = winner === "a" ? marginPair.sourceA : marginPair.sourceB;
      const loserSource = winner === "a" ? marginPair.sourceB : marginPair.sourceA;
      const weights = updatePairwiseWeights(
        initialWeights,
        winnerSource.features,
        loserSource.features,
      );
      saveActivePairwiseState({
        persona: run.persona,
        weights,
        pairCount: activeState.pairCount + 1,
      });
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
      const feedback = saveEvidenceFeedback(
        createEvidenceFeedback(run.id, run.persona, item, label),
      );
      setFeedbackLabels(getRunFeedbackLabels(feedback, run.id));
      setFeedbackModel(trainFeedbackModel(feedback, run.persona));
      setFeedbackError("");
    } catch (cause) {
      console.error("Could not save ARIA recommendation feedback.", cause);
      setFeedbackError(
        cause instanceof Error ? cause.message : "Could not save your ranking feedback.",
      );
    }
  }

  function resetPersonaFeedback() {
    if (
      !run ||
      !window.confirm(`Reset all saved ${PERSONAS[run.persona].label} ranking feedback?`)
    ) {
      return;
    }
    try {
      clearEvidenceFeedback(run.persona);
      clearActivePairwiseState(run.persona);
      setFeedbackLabels({});
      setFeedbackModel(undefined);
      setFeedbackError("");
    } catch (cause) {
      console.error("Could not reset ARIA recommendation feedback.", cause);
      setFeedbackError(
        cause instanceof Error ? cause.message : "Could not reset ranking feedback.",
      );
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground hover:text-primary"
          >
            <ChevronLeft className="h-3 w-3" /> back to control
          </Link>
          <div className="mt-2 flex items-baseline gap-3 flex-wrap">
            <h1 className="text-xl font-bold tracking-tight">
              {run?.topic ?? (loaded ? "Run not found" : "loading…")}
            </h1>
            {run && (
              <span className="font-mono text-[11px] text-muted-foreground">
                {PERSONAS[run.persona].label} · depth {run.depth} · {run.id}
              </span>
            )}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <AgentTimeline events={events} />

        <div className="grid lg:grid-cols-3 gap-4">
          <ConfidenceMeter
            score={confidence || (run?.confidence ?? 0)}
            threshold={
              run ? getRecommendationPolicy(run.persona, run.depth).minimumConfidence : undefined
            }
          />
          <CriticVerdict
            verdict={verdict ?? run?.verdict}
            retries={retries || (run?.retries ?? 0)}
          />
          <DeliveryChips deliveries={deliveries} />
        </div>

        <div className="grid lg:grid-cols-2 gap-4">
          <LiveEventLog events={events} />
          <div className="rounded-xl border border-border bg-card/60 p-5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground mb-3">
              Evidence · {sortedEvidence.length}
            </div>
            <p className="mb-3 text-[10px] text-muted-foreground">
              {feedbackModel
                ? `Personal ranker active · ${feedbackModel.positiveCount} useful / ${feedbackModel.negativeCount} not useful ratings · ${
                    feedbackModel.evaluatedPairs < MIN_EVALUATED_PAIRS_FOR_ACCURACY
                      ? `early holdout estimate ${Math.round(feedbackModel.pairwiseAccuracy * 100)}% (${feedbackModel.evaluatedPairs} pair${feedbackModel.evaluatedPairs === 1 ? "" : "s"}; collect more ratings for a meaningful estimate)`
                      : `holdout pairwise accuracy ${Math.round(feedbackModel.pairwiseAccuracy * 100)}% (${feedbackModel.evaluatedPairs} pairs)`
                  }`
                : "Rate sources for this persona. Personal ranking activates after at least 3 useful and 3 not-useful ratings on this browser."}
            </p>
            <button
              type="button"
              onClick={resetPersonaFeedback}
              className="mb-3 text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              Reset this persona's learned ranking
            </button>
            {feedbackError && (
              <p role="alert" className="mb-3 text-xs text-destructive">
                {feedbackError}
              </p>
            )}
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {sortedEvidence.length === 0 && (
                <div className="text-sm text-muted-foreground">awaiting first sources…</div>
              )}
              {sortedEvidence.map((e) => (
                <EvidenceCard
                  key={e.id}
                  evidence={e}
                  feedback={feedbackLabels[e.id]}
                  onFeedback={(label) => rateEvidence(e, label)}
                />
              ))}
            </div>
          </div>
        </div>

        {reportValidation && (
          <div
            role={reportValidation.passed ? "status" : "alert"}
            className={`rounded-lg border p-3 text-xs ${
              reportValidation.passed
                ? "border-success/30 bg-success/5 text-success"
                : "border-warn/30 bg-warn/5 text-warn"
            }`}
          >
            Report quality check {reportValidation.passed ? "passed" : "needs review"} after{" "}
            {reportValidation.attempts} draft{reportValidation.attempts === 1 ? "" : "s"}.
            {reportValidation.issues.length > 0 && ` ${reportValidation.issues.join(" ")}`}
          </div>
        )}
        {run?.status === "completed" && shapleyResult && evidentialResult && reasoningModel && (
          <div className="grid xl:grid-cols-2 gap-4">
            <MaxShapleySourceChart result={shapleyResult} evidence={evidence} />
            <EpistemicMeter result={evidentialResult} />
            <div className="xl:col-span-2">
              <ContestableGraphPanel graph={reasoningModel.qbaf} />
            </div>
          </div>
        )}
        <ReportView
          markdown={report}
          streaming={run?.status === "running"}
          marginPair={marginPair}
          onMarginChoice={chooseMarginWinner}
          onMarginSkip={() => setMarginPair(null)}
        />
      </div>
    </AppShell>
  );
}
