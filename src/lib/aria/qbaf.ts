export type ArgumentPolarity = "support" | "attack";

export interface QBAFNode {
  id: string;
  label: string;
  kind: "claim" | "evidence";
  baseScore: number;
  domain?: string;
  url?: string;
  muted?: boolean;
}

export interface QBAFEdge {
  from: string;
  to: string;
  polarity: ArgumentPolarity;
  weight?: number;
}

export interface QBAFGraph {
  claimId: string;
  nodes: QBAFNode[];
  edges: QBAFEdge[];
}

export interface QBAFResult {
  claimId: string;
  strengths: Record<string, number>;
  verdict: "accepted" | "contested" | "rejected";
  strongestSupport?: { nodeId: string; label: string; strength: number };
  strongestAttack?: { nodeId: string; label: string; strength: number };
  explanation: string;
}

export function solveQBAF(graph: QBAFGraph, maxIter = 25, tol = 1e-5): QBAFResult {
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]));
  const strengths: Record<string, number> = {};
  for (const node of graph.nodes) {
    strengths[node.id] = node.muted ? 0 : clamp(node.baseScore, 0, 1);
  }

  for (let iteration = 0; iteration < maxIter; iteration++) {
    let maxDelta = 0;
    const next: Record<string, number> = { ...strengths };
    for (const node of graph.nodes) {
      if (node.muted) {
        next[node.id] = 0;
        continue;
      }
      let energy = 0;
      for (const edge of graph.edges) {
        if (edge.to !== node.id) continue;
        const source = nodeMap.get(edge.from);
        if (!source || source.muted) continue;
        const weight = clamp(edge.weight ?? 1, 0, 1);
        energy += (edge.polarity === "support" ? 1 : -1) * weight * (strengths[edge.from] ?? 0);
      }
      const base = clamp(node.baseScore, 0, 1);
      const damp = (energy * energy) / (1 + energy * energy);
      const updated = energy >= 0 ? base + (1 - base) * damp : base - base * damp;
      next[node.id] = clamp(updated, 0, 1);
      maxDelta = Math.max(maxDelta, Math.abs(next[node.id] - strengths[node.id]));
    }
    Object.assign(strengths, next);
    if (maxDelta < tol) break;
  }

  const claimStrength = strengths[graph.claimId] ?? 0.5;
  const verdict =
    claimStrength >= 0.62 ? "accepted" : claimStrength <= 0.38 ? "rejected" : "contested";

  let strongestSupport: QBAFResult["strongestSupport"];
  let strongestAttack: QBAFResult["strongestAttack"];
  for (const edge of graph.edges) {
    if (edge.to !== graph.claimId) continue;
    const source = nodeMap.get(edge.from);
    if (!source || source.muted) continue;
    const strength = strengths[source.id] ?? 0;
    if (
      edge.polarity === "support" &&
      (!strongestSupport || strength > strongestSupport.strength)
    ) {
      strongestSupport = { nodeId: source.id, label: source.label, strength };
    }
    if (edge.polarity === "attack" && (!strongestAttack || strength > strongestAttack.strength)) {
      strongestAttack = { nodeId: source.id, label: source.label, strength };
    }
  }

  const supportText = strongestSupport
    ? `"${strongestSupport.label}" (${strongestSupport.strength.toFixed(2)})`
    : "none";
  const attackText = strongestAttack
    ? `"${strongestAttack.label}" (${strongestAttack.strength.toFixed(2)})`
    : "none";
  return {
    claimId: graph.claimId,
    strengths,
    verdict,
    strongestSupport,
    strongestAttack,
    explanation: `Claim ${verdict} (${claimStrength.toFixed(2)}) - strongest support: ${supportText}; strongest attack: ${attackText}.`,
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
