import { PERSONAS } from "./personas.ts";
import type { PersonaId } from "./types";
import type { NegativeFrontier } from "./negativeFrontier.ts";

export interface SearchPlanningEvidence {
  url: string;
  title: string;
  snippet: string;
}

export interface SearchOutcome {
  query: string;
  newEvidenceCount: number;
  newDomainCount: number;
}

export interface PlannedSearchQuery {
  query: string;
  expectedInformationGain: number;
  estimatedCost: number;
  rationale: string[];
}

export interface AdaptiveSearchContext {
  evidence: SearchPlanningEvidence[];
  failedChecks: string[];
  retryFocus: string[];
  previousQueries: string[];
  searchOutcomes: SearchOutcome[];
  excludeDomains: string[];
  maxResultsPerQuery: number;
  negativeFrontier?: NegativeFrontier;
}

const PLANNING_STOP_WORDS = new Set([
  "about",
  "after",
  "also",
  "and",
  "are",
  "for",
  "from",
  "how",
  "into",
  "latest",
  "more",
  "news",
  "not",
  "our",
  "the",
  "their",
  "this",
  "through",
  "what",
  "when",
  "where",
  "which",
  "with",
  "your",
  "site",
  "com",
  "org",
  "edu",
  "gov",
  "net",
  "uk",
  "ac",
]);

export function rankAdaptiveQueries(
  topic: string,
  persona: PersonaId,
  refined: boolean,
  context: AdaptiveSearchContext,
): PlannedSearchQuery[] {
  const templates = refined
    ? PERSONAS[persona].searchPlan.refined
    : PERSONAS[persona].searchPlan.initial;
  const topicTerms = planningTerms(topic);
  const evidenceTerms = new Set(
    context.evidence.flatMap((item) => [...planningTerms(`${item.title} ${item.snippet}`)]),
  );
  const existingDomains = new Set(
    context.evidence.map((item) => normalizeDomain(new URL(item.url).hostname)),
  );
  const excludedDomains =
    refined && context.failedChecks.includes("source-diversity")
      ? normalizeDomains(context.excludeDomains).slice(0, 3)
      : [];
  const exclusions = excludedDomains.map((domain) => `-site:${domain}`).join(" ");
  const previous = new Set(context.previousQueries.map(normalizeQuery));
  const previousTerms = new Set(
    context.previousQueries.flatMap((query) => [...queryAngleTerms(query, topicTerms)]),
  );
  const focuses = refined && context.retryFocus.length ? context.retryFocus : [""];
  const fitTerms = planningTerms(PERSONAS[persona].fitTerms.join(" "));
  const failedChecks = new Set(context.failedChecks);
  const candidates: Array<PlannedSearchQuery & { order: number }> = [];
  let order = 0;

  for (const template of templates) {
    const baseQuery = template.replace(/\{topic\}/g, () => topic);
    for (let focusIndex = 0; focusIndex < focuses.length; focusIndex++) {
      const focus = focuses[focusIndex];
      const query = [baseQuery, focus, exclusions].filter(Boolean).join(" ");
      const normalized = normalizeQuery(query);
      if (previous.has(normalized)) continue;

      const angleTerms = queryAngleTerms(`${baseQuery} ${focus}`, topicTerms);
      const evidenceNovelty = 1 - setOverlap(angleTerms, evidenceTerms);
      const queryNovelty = 1 - setOverlap(angleTerms, previousTerms);
      const personaFit = fitTerms.size ? setOverlap(angleTerms, fitTerms) : 0.5;
      const gapPriority = focus ? 1 - (0.35 * focusIndex) / Math.max(1, focuses.length - 1) : 0.7;
      const sourceNovelty = estimateSourceNovelty(
        baseQuery,
        existingDomains,
        failedChecks.has("source-diversity"),
      );
      const historicalYield = estimateHistoricalYield(
        angleTerms,
        context.searchOutcomes,
        topicTerms,
        context.maxResultsPerQuery,
        failedChecks.has("source-diversity"),
      );
      const expectedInformationGain = failedChecks.has("source-diversity")
        ? 0.22 * gapPriority +
          0.24 * evidenceNovelty +
          0.18 * queryNovelty +
          0.12 * personaFit +
          0.12 * historicalYield +
          0.12 * sourceNovelty
        : 0.24 * gapPriority +
          0.27 * evidenceNovelty +
          0.2 * queryNovelty +
          0.14 * personaFit +
          0.15 * historicalYield;
      if (context.negativeFrontier?.shouldSkip(query)) continue;
      const negativePenalty = context.negativeFrontier?.penalty(query) ?? 0;
      const adjustedInformationGain = Math.max(0, expectedInformationGain - negativePenalty);
      const rationale = [
        focus ? `Targets validation gap: ${focus}` : "Targets a persona-specific research angle",
        `${Math.round(evidenceNovelty * 100)}% of its angle terms are absent from collected evidence`,
        context.searchOutcomes.length
          ? `Uses observed yield from ${context.searchOutcomes.length} earlier searches`
          : "Uses evidence coverage and query novelty until search outcomes are available",
        ...(failedChecks.has("source-diversity")
          ? [`Prioritizes publisher variety; excludes ${excludedDomains.length} common domains`]
          : []),
        ...(negativePenalty > 0
          ? [`Penalized by the negative retrieval frontier (${negativePenalty.toFixed(2)})`]
          : []),
      ];

      candidates.push({
        query,
        expectedInformationGain: Number(adjustedInformationGain.toFixed(3)),
        estimatedCost: 1,
        rationale,
        order: order++,
      });
    }
  }

  return candidates
    .sort(
      (left, right) =>
        right.expectedInformationGain / right.estimatedCost -
          left.expectedInformationGain / left.estimatedCost || left.order - right.order,
    )
    .map(({ order: _order, ...candidate }) => candidate);
}

