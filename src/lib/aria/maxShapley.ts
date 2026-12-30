export interface KeypointMatrix {
  sourceIds: string[];
  keypoints: Array<{
    id: string;
    label: string;
    weight: number;
    support: Record<string, number>;
    spread?: Record<string, number>;
  }>;
}

export interface MaxShapleyScore {
  sourceId: string;
  rawValue: number;
  sharePct: number;
  uniqueKeypoints: number;
}

export interface MaxShapleyResult {
  totalUtility: number;
  scores: MaxShapleyScore[];
}

export interface BootstrapInterval {
  sourceId: string;
  meanSharePct: number;
  p05SharePct: number;
  p95SharePct: number;
}

export interface UnstablePair {
  sourceA: string;
  sourceB: string;
  probAGreaterThanB: number;
}

export interface MaxShapleyBootstrapResult {
  base: MaxShapleyResult;
  intervals: Record<string, BootstrapInterval>;
  unstablePairs: UnstablePair[];
  draws: number;
}

export function computeMaxShapley(matrix: KeypointMatrix): MaxShapleyResult {
  const m = matrix.sourceIds.length;
  const raw = new Map<string, number>();
  const uniqueTop = new Map<string, number>();
  for (const id of matrix.sourceIds) {
    raw.set(id, 0);
    uniqueTop.set(id, 0);
  }
  if (m === 0) return { totalUtility: 0, scores: [] };

  let totalUtility = 0;
  for (const kp of matrix.keypoints) {
    const weight = Math.max(0, kp.weight);
    const sorted = matrix.sourceIds
      .map((id) => ({
        id,
        v: Math.max(0, Math.min(1, kp.support[id] ?? 0)),
      }))
      .sort((a, b) => a.v - b.v || a.id.localeCompare(b.id));

    const maxV = sorted[m - 1].v;
    totalUtility += weight * maxV;

    if (maxV > 0 && (m === 1 || maxV > sorted[m - 2].v)) {
      const topId = sorted[m - 1].id;
      uniqueTop.set(topId, (uniqueTop.get(topId) ?? 0) + 1);
    }

    let runningShare = 0;
    for (let r = 0; r < m; r++) {
      const previous = r === 0 ? 0 : sorted[r - 1].v;
      const delta = sorted[r].v - previous;
      runningShare += delta / (m - r);
      raw.set(sorted[r].id, (raw.get(sorted[r].id) ?? 0) + weight * runningShare);
    }
  }

  const denominator = totalUtility > 1e-9 ? totalUtility : 1;
  const scores = matrix.sourceIds
    .map((sourceId) => ({
      sourceId,
      rawValue: raw.get(sourceId) ?? 0,
      sharePct: ((raw.get(sourceId) ?? 0) / denominator) * 100,
      uniqueKeypoints: uniqueTop.get(sourceId) ?? 0,
    }))
    .sort((a, b) => b.rawValue - a.rawValue || a.sourceId.localeCompare(b.sourceId));
  return { totalUtility, scores };
}

export function computeMaxShapleyBootstrap(
  matrix: KeypointMatrix,
  draws = 500,
  defaultDelta = 0.06,
  rng: () => number = Math.random,
): MaxShapleyBootstrapResult {
  const base = computeMaxShapley(matrix);
  const samples = new Map<string, number[]>();
  for (const id of matrix.sourceIds) samples.set(id, []);

  for (let draw = 0; draw < draws; draw++) {
    const perturbed: KeypointMatrix = {
      sourceIds: matrix.sourceIds,
      keypoints: matrix.keypoints.map((keypoint) => {
        const support: Record<string, number> = {};
        for (const id of matrix.sourceIds) {
          const value = clamp(kpSupport(keypoint, id), 0, 1);
          const configuredDelta = keypoint.spread?.[id] ?? defaultDelta;
          const delta = Math.max(0, configuredDelta);
          const low = Math.max(0, value - delta);
          const high = Math.min(1, value + delta);
          support[id] = low + rng() * (high - low);
        }
        return { ...keypoint, support };
      }),
    };
    const result = computeMaxShapley(perturbed);
    for (const score of result.scores) {
      samples.get(score.sourceId)?.push(score.sharePct);
    }
  }

  const intervals: Record<string, BootstrapInterval> = {};
  for (const id of matrix.sourceIds) {
    const values = (samples.get(id) ?? []).slice().sort((a, b) => a - b);
    const mean = values.reduce((total, value) => total + value, 0) / Math.max(1, values.length);
    intervals[id] = {
      sourceId: id,
      meanSharePct: mean,
      p05SharePct: values[Math.floor(0.05 * (values.length - 1))] ?? 0,
      p95SharePct: values[Math.floor(0.95 * (values.length - 1))] ?? 0,
    };
  }

  const unstablePairs: UnstablePair[] = [];
  for (let index = 0; index < base.scores.length - 1; index++) {
    const sourceA = base.scores[index].sourceId;
    const sourceB = base.scores[index + 1].sourceId;
    const aSamples = samples.get(sourceA) ?? [];
    const bSamples = samples.get(sourceB) ?? [];
    let wins = 0;
    for (let draw = 0; draw < draws; draw++) {
      if ((aSamples[draw] ?? 0) > (bSamples[draw] ?? 0)) wins++;
    }
    const probability = wins / Math.max(1, draws);
    if (probability >= 0.35 && probability <= 0.65) {
      unstablePairs.push({
        sourceA,
        sourceB,
        probAGreaterThanB: probability,
      });
    }
  }

  return { base, intervals, unstablePairs, draws };
}

export function distillPersonaWeightsKL(
  featureMatrix: number[][],
  targetScores: number[],
  priorWeights: number[],
  opts?: {
    temperature?: number;
    learningRate?: number;
    reg?: number;
    steps?: number;
  },
): number[] {
  const rowCount = featureMatrix.length;
  const dimensions = priorWeights.length;
  if (rowCount === 0 || dimensions === 0 || targetScores.length !== rowCount) {
    return priorWeights.slice();
  }

  const temperature = Math.max(1e-6, opts?.temperature ?? 0.5);
  const learningRate = opts?.learningRate ?? 0.08;
  const regularization = opts?.reg ?? 0.05;
  const steps = opts?.steps ?? 20;
  const p = softmax(targetScores.map((score) => score / temperature));
  const weights = priorWeights.slice();

  for (let step = 0; step < steps; step++) {
    const logits = featureMatrix.map((row) =>
      row.reduce((total, value, index) => total + value * (weights[index] ?? 0), 0),
    );
    const q = softmax(logits);

    for (let dimension = 0; dimension < dimensions; dimension++) {
      let gradient = regularization * (weights[dimension] - priorWeights[dimension]);
      for (let row = 0; row < rowCount; row++) {
        gradient += (featureMatrix[row][dimension] ?? 0) * (q[row] - p[row]);
      }
      weights[dimension] -= learningRate * gradient;
    }
  }
  return weights;
}

function kpSupport(keypoint: KeypointMatrix["keypoints"][number], sourceId: string): number {
  return keypoint.support[sourceId] ?? 0;
}

function softmax(logits: number[]): number[] {
  const max = logits.length ? Math.max(...logits) : 0;
  const exponents = logits.map((logit) => Math.exp(logit - max));
  const sum = exponents.reduce((total, value) => total + value, 0) || 1;
  return exponents.map((value) => value / sum);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
