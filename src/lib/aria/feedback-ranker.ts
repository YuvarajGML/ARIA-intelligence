import type { Evidence, FeedbackRankingModel, PersonaId } from "./types";

export type FeedbackLabel = "helpful" | "not-helpful";
export type RankingFeatureVector = [number, number, number, number, number];

export interface EvidenceFeedback {
  runId: string;
  evidenceId: string;
  persona: PersonaId;
  label: FeedbackLabel;
  features: RankingFeatureVector;
  createdAt: string;
}

const STORAGE_KEY = "aria:evidence-feedback:v1";
const MAX_SAVED_FEEDBACK = 500;
const MAX_TRAINING_SAMPLES = 300;
const MIN_PER_LABEL = 3;
const EPOCHS = 35;
const LEARNING_RATE = 0.08;
const REGULARIZATION = 0.015;

export function getFeedbackFeatures(evidence: Evidence): RankingFeatureVector {
  const { relevance, authority, recency, quality, personaFit } = evidence.scoreBreakdown;
  return [relevance, authority, recency, quality, personaFit].map((value) =>
    clamp(Number.isFinite(value) ? value : 0, 0, 1),
  ) as RankingFeatureVector;
}

export function createEvidenceFeedback(
  runId: string,
  persona: PersonaId,
  evidence: Evidence,
  label: FeedbackLabel,
  createdAt = new Date().toISOString(),
): EvidenceFeedback {
  return {
    runId,
    evidenceId: evidence.id,
    persona,
    label,
    features: getFeedbackFeatures(evidence),
    createdAt,
  };
}

export function readEvidenceFeedback(): EvidenceFeedback[] {
  const storage = getStorage();
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      "Saved ranking feedback is corrupted. Clear this browser's ARIA feedback to continue.",
    );
  }
  if (!Array.isArray(parsed)) {
    throw new Error("Saved ranking feedback has an invalid format.");
  }
  return parsed.map(parseEvidenceFeedback);
}

export function saveEvidenceFeedback(record: EvidenceFeedback): EvidenceFeedback[] {
  const history = readEvidenceFeedback().filter(
    (item) => item.runId !== record.runId || item.evidenceId !== record.evidenceId,
  );
  const next = [...history, record]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-MAX_SAVED_FEEDBACK);
  getStorage().setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearEvidenceFeedback(persona?: PersonaId): void {
  const storage = getStorage();
  if (!persona) {
    storage.removeItem(STORAGE_KEY);
    return;
  }
  const remaining = readEvidenceFeedback().filter((record) => record.persona !== persona);
  storage.setItem(STORAGE_KEY, JSON.stringify(remaining));
}

export function getRunFeedbackLabels(
  records: EvidenceFeedback[],
  runId: string,
): Record<string, FeedbackLabel> {
  return Object.fromEntries(
    records
      .filter((record) => record.runId === runId)
      .map((record) => [record.evidenceId, record.label]),
  );
}

export function trainFeedbackModel(
  records: EvidenceFeedback[],
  persona: PersonaId,
): FeedbackRankingModel | undefined {
  const samples = records
    .filter((record) => record.persona === persona)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-MAX_TRAINING_SAMPLES);
  const positive = samples.filter((record) => record.label === "helpful");
  const negative = samples.filter((record) => record.label === "not-helpful");
  if (positive.length < MIN_PER_LABEL || negative.length < MIN_PER_LABEL) return undefined;

  const positiveHoldoutCount = Math.max(1, Math.floor(positive.length * 0.2));
  const negativeHoldoutCount = Math.max(1, Math.floor(negative.length * 0.2));
  const trainingPositive = positive.slice(0, -positiveHoldoutCount);
  const trainingNegative = negative.slice(0, -negativeHoldoutCount);
  const holdoutPositive = positive.slice(-positiveHoldoutCount);
  const holdoutNegative = negative.slice(-negativeHoldoutCount);
  const evaluationWeights = trainPairwiseWeights(trainingPositive, trainingNegative);
  const evaluatedPairs = holdoutPositive.length * holdoutNegative.length;
  const correctPairs = holdoutPositive.reduce(
    (total, preferred) =>
      total +
      holdoutNegative.filter(
        (rejected) =>
          predictLogit(evaluationWeights, preferred.features) >
          predictLogit(evaluationWeights, rejected.features),
      ).length,
    0,
  );
  const weights = trainPairwiseWeights(positive, negative);

  return {
    persona,
    weights,
    sampleCount: samples.length,
    positiveCount: positive.length,
    negativeCount: negative.length,
    pairwiseAccuracy: evaluatedPairs ? correctPairs / evaluatedPairs : 0,
    evaluatedPairs,
  };
}

