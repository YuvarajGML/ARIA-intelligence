import assert from "node:assert/strict";
import test from "node:test";
import {
  computeMaxShapley,
  computeMaxShapleyBootstrap,
  distillPersonaWeightsKL,
} from "./maxShapley.ts";

test("MaxShapley satisfies efficiency, symmetry, and null-player axioms", () => {
  const matrix = {
    sourceIds: ["a", "b", "c"],
    keypoints: [
      {
        id: "k1",
        label: "Shared",
        weight: 1,
        support: { a: 1, b: 1, c: 0 },
      },
    ],
  };
  const result = computeMaxShapley(matrix);
  const sum = result.scores.reduce((total, score) => total + score.rawValue, 0);
  assert.ok(Math.abs(sum - result.totalUtility) < 1e-9);
  const a = result.scores.find((score) => score.sourceId === "a")!;
  const b = result.scores.find((score) => score.sourceId === "b")!;
  const c = result.scores.find((score) => score.sourceId === "c")!;
  assert.equal(a.sharePct, b.sharePct);
  assert.equal(c.rawValue, 0);

  const redundant = computeMaxShapley({
    sourceIds: ["a", "b", "c"],
    keypoints: [
      { id: "k1", label: "Shared", weight: 1, support: { a: 1, b: 1, c: 0 } },
      { id: "k2", label: "Unique", weight: 1, support: { a: 0, b: 0, c: 1 } },
    ],
  });
  assert.equal(redundant.scores.find((item) => item.sourceId === "a")?.rawValue, 0.5);
  assert.equal(redundant.scores.find((item) => item.sourceId === "b")?.rawValue, 0.5);
  assert.equal(redundant.scores.find((item) => item.sourceId === "c")?.rawValue, 1);
});

test("bootstrap exposes near-tied rank instability", () => {
  const result = computeMaxShapleyBootstrap(
    {
      sourceIds: ["a", "b"],
      keypoints: [{ id: "k1", label: "Tie", weight: 1, support: { a: 0.78, b: 0.76 } }],
    },
    500,
    0.08,
    (() => {
      let seed = 123456789;
      return () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 0x100000000;
      };
    })(),
  );
  assert.equal(result.unstablePairs.length, 1);
  for (const interval of Object.values(result.intervals)) {
    assert.ok(interval.p05SharePct <= interval.meanSharePct);
    assert.ok(interval.meanSharePct <= interval.p95SharePct);
  }
});

test("KL distillation moves toward attribution target", () => {
  const features = [
    [0.9, 0.8, 0.7, 0.8, 0.9],
    [0.2, 0.3, 0.2, 0.3, 0.1],
  ];
  const targets = [0.8, 0.2];
  const before = [0.1, 0.1, 0.1, 0.1, 0.1];
  const after = distillPersonaWeightsKL(features, targets, before);

  const softmax = (values: number[]) => {
    const max = Math.max(...values);
    const exps = values.map((value) => Math.exp(value - max));
    const sum = exps.reduce((total, value) => total + value, 0);
    return exps.map((value) => value / sum);
  };
  const kl = (p: number[], q: number[]) =>
    p.reduce((total, value, index) => total + value * Math.log(value / q[index]), 0);
  const p = softmax(targets.map((value) => value / 0.5));
  const beforeQ = softmax(
    features.map((row) => row.reduce((total, value, index) => total + value * before[index], 0)),
  );
  const afterQ = softmax(
    features.map((row) => row.reduce((total, value, index) => total + value * after[index], 0)),
  );
  assert.ok(kl(p, afterQ) < kl(p, beforeQ));
});
