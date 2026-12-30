export interface EvidentialInput {
  sourceId: string;
  polarity: "support" | "attack";
  strength: number;
  reliability: number;
}

export interface BBA {
  confirmed: number;
  refuted: number;
  ignorance: number;
}

export interface EvidentialCalibrationParams {
  eta: number;
  beta: number;
}

export interface EvidentialVerdict {
  beliefConfirmed: number;
  beliefRefuted: number;
  conflict: number;
  ignorance: number;
  shouldAbstain: boolean;
  label: "verified_support" | "verified_refute" | "high_conflict" | "insufficient_evidence";
}

export interface CalibratedEvidentialResult {
  raw: EvidentialVerdict;
  calibrated: EvidentialVerdict;
  effectiveDiscounts: Record<string, number>;
}

export function jousselmeDistance(a: BBA, b: BBA): number {
  const dc = a.confirmed - b.confirmed;
  const dr = a.refuted - b.refuted;
  const dt = a.ignorance - b.ignorance;
  const quad = dc * dc + dr * dr + dt * dt + dc * dt + dr * dt;
  return Math.sqrt(Math.max(0, 0.5 * quad));
}

function toRawBBA(item: EvidentialInput): BBA {
  const d = clamp(item.strength * item.reliability, 0, 1);
  return item.polarity === "support"
    ? { confirmed: d, refuted: 0, ignorance: 1 - d }
    : { confirmed: 0, refuted: d, ignorance: 1 - d };
}

function runYagerLoop(items: Array<{ bba: BBA }>, abstentionThreshold: number): EvidentialVerdict {
  let mass: BBA = { confirmed: 0, refuted: 0, ignorance: 1 };
  let cumulativeConflict = 0;
  for (const { bba: next } of items) {
    const conflict = mass.confirmed * next.refuted + mass.refuted * next.confirmed;
    const confirmed =
      mass.confirmed * next.confirmed +
      mass.confirmed * next.ignorance +
      mass.ignorance * next.confirmed;
    const refuted =
      mass.refuted * next.refuted + mass.refuted * next.ignorance + mass.ignorance * next.refuted;
    const ignorance = mass.ignorance * next.ignorance + conflict;
    mass = { confirmed, refuted, ignorance };
    cumulativeConflict = 1 - (1 - cumulativeConflict) * (1 - conflict);
  }

  const label: EvidentialVerdict["label"] =
    cumulativeConflict >= 0.35
      ? "high_conflict"
      : mass.ignorance >= abstentionThreshold
        ? "insufficient_evidence"
        : mass.confirmed >= mass.refuted
          ? "verified_support"
          : "verified_refute";
  return {
    beliefConfirmed: mass.confirmed,
    beliefRefuted: mass.refuted,
    conflict: cumulativeConflict,
    ignorance: mass.ignorance,
    shouldAbstain: label === "insufficient_evidence" || label === "high_conflict",
    label,
  };
}

export function fuseYager(
  inputs: EvidentialInput[],
  abstentionThreshold = 0.55,
): EvidentialVerdict {
  return runYagerLoop(
    inputs.map((item) => ({ bba: toRawBBA(item) })),
    abstentionThreshold,
  );
}

export function fuseYagerCalibrated(
  inputs: EvidentialInput[],
  params: EvidentialCalibrationParams = { eta: 0.35, beta: 0.25 },
  abstentionThreshold = 0.55,
): CalibratedEvidentialResult {
  const m = inputs.length;
  const rawBBAs = inputs.map(toRawBBA);
  const raw = runYagerLoop(
    rawBBAs.map((bba) => ({ bba })),
    abstentionThreshold,
  );
  const lengthFactor = m > 0 ? Math.pow(m, -params.beta) : 1;
  const effectiveDiscounts: Record<string, number> = {};
  const calibratedBBAs = inputs.map((item, index) => {
    let similaritySum = 0;
    for (let other = 0; other < m; other++) {
      if (index === other) continue;
      similaritySum += 1 - jousselmeDistance(rawBBAs[index], rawBBAs[other]);
    }
    const rawReliability = clamp(item.strength * item.reliability, 0, 1);
    const effective = (rawReliability / (1 + params.eta * similaritySum)) * lengthFactor;
    effectiveDiscounts[item.sourceId] = effective;
    return {
      bba:
        item.polarity === "support"
          ? { confirmed: effective, refuted: 0, ignorance: 1 - effective }
          : { confirmed: 0, refuted: effective, ignorance: 1 - effective },
    };
  });
  return {
    raw,
    calibrated: runYagerLoop(calibratedBBAs, abstentionThreshold),
    effectiveDiscounts,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
