import assert from "node:assert/strict";
import test from "node:test";
import { PERSONAS } from "./personas.ts";
import { rankAdaptiveQueries } from "./search-planning.ts";
import { scoreEvidence } from "./evidence-scoring.ts";
import { getRecommendationPolicy } from "./recommendation-policy.ts";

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

test("three research personas use disjoint domain lists and distinct authority floors", () => {
  const personas = [PERSONAS.student, PERSONAS.founder, PERSONAS.investor];
  for (const field of ["preferredDomains", "disfavoredDomains", "fitDomains"] as const) {
    const sets = personas.map(
      (persona) =>
        new Set(field === "fitDomains" ? persona.fitDomains : persona.sourceQualityPolicy[field]),
    );
    for (let left = 0; left < sets.length; left++) {
      for (let right = left + 1; right < sets.length; right++) {
        assert.equal(
          [...sets[left]].filter((domain) => sets[right].has(domain)).length,
          0,
          `${field} overlap between ${personas[left].id} and ${personas[right].id}`,
        );
      }
    }
  }
  assert.ok(PERSONAS.student.fitDomains.length > 0);
  assert.ok(PERSONAS.founder.fitDomains.length > 0);
  assert.ok(PERSONAS.investor.fitDomains.length > 0);
  assert.ok(
    PERSONAS.founder.sourceQualityPolicy.minimumAuthority <
      PERSONAS.student.sourceQualityPolicy.minimumAuthority,
  );
  assert.ok(
    PERSONAS.student.sourceQualityPolicy.minimumAuthority <
      PERSONAS.investor.sourceQualityPolicy.minimumAuthority,
  );
  assert.ok(
    PERSONAS.founder.sourceQualityPolicy.minimumEvidenceScore <
      PERSONAS.student.sourceQualityPolicy.minimumEvidenceScore,
  );
  assert.ok(
    PERSONAS.student.sourceQualityPolicy.minimumEvidenceScore <
      PERSONAS.investor.sourceQualityPolicy.minimumEvidenceScore,
  );
});

test("founder operator domains meet configured authority and evidence floors", () => {
  const policy = getRecommendationPolicy("founder", 3);
  const domains = [
    "news.ycombinator.com",
    "g2.com",
    "capterra.com",
    "producthunt.com",
    "trustradius.com",
  ];
  for (const domain of domains) {
    const scored = scoreEvidence(
      {
        id: domain,
        url: `https://${domain}/review`,
        title: "Customer pricing complaints and switching experience",
        snippet:
          "Customers report switching costs, product gaps, paid plan changes, support quality, adoption trends, and reasons for evaluating alternatives.",
        source: "web",
        publishedAt: new Date().toISOString(),
      },
      "customer pricing complaints and switching",
      Date.now(),
      "founder",
    );
    assert.ok(
      scored.scoreBreakdown.authority >= policy.minimumAuthority,
      `${domain} authority ${scored.scoreBreakdown.authority} fell below ${policy.minimumAuthority}`,
    );
    assert.ok(
      scored.score >= policy.minimumQuality,
      `${domain} evidence score ${scored.score} fell below ${policy.minimumQuality}`,
    );
  }
});

test("persona-disfavored domains receive a soft authority penalty, not hard exclusion", () => {
  const scored = scoreEvidence(
    {
      id: "noise",
      url: "https://prnewswire.com/release",
      title: "Customer pricing launch announcement",
      snippet: "A company announcement about pricing, product launch, customers, and adoption.",
      source: "web",
    },
    "customer pricing product launch",
    Date.now(),
    "founder",
  );
  assert.equal(scored.scoreBreakdown.authority, 0.25);
  assert.ok(scored.score >= 0);
});

test("adaptive query candidates follow the selected persona's research contract", () => {
  const studentQueries = rankAdaptiveQueries("battery storage", "student", false, emptyContext);
  const founderQueries = rankAdaptiveQueries("battery storage", "founder", false, emptyContext);
  const investorQueries = rankAdaptiveQueries("battery storage", "investor", false, emptyContext);

  assert.notDeepEqual(studentQueries, founderQueries);
  assert.notDeepEqual(founderQueries, investorQueries);
  assert.ok(studentQueries.some((item) => /site:ieee\.org/.test(item.query)));
  assert.ok(founderQueries.some((item) => /site:g2\.com/.test(item.query)));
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
