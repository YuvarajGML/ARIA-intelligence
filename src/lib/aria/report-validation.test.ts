import assert from "node:assert/strict";
import test from "node:test";
import { validateReportDraft } from "./report-validation.ts";

test("report validation accepts persona sections, adequate depth, and valid inline citations", () => {
  const detail = Array.from({ length: 140 }, (_, index) => `finding${index}`).join(" ");
  const report = `# TL;DR
${detail} [1]

## Core concepts
${detail}

## Key sources
${detail}

## Study questions
${detail}

## Sources
[1] Research paper https://example.edu/paper`;
  const result = validateReportDraft(
    `\`\`\`markdown\n${report}\n\`\`\``,
    ["TL;DR", "Core concepts", "Key sources", "Study questions"],
    "student",
    1,
    1,
  );

  assert.equal(result.passed, true);
  assert.deepEqual(result.issues, []);
});

test("report validation detects missing sections and citations outside the evidence set", () => {
  const result = validateReportDraft(
    "# Summary\nOnly a short unsupported report [2].\n\n## Sources\n[2] Unknown",
    ["Thesis", "Market", "Risks"],
    "investor",
    4,
    1,
  );

  assert.equal(result.passed, false);
  assert.ok(result.issues.some((issue) => issue.includes("Missing required section heading")));
  assert.ok(result.issues.some((issue) => issue.includes("unavailable source numbers")));
  assert.ok(result.issues.some((issue) => issue.includes("too short")));
});

test("report length scales with persona and depth and required sections stay ordered", () => {
  const detail = Array.from({ length: 320 }, (_, index) => `finding${index}`).join(" ");
  const adequate = `# Summary\n${detail}\n\n## Sources`;
  const shallow = validateReportDraft(adequate, ["Summary"], "investor", 1, 0);
  const deep = validateReportDraft(adequate, ["Summary"], "investor", 5, 0);
  const reordered = validateReportDraft(
    `# Findings\n${detail}\n\n## Summary\n${detail}\n\n## Sources`,
    ["Summary", "Findings"],
    "founder",
    1,
    0,
  );

  assert.equal(shallow.passed, true);
  assert.ok(deep.issues.some((issue) => issue.includes("too short")));
  assert.ok(reordered.issues.some((issue) => issue.includes("requested order")));
});
