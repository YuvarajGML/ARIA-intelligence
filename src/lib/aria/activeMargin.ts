export interface MarginPair {
  sourceA: { id: string; domain: string; title: string; features: number[] };
  sourceB: { id: string; domain: string; title: string; features: number[] };
  margin: number;
}

export function pickMostUncertainPair(
  rankedSources: Array<{
    id: string;
    domain: string;
    title: string;
    score: number;
    clusterId: string;
    features: number[];
  }>,
): MarginPair | null {
  let closest: MarginPair | null = null;
  for (let left = 0; left < rankedSources.length; left++) {
    for (let right = left + 1; right < rankedSources.length; right++) {
      const sourceA = rankedSources[left];
      const sourceB = rankedSources[right];
      if (sourceA.domain === sourceB.domain || sourceA.clusterId === sourceB.clusterId) continue;
      const margin = Math.abs(sourceA.score - sourceB.score);
      if (
        !closest ||
        margin < closest.margin ||
        (margin === closest.margin && sourceA.id.localeCompare(sourceB.id) < 0)
      ) {
        closest = {
          sourceA: {
            id: sourceA.id,
            domain: sourceA.domain,
            title: sourceA.title,
            features: [...sourceA.features],
          },
          sourceB: {
            id: sourceB.id,
            domain: sourceB.domain,
            title: sourceB.title,
            features: [...sourceB.features],
          },
          margin,
        };
      }
    }
  }
  return closest;
}

export function updatePairwiseWeights(
  weights: number[],
  winnerFeatures: number[],
  loserFeatures: number[],
  learningRate = 0.15,
  reg = 0.01,
): number[] {
  const size = Math.max(weights.length, winnerFeatures.length, loserFeatures.length);
  const difference = Array.from(
    { length: size },
    (_, index) => (winnerFeatures[index] ?? 0) - (loserFeatures[index] ?? 0),
  );
  const logit = difference.reduce(
    (total, feature, index) => total + (weights[index] ?? 0) * feature,
    0,
  );
  const probability = sigmoid(logit);
  return Array.from({ length: size }, (_, index) => {
    const next =
      (weights[index] ?? 0) +
      learningRate * ((1 - probability) * difference[index] - reg * (weights[index] ?? 0));
    return Number(next.toFixed(8));
  });
}

export interface ActivePairwiseState {
  persona: string;
  weights: number[];
  pairCount: number;
}

const ACTIVE_PAIR_STORAGE_KEY = "aria:active-pairwise:v1";

export function readActivePairwiseState(persona: string): ActivePairwiseState {
  if (typeof window === "undefined") {
    return { persona, weights: [], pairCount: 0 };
  }
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(ACTIVE_PAIR_STORAGE_KEY) ?? "{}",
    ) as Record<string, unknown>;
    const state = parsed[persona];
    if (!state || typeof state !== "object") {
      return { persona, weights: [], pairCount: 0 };
    }
    const candidate = state as Partial<ActivePairwiseState>;
    return {
      persona,
      weights: Array.isArray(candidate.weights)
        ? candidate.weights
            .filter(
              (weight): weight is number => typeof weight === "number" && Number.isFinite(weight),
            )
            .slice(0, 5)
        : [],
      pairCount:
        typeof candidate.pairCount === "number" && Number.isFinite(candidate.pairCount)
          ? Math.max(0, Math.trunc(candidate.pairCount))
          : 0,
    };
  } catch {
    return { persona, weights: [], pairCount: 0 };
  }
}

export function saveActivePairwiseState(state: ActivePairwiseState): void {
  if (typeof window === "undefined") return;
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(window.localStorage.getItem(ACTIVE_PAIR_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
  } catch {
    parsed = {};
  }
  parsed[state.persona] = {
    persona: state.persona,
    weights: state.weights,
    pairCount: state.pairCount,
  };
  window.localStorage.setItem(ACTIVE_PAIR_STORAGE_KEY, JSON.stringify(parsed));
}

export function clearActivePairwiseState(persona?: string): void {
  if (typeof window === "undefined") return;
  if (!persona) {
    window.localStorage.removeItem(ACTIVE_PAIR_STORAGE_KEY);
    return;
  }
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(window.localStorage.getItem(ACTIVE_PAIR_STORAGE_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
  } catch {
    parsed = {};
  }
  delete parsed[persona];
  window.localStorage.setItem(ACTIVE_PAIR_STORAGE_KEY, JSON.stringify(parsed));
}

function sigmoid(value: number): number {
  const bounded = Math.max(-20, Math.min(20, value));
  return 1 / (1 + Math.exp(-bounded));
}
