import assert from "node:assert/strict";
import test from "node:test";
import { PERSONAS } from "./personas.ts";
import { rankAdaptiveQueries } from "./search-planning.ts";

const emptyContext = {
  evidence: [],
  failedChecks: [],
  retryFocus: [],
  previousQueries: [],
  searchOutcomes: [],
  excludeDomains: [],
  maxResultsPerQuery: 10,
};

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

test("adaptive query candidates follow the selected persona's research contract", () => {
  const studentQueries = rankAdaptiveQueries("battery storage", "student", false, emptyContext);
  const founderQueries = rankAdaptiveQueries("battery storage", "founder", false, emptyContext);
  const investorQueries = rankAdaptiveQueries("battery storage", "investor", false, emptyContext);

  assert.notDeepEqual(studentQueries, founderQueries);
  assert.notDeepEqual(founderQueries, investorQueries);
  assert.ok(studentQueries.some((item) => /site:ieee\.org/.test(item.query)));
  assert.ok(founderQueries.some((item) => /site:ft\.com/.test(item.query)));
  assert.ok(investorQueries.some((item) => /site:sec\.gov/.test(item.query)));
  assert.ok(studentQueries.every((item) => item.query.includes("battery storage")));
  assert.ok(studentQueries.every((item) => !item.query.includes("{topic}")));
});

test("adaptive planning reduces estimated gain for covered or low-yield research angles", () => {
  const initialRanking = rankAdaptiveQueries("battery storage", "student", false, emptyContext);
  const candidate = initialRanking[1];
  assert.ok(candidate);

  const coveredRanking = rankAdaptiveQueries("battery storage", "student", false, {
    ...emptyContext,
    evidence: [
      {
        url: "https://research.example.org/paper",
        title: candidate.query.replace(/battery storage/g, ""),
        snippet: "",
      },
    ],
  });
  const coveredCandidate = coveredRanking.find((item) => item.query === candidate.query);
  assert.ok(coveredCandidate);
  assert.ok(coveredCandidate.expectedInformationGain < candidate.expectedInformationGain);

  const lowYieldRanking = rankAdaptiveQueries("battery storage", "student", false, {
    ...emptyContext,
    searchOutcomes: [{ query: candidate.query, newEvidenceCount: 0, newDomainCount: 0 }],
  });
  const lowYieldCandidate = lowYieldRanking.find((item) => item.query === candidate.query);
  assert.ok(lowYieldCandidate);
  assert.ok(lowYieldCandidate.expectedInformationGain < candidate.expectedInformationGain);
});

test("adaptive retry planning explains gaps, enforces diversity, and avoids prior searches", () => {
  const context = {
    evidence: [
      {
        url: "https://www.sec.gov/filing",
        title: "Battery storage annual filing",
        snippet: "Company financial results and risks",
      },
    ],
    failedChecks: ["source-diversity", "authority"],
    retryFocus: ["independent market data", "authoritative primary sources"],
    previousQueries: ["battery storage repeated query"],
    searchOutcomes: [],
    excludeDomains: ["www.sec.gov", "invalid domain"],
    maxResultsPerQuery: 10,
  };
  const ranked = rankAdaptiveQueries("battery storage", "investor", true, context);

  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((item) => !context.previousQueries.includes(item.query)));
  assert.ok(ranked.every((item) => item.query.includes("-site:sec.gov")));
  assert.ok(ranked.every((item) => !item.query.includes("invalid domain")));
  assert.ok(ranked[0].rationale.some((reason) => reason.includes("Targets validation gap")));
  assert.ok(ranked[0].rationale.some((reason) => reason.includes("publisher variety")));
  assert.equal(ranked[0].estimatedCost, 1);
  assert.ok(ranked[0].expectedInformationGain >= 0);
  assert.ok(ranked[0].expectedInformationGain <= 1);
});
