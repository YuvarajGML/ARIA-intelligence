import assert from "node:assert/strict";
import test from "node:test";
import { createRun, getRun, pushEvent } from "./store.ts";

test("scheduling a retry clears evidence from the previous recommendation pass", () => {
  const runId = `retry-${Math.random().toString(36).slice(2)}`;
  createRun({
    id: runId,
    topic: "battery storage",
    persona: "investor",
    depth: 4,
    channels: [],
    status: "running",
    confidence: 0,
    createdAt: new Date().toISOString(),
    evidenceCount: 0,
    retries: 0,
  });
  pushEvent(runId, {
    type: "evidence.added",
    at: Date.now(),
    evidence: {
      id: "ev-1",
      url: "https://example.com/report",
      title: "Battery storage report",
      snippet: "Evidence from the first search pass.",
      source: "example.com",
      score: 0.8,
      scoreBreakdown: {
        relevance: 0.8,
        authority: 0.8,
        recency: 0.8,
        quality: 0.8,
        personaFit: 0.8,
      },
    },
  });

  pushEvent(runId, { type: "retry.scheduled", at: Date.now(), attempt: 1, reason: "more sources" });

  assert.equal(getRun(runId)?.run.evidenceCount, 0);
});