function estimateHistoricalYield(
  queryTerms: Set<string>,
  outcomes: SearchOutcome[],
  topicTerms: Set<string>,
  maxResultsPerQuery: number,
  diversityGap: boolean,
): number {
  const similar = outcomes.flatMap((outcome) => {
    const outcomeTerms = queryAngleTerms(outcome.query, topicTerms);
    const similarity = jaccard(queryTerms, outcomeTerms);
    if (similarity === 0) return [];
    const resultYield = clamp01(outcome.newEvidenceCount / Math.max(1, maxResultsPerQuery));
    const sourceYield = diversityGap ? clamp01(outcome.newDomainCount / 3) : 0;
    return [{ similarity, yield: 0.8 * resultYield + 0.2 * sourceYield }];
  });
  if (!similar.length) return 0.5;
  const similarityTotal = similar.reduce((total, item) => total + item.similarity, 0);
  return similar.reduce((total, item) => total + item.similarity * item.yield, 0) / similarityTotal;
}

function estimateSourceNovelty(
  query: string,
  existingDomains: Set<string>,
  diversityGap: boolean,
): number {
  if (!diversityGap) return 0.5;
  const targetDomains = Array.from(query.matchAll(/\bsite:([a-z0-9.-]+)/gi), (match) =>
    normalizeDomain(match[1]),
  );
  if (!targetDomains.length) return 0.65;
  return (
    targetDomains.filter((domain) => !existingDomains.has(domain)).length / targetDomains.length
  );
}

function queryAngleTerms(query: string, topicTerms: Set<string>): Set<string> {
  return new Set(
    [...planningTerms(query.replace(/-?site:[^\s)]+/gi, " "))].filter(
      (term) => !topicTerms.has(term),
    ),
  );
}

function planningTerms(value: string): Set<string> {
  return new Set(
    (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (term) => term.length > 2 && !PLANNING_STOP_WORDS.has(term),
    ),
  );
}

function setOverlap(expected: Set<string>, actual: Set<string>): number {
  if (!expected.size) return 0;
  let matches = 0;
  for (const term of expected) if (actual.has(term)) matches++;
  return matches / expected.size;
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const term of left) if (right.has(term)) intersection++;
  return intersection / (left.size + right.size - intersection);
}

function normalizeDomains(domains: string[]): string[] {
  return Array.from(
    new Set(domains.map(normalizeDomain).filter((domain) => /^[a-z0-9.-]+$/.test(domain))),
  );
}

function normalizeDomain(domain: string): string {
  return domain
    .toLowerCase()
    .replace(/^www\./, "")
    .trim();
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, " ").toLowerCase();
}
