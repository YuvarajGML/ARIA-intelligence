import assert from "node:assert/strict";
import test from "node:test";
import {
  assessConfidence,
  canonicalEvidenceUrl,
  rankEvidence,
  scoreEvidence,
  type EvidenceCandidate,
} from "./evidence-scoring.ts";

const now = Date.UTC(2026, 0, 1);

function candidate(
  id: string,
  url: string,
  title: string,
  snippet: string,
  publishedAt?: string,
): EvidenceCandidate {
  return { id, url, title, snippet, source: new URL(url).hostname, publishedAt };
}

test("scores relevance, authority, and recency deterministically", () => {
  const strong = scoreEvidence(
    candidate(
      "strong",
      "https://www.nature.com/articles/ai-research",
      "Artificial intelligence research advances",
      "New artificial intelligence research findings and evidence.",
      "2 days ago",
    ),
    "artificial intelligence research",
    now,
  );
  const weak = scoreEvidence(
    candidate(
      "weak",
      "https://reddit.com/r/technology/1",
      "A discussion",
      "General opinions from a community.",
      "2 years ago",
    ),
    "artificial intelligence research",
    now,
  );

  assert.equal(strong.scoreBreakdown.authority, 0.9);
  assert.equal(strong.scoreBreakdown.recency, 1);
  assert.ok(strong.score > weak.score);
  assert.equal(
    strong.score,
    scoreEvidence(
      candidate(
        "strong",
        "https://www.nature.com/articles/ai-research",
        "Artificial intelligence research advances",
        "New artificial intelligence research findings and evidence.",
        "2 days ago",
      ),
      "artificial intelligence research",
      now,
    ).score,
  );
});

test("persona source policy elevates preferred publishers and discounts disfavored domains", () => {
  const preferred = scoreEvidence(
    candidate(
      "preferred",
      "https://ieeexplore.ieee.org/paper",
      "Battery storage research",
      "Detailed research evidence.",
    ),
    "battery storage research",
    now,
    "student",
  );
  const disfavored = scoreEvidence(
    candidate(
      "disfavored",
      "https://medium.com/@author/battery",
      "Battery storage research",
      "Detailed research evidence.",
    ),
    "battery storage research",
    now,
    "student",
  );

  assert.equal(preferred.scoreBreakdown.authority, 0.95);
  assert.equal(disfavored.scoreBreakdown.authority, 0.25);
});

test("deduplicates tracking variants and ranks the strongest evidence first", () => {
  const ranked = rankEvidence(
    [
      candidate(
        "first",
        "https://www.reuters.com/technology/ai?utm_source=serper#summary",
        "Artificial intelligence company research update",
        "Research coverage of artificial intelligence.",
        "today",
      ),
      candidate(
        "duplicate",
        "https://www.reuters.com/technology/ai",
        "Artificial intelligence company research update",
        "More detailed research coverage of artificial intelligence.",
        "today",
      ),
      candidate(
        "weak",
        "https://reddit.com/r/technology/1",
        "General discussion",
        "General community discussion.",
        "3 years ago",
      ),
    ],
    "artificial intelligence company research",
    now,
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].url, "https://reuters.com/technology/ai");
  assert.equal(ranked[0].snippet, "More detailed research coverage of artificial intelligence.");
  assert.equal(
    canonicalEvidenceUrl("https://www.example.com/story/?utm_campaign=test#section"),
    "https://example.com/story",
  );
});

test("confidence accounts for quality, distinct sources, coverage, and sparse evidence", () => {
  const evidence = rankEvidence(
    [
      candidate("one", "https://reuters.com/ai", "AI research report", "AI research update."),
      candidate("two", "https://nature.com/ai", "AI research paper", "AI research findings."),
      candidate("three", "https://sec.gov/ai", "AI research filing", "AI research details."),
    ],
    "AI research",
    now,
  );
  const assessment = assessConfidence(evidence, 4, 2, "student");

  assert.equal(assessment.evidenceCount, 3);
  assert.equal(assessment.sourceCount, 3);
  assert.equal(assessment.preferredSourceCount, 1);
  assert.ok(assessment.averageAuthority > 0);
  assert.ok(assessment.averagePersonaFit >= 0);
  assert.equal(assessment.sourceDiversity, 1);
  assert.equal(assessment.queryCoverage, 0.5);
  assert.ok(assessment.score > 0);
  assert.equal(assessConfidence([], 0, 0).score, 0);
});

test("the persona-weighted ensemble changes evidence ordering by research intent", () => {
  const candidates = [
    candidate(
      "student",
      "https://arxiv.org/abs/1234",
      "Acme research paper tutorial study",
      "A student guide explaining the fundamentals and applications.",
      "today",
    ),
    candidate(
      "founder",
      "https://producthunt.com/products/acme",
      "Acme startup product launch and pricing",
      "Customer adoption, market positioning, and competitor analysis.",
      "today",
    ),
    candidate(
      "investor",
      "https://sec.gov/Archives/acme",
      "Acme investor filing revenue and valuation",
      "Financial results, earnings, market risk, and company growth.",
      "today",
    ),
  ];

  assert.equal(rankEvidence(candidates, "Acme", now, { persona: "student" })[0].id, "student");
  assert.equal(rankEvidence(candidates, "Acme", now, { persona: "founder" })[0].id, "founder");
  assert.equal(rankEvidence(candidates, "Acme", now, { persona: "investor" })[0].id, "investor");
});

