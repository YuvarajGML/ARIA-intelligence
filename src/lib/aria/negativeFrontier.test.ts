import assert from "node:assert/strict";
import test from "node:test";
import { NegativeFrontier } from "./negativeFrontier.ts";

test("negative frontier penalizes similar dead-end queries and skips close duplicates", () => {
  const frontier = new NegativeFrontier();
  frontier.record("best ai tools 2026 listicle", "low_credibility");

  assert.ok(frontier.penalty("top ai tools 2026 listicles") > 0);
  assert.equal(frontier.penalty("ai inference benchmark arxiv 2026"), 0);
  assert.equal(frontier.shouldSkip("best ai tools 2026 listicle"), true);
});
