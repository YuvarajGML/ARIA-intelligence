import assert from "node:assert/strict";
import test from "node:test";
import { applyNumericSentenceRepairs, verifyReportNumbers } from "./numericVerifier.ts";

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

test("numeric repair changes only explicitly flagged sentences", () => {
  const report = "Revenue hit $4.8B in 2024 [1]. Unrelated text stays as written.";
  const flagged = verifyReportNumbers(report, {
    ...sources,
    1: { ...sources[1], snippet: "Revenue reached $4.2 billion in 2024" },
  }).flagged;
  const applied = applyNumericSentenceRepairs(
    report,
    JSON.stringify({
      repairs: [
        {
          sentence: flagged[0].sentence,
          replacement: "Revenue hit $4.2B in 2024 [1].",
        },
      ],
    }),
    flagged,
  );
  assert.equal(applied.report, "Revenue hit $4.2B in 2024 [1]. Unrelated text stays as written.");
  assert.equal(applied.error, undefined);
});

test("numeric repair rejects changes to unflagged report text", () => {
  const report = "Revenue hit $4.8B in 2024 [1].";
  const flagged = verifyReportNumbers(report, {
    ...sources,
    1: { ...sources[1], snippet: "Revenue reached $4.2 billion in 2024" },
  }).flagged;
  const applied = applyNumericSentenceRepairs(
    report,
    JSON.stringify({
      repairs: [{ sentence: "Unrelated sentence [1].", replacement: "Changed." }],
    }),
    flagged,
  );
  assert.equal(applied.report, report);
  assert.match(applied.error ?? "", /did not match a flagged sentence/);
});
