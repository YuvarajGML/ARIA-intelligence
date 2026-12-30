import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { RunScreen, type RunTab } from "@/components/redesign/RunScreen";
import { subscribeRunEvents } from "@/lib/aria/sse";
import type { AriaEvent, Delivery, Evidence, Run, Verdict } from "@/lib/aria/types";
import { PERSONAS } from "@/lib/aria/personas";
import { getApiErrorMessage, LOCAL_API_UNAVAILABLE_MESSAGE } from "@/lib/aria/client-errors";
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

export const Route = createFileRoute("/runs/$id")({
  component: Page,
});

function Page() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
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

  return (
    <RunScreen
      run={run}
      loaded={loaded}
      error={error}
      events={events}
      evidence={sortedEvidence}
      report={report}
      confidence={confidence || (run?.confidence ?? 0)}
      verdict={verdict ?? run?.verdict}
      retries={retries || (run?.retries ?? 0)}
      deliveries={deliveries}
      reasoning={
        reasoningModel && shapleyResult && evidentialResult
          ? { graph: reasoningModel.qbaf, credit: shapleyResult, fusion: evidentialResult }
          : null
      }
      tab={selectedTab}
      onTab={(tab) => {
        tabPicked.current = true;
        setSelectedTab(tab);
      }}
      feedbackLabels={feedbackLabels}
      feedbackModel={feedbackModel}
      feedbackError={feedbackError}
      onRate={rateEvidence}
      onResetRanking={resetPersonaFeedback}
      marginPair={marginPair}
      onMarginChoice={chooseMarginWinner}
      onMarginSkip={() => setMarginPair(null)}
      onHome={() => void navigate({ to: "/" })}
      onNavigate={(to) => void navigate({ to })}
    />
  );
}
