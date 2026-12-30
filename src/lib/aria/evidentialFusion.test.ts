import assert from "node:assert/strict";
import test from "node:test";
import { fuseYager, fuseYagerCalibrated, jousselmeDistance } from "./evidentialFusion.ts";

test("Yager fusion separates ignorance, conflict, and abstention", () => {
  const none = fuseYager([]);
  assert.equal(none.ignorance, 1);
  assert.equal(none.conflict, 0);
  assert.equal(none.label, "insufficient_evidence");

  const contradiction = fuseYager([
    { sourceId: "support", polarity: "support", strength: 0.9, reliability: 1 },
    { sourceId: "attack", polarity: "attack", strength: 0.9, reliability: 1 },
  ]);
  assert.ok(Math.abs(contradiction.conflict - 0.81) < 1e-9);
  assert.equal(contradiction.label, "high_conflict");
  assert.equal(contradiction.shouldAbstain, true);
});

test("calibrated fusion damps identical weak supporters and preserves conflict", () => {
  const identical = Array.from({ length: 5 }, (_, index) => ({
    sourceId: `s${index}`,
    polarity: "support" as const,
    strength: 0.5,
    reliability: 1,
  }));
  const raw = fuseYager(identical);
  const calibrated = fuseYagerCalibrated(identical);
  assert.ok(calibrated.calibrated.beliefConfirmed < raw.beliefConfirmed);
  assert.ok(calibrated.calibrated.ignorance > raw.ignorance);

  const support = {
    confirmed: 0.9,
    refuted: 0,
    ignorance: 0.09999999999999998,
  };
  const attack = {
    confirmed: 0,
    refuted: 0.9,
    ignorance: 0.09999999999999998,
  };
  assert.ok(jousselmeDistance(support, attack) > 0.8);
  const opposing = fuseYagerCalibrated([
    { sourceId: "support", polarity: "support", strength: 0.9, reliability: 1 },
    { sourceId: "attack", polarity: "attack", strength: 0.9, reliability: 1 },
  ]);
  assert.ok(opposing.calibrated.conflict > 0);
});
