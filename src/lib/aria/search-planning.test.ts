import assert from "node:assert/strict";
import test from "node:test";
import { PERSONAS } from "./personas.ts";
import { buildSubQueries } from "./search-planning.ts";

test("each persona contract has complete search, evidence, validation, and report requirements", () => {
  for (const persona of Object.values(PERSONAS)) {
    const weightTotal = Object.values(persona.rankingWeights).reduce(
      (sum, weight) => sum + weight,
      0,
    );

    assert.ok(persona.researchQuestion.length > 0);
    assert.ok(persona.searchPlan.initial.length > 0);
    assert.ok(persona.searchPlan.refined.length > 0);
    assert.ok(persona.preferredEvidence.length > 0);
    assert.ok(persona.disfavoredEvidence.length > 0);
    assert.ok(Array.isArray(persona.fitDomains));
    assert.ok(persona.validationChecklist.length > 0);
    assert.ok(persona.sections.length > 0);
    assert.ok(persona.recommendationStyle.length > 0);
    assert.ok(Math.abs(weightTotal - 1) < 0.001);
  }
});

test("depth selects one through five query angles for initial and refined searches", () => {
  for (let depth = 1; depth <= 5; depth++) {
    assert.equal(buildSubQueries("battery storage", depth, false).length, depth);
    assert.equal(buildSubQueries("battery storage", depth, true).length, depth);
  }
});

test("query planning clamps invalid depths safely", () => {
  assert.equal(buildSubQueries("battery storage", 0, false).length, 1);
  assert.equal(buildSubQueries("battery storage", 8, false).length, 5);
  assert.equal(buildSubQueries("battery storage", Number.NaN, false).length, 3);
});

test("each persona searches its own evidence angles and retries target failed checks", () => {
  const studentQueries = buildSubQueries("battery storage", 3, false, "student");
  const founderQueries = buildSubQueries("battery storage", 3, false, "founder");
  const investorQueries = buildSubQueries("battery storage", 3, false, "investor");
  const retryQueries = buildSubQueries("battery storage", 2, true, "investor", [
    "official filings audited financials",
  ]);

  assert.notDeepEqual(studentQueries, founderQueries);
  assert.notDeepEqual(founderQueries, investorQueries);
  assert.match(studentQueries[0], /site:ieee\.org/);
  assert.match(founderQueries[0], /site:ft\.com/);
  assert.match(investorQueries[0], /site:sec\.gov/);
  assert.match(retryQueries[0], /official filings audited financials/);
  assert.ok(retryQueries.every((query) => query.includes("battery storage")));
  assert.ok(retryQueries.every((query) => !query.includes("{topic}")));
});
