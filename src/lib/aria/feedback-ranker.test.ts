import assert from "node:assert/strict";
import test from "node:test";
import {
  combinePairwiseWeights,
  normalizeFeedbackModel,
  predictFeedbackScore,
  trainFeedbackModel,
  type EvidenceFeedback,
} from "./feedback-ranker.ts";

function feedback(
  evidenceId: string,
  label: EvidenceFeedback["label"],
  features: EvidenceFeedback["features"],
  index: number,
  persona: EvidenceFeedback["persona"] = "student",
): EvidenceFeedback {
  return {
    runId: `run-${index}`,
    evidenceId,
    persona,
    label,
    features,
    createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  };
}

test("pairwise feedback training learns per-persona relevance preferences", () => {
  const records = [
    feedback("positive-1", "helpful", [0.95, 0.9, 0.8, 0.9, 0.8], 0),
    feedback("negative-1", "not-helpful", [0.1, 0.2, 0.3, 0.2, 0.2], 1),
    feedback("positive-2", "helpful", [0.9, 0.8, 0.7, 0.8, 0.9], 2),
    feedback("negative-2", "not-helpful", [0.2, 0.3, 0.2, 0.3, 0.1], 3),
    feedback("positive-3", "helpful", [0.85, 0.9, 0.9, 0.8, 0.8], 4),
    feedback("negative-3", "not-helpful", [0.15, 0.2, 0.1, 0.2, 0.3], 5),
  ];
  const model = trainFeedbackModel(records, "student");

  assert.ok(model);
  assert.equal(model.sampleCount, 6);
  assert.equal(model.evaluatedPairs, 1);
  assert.ok(model.pairwiseAccuracy > 0.5);
  assert.ok(
    predictFeedbackScore(model, [0.95, 0.9, 0.8, 0.9, 0.8]) >
      predictFeedbackScore(model, [0.1, 0.2, 0.3, 0.2, 0.2]),
  );
  assert.equal(trainFeedbackModel(records, "investor"), undefined);
});

test("feedback model validation rejects mismatched personas and malformed weights", () => {
  const baseModel = {
    persona: "student",
    weights: [1, 0.5, 0, -0.5, 1],
    sampleCount: 6,
    positiveCount: 3,
    negativeCount: 3,
    pairwiseAccuracy: 0.75,
    evaluatedPairs: 4,
  };

  assert.equal(normalizeFeedbackModel(baseModel, "investor"), undefined);
  assert.equal(
    normalizeFeedbackModel({ ...baseModel, weights: [Number.NaN] }, "student"),
    undefined,
  );
  assert.deepEqual(normalizeFeedbackModel(baseModel, "student"), baseModel);
});

test("active pairwise adjustments combine with ratings weights without replacing them", () => {
  assert.deepEqual(combinePairwiseWeights([1, 0, 0, 0, 0], [0, 0, 0, 2, 0]), [1, 0, 0, 2, 0]);
  assert.deepEqual(combinePairwiseWeights(undefined, [0, 0, 0, 2, 0]), [0, 0, 0, 2, 0]);
  assert.equal(combinePairwiseWeights(undefined, [1, Number.NaN, 0, 0, 0]), undefined);
});
