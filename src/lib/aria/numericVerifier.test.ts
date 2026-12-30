import assert from "node:assert/strict";
import test from "node:test";
import { verifyReportNumbers } from "./numericVerifier.ts";

const sources = {
  1: {
    title: "Acme annual filing",
    snippet: "Revenue reached $4.2 billion in 2024",
    url: "https://example.com/filing",
  },
};

test("numeric verifier accepts equivalent values and flags warped figures and years", () => {
  assert.equal(verifyReportNumbers("Revenue hit $4.2B in 2024 [1].", sources).flagged.length, 0);
  assert.equal(verifyReportNumbers("Revenue hit $4.8B in 2024 [1].", sources).flagged.length, 1);
  assert.equal(verifyReportNumbers("Revenue hit $4.2B in 2025 [1].", sources).flagged.length, 1);
});
