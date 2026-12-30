import { useMemo, useState } from "react";
import { fuseYagerCalibrated } from "@/lib/aria/evidentialFusion";
import type { FeedbackLabel } from "@/lib/aria/feedback-ranker";
import { computeMaxShapleyBootstrap } from "@/lib/aria/maxShapley";
import { PERSONAS } from "@/lib/aria/personas";
import { extractReasoningModel } from "@/lib/aria/reasoning";
import type { AriaEvent, Run } from "@/lib/aria/types";
import { HomeScreen } from "./HomeScreen";
import { RunScreen, type RunTab } from "./RunScreen";
import { deliveries, events, evidence, finishedEvents, report, verdict } from "./sample";

const FAILURE = "The report provider did not respond.";

function RunPreview({ run, onHome }: { run: Run; onHome: () => void }) {
  const live = run.status === "running";
  const failed = run.status === "failed";
  const [tab, setTab] = useState<RunTab>(live ? "activity" : "report");
  const [labels, setLabels] = useState<Record<string, FeedbackLabel>>({});
  const [tune, setTune] = useState(!live);
  const reasoning = useMemo(() => {
    if (run.status !== "completed") return null;
    const model = extractReasoningModel(report, evidence);
    return {
      graph: model.qbaf,
      credit: computeMaxShapleyBootstrap(model.keypoints, 500),
      fusion: fuseYagerCalibrated(model.evidentialInputs),
    };
  }, [run.status]);
  const [sourceA, sourceB] = evidence.map((item) => ({
    id: item.id,
    domain: item.source,
    title: item.title,
    features: [],
  }));
  const at = events[events.length - 1].at + 1000;
  const ending: AriaEvent = failed
    ? { type: "run.failed", error: FAILURE, at }
    : { type: "run.completed", at };

  return (
    <RunScreen
      run={run}
      loaded
      error={failed ? FAILURE : undefined}
      events={live ? events : [...finishedEvents, ending]}
      evidence={live ? [] : evidence}
      report={live ? "" : report}
      confidence={run.confidence}
      verdict={live ? undefined : { ...verdict, passed: !failed }}
      retries={run.retries}
      deliveries={live ? [] : deliveries}
      reasoning={reasoning}
      tab={tab}
      onTab={setTab}
      feedbackLabels={labels}
      onRate={(item, label) => setLabels((all) => ({ ...all, [item.id]: label }))}
      onResetRanking={() => {
        const persona = PERSONAS[run.persona].label;
        if (window.confirm(`Reset all saved ${persona} ranking feedback?`)) setLabels({});
      }}
      marginPair={tune ? { sourceA, sourceB, margin: 0 } : null}
      onMarginChoice={() => setTune(false)}
      onMarginSkip={() => setTune(false)}
      onHome={onHome}
    />
  );
}

// Connects the two screens to sample data so navigation can be tried in the design preview.
export function Preview({
  runs,
  start,
  rankingIssue,
}: {
  runs: Run[];
  start?: Run;
  rankingIssue?: boolean;
}) {
  const [open, setOpen] = useState(start);
  return open ? (
    <RunPreview key={open.id} run={open} onHome={() => setOpen(undefined)} />
  ) : (
    <HomeScreen
      runs={runs}
      rankingIssue={rankingIssue}
      onOpen={setOpen}
      onHome={() => {}}
      onStart={() => new Promise((resolve) => setTimeout(resolve, 1500))}
    />
  );
}