export function normalizeFeedbackModel(
  value: unknown,
  persona: PersonaId,
): FeedbackRankingModel | undefined {
  if (!value || typeof value !== "object") return undefined;
  const model = value as Partial<FeedbackRankingModel>;
  if (
    model.persona !== persona ||
    !Array.isArray(model.weights) ||
    model.weights.length !== 5 ||
    model.weights.some((weight) => typeof weight !== "number" || !Number.isFinite(weight)) ||
    typeof model.sampleCount !== "number" ||
    !Number.isInteger(model.sampleCount) ||
    model.sampleCount < MIN_PER_LABEL * 2 ||
    !Number.isInteger(model.positiveCount) ||
    model.positiveCount! < MIN_PER_LABEL ||
    !Number.isInteger(model.negativeCount) ||
    model.negativeCount! < MIN_PER_LABEL ||
    model.positiveCount! + model.negativeCount! !== model.sampleCount
  ) {
    return undefined;
  }

  return {
    persona,
    weights: model.weights.map((weight) => clamp(weight, -4, 4)),
    sampleCount: model.sampleCount,
    positiveCount: model.positiveCount!,
    negativeCount: model.negativeCount!,
    pairwiseAccuracy:
      typeof model.pairwiseAccuracy === "number" && Number.isFinite(model.pairwiseAccuracy)
        ? clamp(model.pairwiseAccuracy, 0, 1)
        : 0,
    evaluatedPairs:
      typeof model.evaluatedPairs === "number" && Number.isInteger(model.evaluatedPairs)
        ? Math.max(0, model.evaluatedPairs)
        : 0,
  };
}

export function predictFeedbackScore(
  model: FeedbackRankingModel,
  features: RankingFeatureVector,
): number {
  return predictFeedbackScoreFromWeights(model.weights, features);
}

export function predictFeedbackScoreFromWeights(
  weights: number[],
  features: RankingFeatureVector,
): number {
  return sigmoid(predictLogit(weights, features));
}

export function normalizePairwiseWeights(value: unknown): number[] | undefined {
  if (
    !Array.isArray(value) ||
    value.length !== 5 ||
    value.some((weight) => typeof weight !== "number" || !Number.isFinite(weight))
  ) {
    return undefined;
  }
  return value.map((weight) => clamp(weight, -4, 4));
}

export function combinePairwiseWeights(
  feedbackWeights: unknown,
  activeWeights: unknown,
): number[] | undefined {
  const feedback = normalizePairwiseWeights(feedbackWeights);
  const active = normalizePairwiseWeights(activeWeights);
  if (!feedback && !active) return undefined;
  return Array.from({ length: 5 }, (_, index) =>
    clamp((feedback?.[index] ?? 0) + (active?.[index] ?? 0), -4, 4),
  );
}

function trainPairwiseWeights(
  positive: EvidenceFeedback[],
  negative: EvidenceFeedback[],
): number[] {
  const weights = [0, 0, 0, 0, 0];
  if (!positive.length || !negative.length) return weights;

  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    const learningRate = LEARNING_RATE * (1 - 0.5 * (epoch / EPOCHS));
    for (const preferred of positive) {
      for (const rejected of negative) {
        const difference = preferred.features.map(
          (feature, index) => feature - rejected.features[index],
        );
        const gradient = 1 - sigmoid(dot(weights, difference));
        for (let index = 0; index < weights.length; index++) {
          weights[index] = clamp(
            weights[index] +
              learningRate * (gradient * difference[index] - REGULARIZATION * weights[index]),
            -4,
            4,
          );
        }
      }
    }
  }
  return weights.map((weight) => Number(weight.toFixed(5)));
}

function predictLogit(weights: number[], features: RankingFeatureVector): number {
  return dot(
    weights,
    features.map((feature) => feature - 0.5),
  );
}

function dot(left: number[], right: number[]): number {
  return left.reduce((total, value, index) => total + value * right[index], 0);
}

function sigmoid(value: number): number {
  const bounded = clamp(value, -20, 20);
  return 1 / (1 + Math.exp(-bounded));
}

function parseEvidenceFeedback(value: unknown): EvidenceFeedback {
  if (!value || typeof value !== "object") {
    throw new Error("Saved ranking feedback contains an invalid entry.");
  }
  const record = value as Partial<EvidenceFeedback>;
  const validPersona = ["student", "founder", "investor", "custom"].includes(
    String(record.persona),
  );
  const validFeatures =
    Array.isArray(record.features) &&
    record.features.length === 5 &&
    record.features.every(
      (feature) =>
        typeof feature === "number" && Number.isFinite(feature) && feature >= 0 && feature <= 1,
    );
  if (
    typeof record.runId !== "string" ||
    typeof record.evidenceId !== "string" ||
    !validPersona ||
    (record.label !== "helpful" && record.label !== "not-helpful") ||
    !validFeatures ||
    typeof record.createdAt !== "string" ||
    !Number.isFinite(Date.parse(record.createdAt))
  ) {
    throw new Error("Saved ranking feedback contains an invalid entry.");
  }
  return record as EvidenceFeedback;
}

function getStorage(): Storage {
  if (typeof window === "undefined") {
    throw new Error("Browser storage is not available in this environment.");
  }
  return window.localStorage;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
