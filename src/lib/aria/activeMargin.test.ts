import assert from "node:assert/strict";
import test from "node:test";
import { pickMostUncertainPair, updatePairwiseWeights } from "./activeMargin.ts";

test("active margin selects the closest pair and an update raises winner preference", () => {
  const pair = pickMostUncertainPair([
    {
      id: "a",
      domain: "a.example",
      title: "A",
      score: 0.61,
      clusterId: "c1",
      features: [0.8, 0.7, 0.6, 0.7, 0.8],
    },
    {
      id: "b",
      domain: "b.example",
      title: "B",
      score: 0.59,
      clusterId: "c2",
      features: [0.6, 0.5, 0.6, 0.5, 0.6],
    },
    {
      id: "c",
      domain: "c.example",
      title: "C",
      score: 0.9,
      clusterId: "c3",
      features: [0.9, 0.9, 0.9, 0.9, 0.9],
    },
  ]);
  assert.ok(pair);
  assert.equal(pair.sourceA.id, "a");
  assert.equal(pair.sourceB.id, "b");

  const weights = [0.1, 0.1, 0.1, 0.1, 0.1];
  const updated = updatePairwiseWeights(weights, pair.sourceA.features, pair.sourceB.features);
  const dot = (left: number[], right: number[]) =>
    left.reduce((total, value, index) => total + value * (right[index] ?? 0), 0);
  const before = dot(
    weights,
    pair.sourceA.features.map((value, index) => value - pair.sourceB.features[index]),
  );
  const after = dot(
    updated,
    pair.sourceA.features.map((value, index) => value - pair.sourceB.features[index]),
  );
  assert.ok(after > before);
});
