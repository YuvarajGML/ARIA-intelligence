import assert from "node:assert/strict";
import test from "node:test";
import {
  getRecommendationPolicy,
  getRetryFocus,
  validateRecommendations,
} from "./recommendation-policy.ts";

test("evidence targets and retry budgets scale with persona and depth", () => {
  const quickFounder = getRecommendationPolicy("founder", 1);
  const deepFounder = getRecommendationPolicy("founder", 5);
  const quickInvestor = getRecommendationPolicy("investor", 1);

  assert.equal(quickFounder.targetEvidence, 4);
  assert.equal(deepFounder.targetEvidence, 8);
  assert.equal(quickFounder.maximumAttempts, 2);
  assert.equal(deepFounder.maximumAttempts, 3);
  assert.ok(quickInvestor.targetEvidence > quickFounder.targetEvidence);
});

test("failed validation emits focused, actionable retry gaps", () => {
  const policy = getRecommendationPolicy("investor", 5);
  const result = validateRecommendations(
    {
      score: 0.4,
      averageQuality: 0.3,
      averageAuthority: 0.2,
      averagePersonaFit: 0.1,
      sourceDiversity: 0.2,
      queryCoverage: 0.25,
      evidenceCount: 2,
      sourceCount: 1,
      preferredSourceCount: 0,
    },
    policy,
  );
  const focus = getRetryFocus(result.failedChecks);

  assert.equal(result.passed, false);
  assert.ok(result.failedChecks.includes("evidence"));
  assert.ok(result.failedChecks.includes("source-diversity"));
  assert.ok(result.failedChecks.includes("preferred-sources"));
  assert.ok(result.failedChecks.includes("authority"));
  assert.ok(result.failedChecks.includes("persona-fit"));
  assert.ok(focus.some((item) => item.includes("primary sources")));
  assert.ok(focus.some((item) => item.includes("different publishers")));
});

test("validation accepts evidence that satisfies persona-specific requirements", () => {
  const policy = getRecommendationPolicy("student", 2);
  const result = validateRecommendations(
    {
      score: 0.8,
      averageQuality: 0.7,
      averageAuthority: 0.8,
      averagePersonaFit: 0.5,
      sourceDiversity: 0.8,
      queryCoverage: 1,
      evidenceCount: policy.targetEvidence,
      sourceCount: 4,
      preferredSourceCount: 2,
    },
    policy,
  );

  assert.equal(result.passed, true);
  assert.deepEqual(result.failedChecks, []);
});