test("corpus-aware BM25 relevance rewards complete matches and normalizes simple word forms", () => {
  const ranked = rankEvidence(
    [
      candidate(
        "complete",
        "https://nrel.gov/research/recycling",
        "Battery recycling research",
        "Battery recycling recovers lithium and graphite from end-of-life cells.",
        "today",
      ),
      candidate(
        "partial",
        "https://example.com/battery",
        "Battery storage market report",
        "Battery deployments and market growth.",
        "today",
      ),
    ],
    "batteries recycling",
    now,
    { persona: "student" },
  );

  assert.equal(ranked[0].id, "complete");
  assert.ok(ranked[0].scoreBreakdown.relevance > ranked[1].scoreBreakdown.relevance);
});

test("recency decay reflects persona and penalizes implausible future dates", () => {
  const oneYearAgo = new Date(now - 365 * 24 * 60 * 60 * 1000).toISOString();
  const future = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  const article = candidate(
    "article",
    "https://example.com/report",
    "Research report",
    "Detailed report findings.",
    oneYearAgo,
  );
  const futureArticle = { ...article, publishedAt: future };

  assert.equal(scoreEvidence(article, "research", now, "student").scoreBreakdown.recency, 0.8);
  assert.equal(scoreEvidence(article, "research", now, "founder").scoreBreakdown.recency, 0);
  assert.equal(scoreEvidence(article, "research", now, "investor").scoreBreakdown.recency, 0.9);
  assert.equal(scoreEvidence(futureArticle, "research", now).scoreBreakdown.recency, 0.15);
});

test("source diversification limits publisher concentration when alternatives exist", () => {
  const ranked = rankEvidence(
    [
      candidate(
        "wire-1",
        "https://reuters.com/story/1",
        "Battery storage market update",
        "Battery storage market update.",
      ),
      candidate(
        "wire-2",
        "https://reuters.com/story/2",
        "Battery storage market update",
        "Battery storage market update.",
      ),
      candidate(
        "wire-3",
        "https://reuters.com/story/3",
        "Battery storage market update",
        "Battery storage market update.",
      ),
      candidate(
        "wire-4",
        "https://reuters.com/story/4",
        "Battery storage market update",
        "Battery storage market update.",
      ),
      candidate(
        "other-1",
        "https://example.com/story/1",
        "Battery storage market update",
        "Battery storage market update.",
      ),
      candidate(
        "other-2",
        "https://example.com/story/2",
        "Battery storage market update",
        "Battery storage market update.",
      ),
    ],
    "battery storage market",
    now,
  );

  assert.equal(new URL(ranked[0].url).hostname, "reuters.com");
  assert.equal(new URL(ranked[1].url).hostname, "reuters.com");
  assert.equal(new URL(ranked[2].url).hostname, "example.com");
});

test("a validated per-persona feedback model can adjust recommendation scoring", () => {
  const model = {
    persona: "student" as const,
    weights: [4, 0, 0, 0, 0],
    sampleCount: 20,
    positiveCount: 10,
    negativeCount: 10,
    pairwiseAccuracy: 0.8,
    evaluatedPairs: 4,
  };
  const ranked = rankEvidence(
    [
      candidate(
        "topical",
        "https://example.com/research",
        "Battery storage research",
        "Battery storage research evidence and applications.",
        "today",
      ),
      candidate(
        "authoritative",
        "https://sec.gov/filing",
        "Annual financial filing",
        "Company earnings and audited quarterly revenue.",
        "today",
      ),
    ],
    "battery storage research",
    now,
    { persona: "student", feedbackModel: model },
  );
  const personalized = ranked.find((item) => item.id === "topical");

  assert.ok(personalized);
  assert.notEqual(personalized.scoreBreakdown.personalizedFit, undefined);
  assert.ok(personalized.scoreBreakdown.personalizedFit! > 0.5);

  const withActivePairwise = rankEvidence(
    [
      candidate(
        "topical",
        "https://example.com/research",
        "Battery storage research",
        "Battery storage research evidence and applications.",
        "today",
      ),
      candidate(
        "authoritative",
        "https://sec.gov/filing",
        "Annual financial filing",
        "Company earnings and audited quarterly revenue.",
        "today",
      ),
    ],
    "battery storage research",
    now,
    { persona: "student", feedbackModel: model, activePairwiseWeights: [0, 0, 0, 4, 0] },
  );
  const combined = withActivePairwise.find((item) => item.id === "topical");
  assert.ok(combined);
  assert.notEqual(
    combined.scoreBreakdown.personalizedFit,
    personalized.scoreBreakdown.personalizedFit,
  );

  const activeOnly = rankEvidence(
    [
      candidate(
        "active-only",
        "https://example.com/research",
        "Battery storage research",
        "Battery storage research evidence and applications.",
        "today",
      ),
    ],
    "battery storage research",
    now,
    { persona: "student", activePairwiseWeights: [0, 0, 0, 1, 0] },
  );
  assert.notEqual(activeOnly[0].scoreBreakdown.personalizedFit, undefined);
});
