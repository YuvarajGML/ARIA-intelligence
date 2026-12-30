import assert from "node:assert/strict";
import test from "node:test";
import { solveQBAF } from "./qbaf.ts";

test("QBAF retains its claim base with no edges", () => {
  const result = solveQBAF({
    claimId: "claim",
    nodes: [{ id: "claim", label: "Claim", kind: "claim", baseScore: 0.7 }],
    edges: [],
  });
  assert.equal(result.strengths.claim, 0.7);
});

test("QBAF support monotonicity and attack muting are correct", () => {
  const evidence = {
    id: "e1",
    label: "Evidence",
    kind: "evidence" as const,
    baseScore: 0.9,
  };
  const base = solveQBAF({
    claimId: "claim",
    nodes: [{ id: "claim", label: "Claim", kind: "claim", baseScore: 0.5 }, evidence],
    edges: [{ from: "e1", to: "claim", polarity: "support" }],
  });
  const stronger = solveQBAF({
    claimId: "claim",
    nodes: [{ id: "claim", label: "Claim", kind: "claim", baseScore: 0.5 }, evidence],
    edges: [{ from: "e1", to: "claim", polarity: "support", weight: 1 }],
  });
  assert.equal(stronger.strengths.claim, base.strengths.claim);

  const attack = solveQBAF({
    claimId: "claim",
    nodes: [{ id: "claim", label: "Claim", kind: "claim", baseScore: 0.5 }, evidence],
    edges: [{ from: "e1", to: "claim", polarity: "attack", weight: 1 }],
  });
  const mutedAttack = solveQBAF({
    claimId: "claim",
    nodes: [
      { id: "claim", label: "Claim", kind: "claim", baseScore: 0.5 },
      { ...evidence, muted: true },
    ],
    edges: [{ from: "e1", to: "claim", polarity: "attack", weight: 1 }],
  });
  assert.ok(mutedAttack.strengths.claim > attack.strengths.claim);

  for (let index = 0; index < 20; index++) {
    const edges = Array.from({ length: 20 }, (_, edgeIndex) => ({
      from: `e${edgeIndex}`,
      to: "claim",
      polarity: "attack" as const,
      weight: 1,
    }));
    const nodes = [
      { id: "claim", label: "Claim", kind: "claim" as const, baseScore: 0.5 },
      ...edges.map((edge) => ({
        id: edge.from,
        label: edge.from,
        kind: "evidence" as const,
        baseScore: 1,
      })),
    ];
    const bounded = solveQBAF({ claimId: "claim", nodes, edges });
    assert.ok(bounded.strengths.claim >= 0);
    assert.ok(bounded.strengths.claim <= 1);
  }
});
