import type { Evidence, PersonaId } from "./types";
import {
  combinePairwiseWeights,
  normalizeFeedbackModel,
  predictFeedbackScoreFromWeights,
  type RankingFeatureVector,
} from "./feedback-ranker.ts";
import type { FeedbackRankingModel } from "./types";
import { PERSONAS } from "./personas.ts";
import { clusterEchoSources } from "./echoCluster.ts";

export type EvidenceCandidate = Omit<Evidence, "score" | "scoreBreakdown">;

const EXPERTS = ["retrieval", "credibility", "freshness", "quality", "personaFit"] as const;
const RRF_CONSTANT = 60;
const RRF_BLEND = 0.25;
const MAX_SAME_SOURCE_BEFORE_DIVERSITY = 2;

type ExpertName = (typeof EXPERTS)[number];
type ExpertScores = Record<ExpertName, number>;

interface RankContext {
  documentCount: number;
  documentFrequency: Map<string, number>;
  averageLength: number;
}

interface ScoredEvidence {
  evidence: Evidence;
  experts: ExpertScores;
}

const STOP_WORDS = new Set([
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
]);

const AUTHORITATIVE_DOMAINS = [
  "acm.org",
  "apnews.com",
  "arxiv.org",
  "bbc.com",
  "bloomberg.com",
  "cnbc.com",
  "economist.com",
  "ft.com",
  "fortune.com",
  "ieee.org",
  "nature.com",
  "nytimes.com",
  "reuters.com",
  "science.org",
  "sec.gov",
  "who.int",
  "wsj.com",
];

const USER_GENERATED_DOMAINS = [
  "facebook.com",
  "linkedin.com",
  "medium.com",
  "quora.com",
  "reddit.com",
  "x.com",
];

const TRACKING_PARAMETERS = /^(utm_.+|gclid|fbclid|mc_cid|mc_eid)$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

export function canonicalEvidenceUrl(value: string): string {
  const url = new URL(value);
  url.hash = "";
  url.hostname = url.hostname.replace(/^www\./i, "");
  for (const parameter of Array.from(url.searchParams.keys())) {
    if (TRACKING_PARAMETERS.test(parameter)) url.searchParams.delete(parameter);
  }
  url.searchParams.sort();
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.toString();
}

export function rankEvidence(
  candidates: EvidenceCandidate[],
  topic: string,
  now = Date.now(),
  options: {
    persona?: PersonaId;
    feedbackModel?: FeedbackRankingModel;
    activePairwiseWeights?: number[];
  } = {},
): Evidence[] {
  const unique = new Map<string, EvidenceCandidate>();
  for (const candidate of candidates) {
    const url = canonicalEvidenceUrl(candidate.url);
    const current = unique.get(url);
    if (!current) {
      unique.set(url, { ...candidate, url });
    } else {
      const preferred =
        informationCompleteness(candidate) > informationCompleteness(current) ? candidate : current;
      unique.set(url, {
        ...preferred,
        id: current.id,
        url,
        title: candidate.title.length > current.title.length ? candidate.title : current.title,
        snippet:
          candidate.snippet.length > current.snippet.length ? candidate.snippet : current.snippet,
        publishedAt: candidate.publishedAt ?? current.publishedAt,
      });
    }
  }

  const persona = options.persona ?? "custom";
  const feedbackModel = normalizeFeedbackModel(options.feedbackModel, persona);
  const activePairwiseWeights = options.activePairwiseWeights;
  const uniqueCandidates = Array.from(unique.values());
  const context = getRankContext(uniqueCandidates);
  const scored = uniqueCandidates.map((candidate) =>
    scoreEvidenceSignals(
      candidate,
      topic,
      now,
      persona,
      context,
      feedbackModel,
      activePairwiseWeights,
    ),
  );
  const echoClusters = clusterEchoSources(scored.map((item) => item.evidence));
  const echoById = new Map(echoClusters.map((cluster) => [cluster.evidenceId, cluster]));
  for (const item of scored) {
    const cluster = echoById.get(item.evidence.id);
    if (cluster) {
      item.evidence.clusterId = cluster.clusterId;
      item.evidence.clusterSize = cluster.clusterSize;
      item.evidence.isClusterRoot = cluster.isClusterRoot;
      item.evidence.attributedOrigin = cluster.attributedOrigin;
      item.evidence.independentWeight = cluster.independentWeight;
    }
  }
  const fusedScores = applyReciprocalRankFusion(scored, persona, echoById);
  const remaining = scored.map(({ evidence }) => evidence);
  const ranked: Evidence[] = [];
  const sourceCounts = new Map<string, number>();

  while (remaining.length > 0) {
    const underrepresented = remaining.filter(
      (item) => (sourceCounts.get(getDomain(item.url)) ?? 0) < MAX_SAME_SOURCE_BEFORE_DIVERSITY,
    );
    const pool = underrepresented.length ? underrepresented : remaining;
    pool.sort((a, b) => {
      const sourceA = getDomain(a.url);
      const sourceB = getDomain(b.url);
      const adjustedA =
        (1 - RRF_BLEND) * a.score +
        RRF_BLEND * (fusedScores.get(a.url) ?? 0) -
        Math.min(0.16, (sourceCounts.get(sourceA) ?? 0) * 0.08);
      const adjustedB =
        (1 - RRF_BLEND) * b.score +
        RRF_BLEND * (fusedScores.get(b.url) ?? 0) -
        Math.min(0.16, (sourceCounts.get(sourceB) ?? 0) * 0.08);
      return adjustedB - adjustedA || b.score - a.score || a.url.localeCompare(b.url);
    });
    const [next] = pool;
    remaining.splice(remaining.indexOf(next), 1);
    ranked.push(next);
    const source = getDomain(next.url);
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
  }

  return ranked;
}

export function scoreEvidence(
  candidate: EvidenceCandidate,
  topic: string,
  now = Date.now(),
  persona: PersonaId = "custom",
): Evidence {
  return scoreEvidenceSignals(candidate, topic, now, persona).evidence;
}

function scoreEvidenceSignals(
  candidate: EvidenceCandidate,
  topic: string,
  now: number,
  persona: PersonaId,
  context?: RankContext,
  feedbackModel?: FeedbackRankingModel,
  activePairwiseWeights?: number[],
): ScoredEvidence {
  const topicTerms = tokenize(topic);
  const titleTokenList = tokenizeList(candidate.title);
  const snippetTokenList = tokenizeList(candidate.snippet);
  const titleTerms = new Set(titleTokenList);
  const snippetTerms = new Set(snippetTokenList);
  const documentTerms = new Set([...titleTerms, ...snippetTerms]);
  const relevance = scoreBm25(topic, topicTerms, titleTokenList, snippetTokenList, context);
  const authority = getAuthorityScore(candidate.url, persona);
  const recency = getRecencyScore(candidate.publishedAt, now, persona);
  const quality = getInformationQuality(candidate, documentTerms.size);
  const personaFit = getPersonaFit(candidate, documentTerms, persona);
  const primarySource = isPrimarySource(candidate.url);
  const featureVector: RankingFeatureVector = [relevance, authority, recency, quality, personaFit];
  const personalizedWeights = combinePairwiseWeights(feedbackModel?.weights, activePairwiseWeights);
  const personalizedFit = personalizedWeights
    ? predictFeedbackScoreFromWeights(personalizedWeights, featureVector)
    : undefined;
  const personalizationWeight = personalizedWeights
    ? Math.min(0.3, 0.12 + Math.max(0, (feedbackModel?.sampleCount ?? 0) - 6) * 0.005)
    : 0;
  const baselinePersonaFit = 0.7 * personaFit + 0.3 * relevance;
  const experts = {
    retrieval: relevance,
    credibility: 0.75 * authority + 0.25 * primarySource,
    freshness: recency,
    quality,
    personaFit: personalizedFit
      ? (1 - personalizationWeight) * baselinePersonaFit + personalizationWeight * personalizedFit
      : baselinePersonaFit,
  };
  const weights = PERSONAS[persona].rankingWeights;
  const baseScore =
    weights.retrieval * experts.retrieval +
    weights.credibility * experts.credibility +
    weights.freshness * experts.freshness +
    weights.quality * experts.quality +
    weights.personaFit * baselinePersonaFit;
  const score = personalizedFit
    ? (1 - personalizationWeight) * baseScore + personalizationWeight * personalizedFit
    : baseScore;

  return {
    experts,
    evidence: {
      ...candidate,
      score: round(score),
      scoreBreakdown: {
        relevance: round(relevance),
        authority: round(authority),
        recency: round(recency),
        quality: round(quality),
        personaFit: round(personaFit),
        ...(personalizedFit !== undefined ? { personalizedFit: round(personalizedFit) } : {}),
      },
    },
  };
}

export function assessConfidence(
  evidence: Evidence[],
  totalQueries: number,
  queriesWithResults: number,
  persona: PersonaId = "custom",
) {
  if (!evidence.length) {
    return {
      score: 0,
      averageQuality: 0,
      averageAuthority: 0,
      averagePersonaFit: 0,
      sourceDiversity: 0,
      queryCoverage: 0,
      evidenceCount: 0,
      sourceCount: 0,
      preferredSourceCount: 0,
    };
  }

  const averageQuality = evidence.reduce((total, item) => total + item.score, 0) / evidence.length;
  const averageAuthority =
    evidence.reduce((total, item) => total + item.scoreBreakdown.authority, 0) / evidence.length;
  const averagePersonaFit =
    evidence.reduce((total, item) => total + item.scoreBreakdown.personaFit, 0) / evidence.length;
  const preferredDomains = PERSONAS[persona].sourceQualityPolicy.preferredDomains;
  const preferredSourceCount = evidence.filter((item) =>
    matchesDomain(new URL(item.url).hostname.toLowerCase(), preferredDomains),
  ).length;
  const sources = new Set(evidence.map((item) => new URL(item.url).hostname.replace(/^www\./, "")));
  const sourceDiversity = Math.min(1, sources.size / Math.min(5, evidence.length));
  const queryCoverage =
    totalQueries > 0 ? Math.min(1, Math.max(0, queriesWithResults / totalQueries)) : 0;
  const evidenceCoverage = Math.min(1, evidence.length / 5);
  const score =
    0.55 * averageQuality + 0.2 * sourceDiversity + 0.15 * queryCoverage + 0.1 * evidenceCoverage;

  return {
    score: round(score),
    averageQuality: round(averageQuality),
    averageAuthority: round(averageAuthority),
    averagePersonaFit: round(averagePersonaFit),
    sourceDiversity: round(sourceDiversity),
    queryCoverage: round(queryCoverage),
    evidenceCount: evidence.length,
    sourceCount: sources.size,
    preferredSourceCount,
  };
}

function tokenize(value: string): Set<string> {
  return new Set(
    (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .map(normalizeTerm)
      .filter((term) => term.length > 2 && !STOP_WORDS.has(term)),
  );
}

function normalizeTerm(value: string): string {
  if (value.length > 5 && value.endsWith("ies")) return `${value.slice(0, -3)}y`;
  if (value.length > 5 && value.endsWith("ing")) {
    const stem = value.slice(0, -3);
    return stem.length > 2 && stem.at(-1) === stem.at(-2) ? stem.slice(0, -1) : stem;
  }
  if (value.length > 4 && value.endsWith("ed")) return value.slice(0, -2);
  if (value.length > 4 && value.endsWith("es")) return value.slice(0, -2);
  if (value.length > 3 && value.endsWith("s")) return value.slice(0, -1);
  return value;
}

function overlap(expected: Set<string>, actual: Set<string>): number {
  let matches = 0;
  for (const term of expected) if (actual.has(term)) matches++;
  return matches / expected.size;
}

function getRankContext(candidates: EvidenceCandidate[]): RankContext {
  const documentFrequency = new Map<string, number>();
  let totalLength = 0;
  for (const candidate of candidates) {
    const title = tokenizeList(candidate.title);
    const snippet = tokenizeList(candidate.snippet);
    const terms = new Set([...title, ...snippet]);
    totalLength += title.length * 2.2 + snippet.length;
    for (const term of terms) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }
  return {
    documentCount: candidates.length,
    documentFrequency,
    averageLength: candidates.length ? totalLength / candidates.length : 1,
  };
}

function scoreBm25(
  topic: string,
  queryTerms: Set<string>,
  titleTokens: string[],
  snippetTokens: string[],
  context?: RankContext,
): number {
  if (!queryTerms.size) return 0.5;
  const fallbackContext =
    context ??
    ({
      documentCount: 1,
      documentFrequency: new Map([...queryTerms].map((term) => [term, 1])),
      averageLength: Math.max(1, titleTokens.length * 2.2 + snippetTokens.length),
    } satisfies RankContext);
  const titleCounts = countTerms(titleTokens);
  const bodyCounts = countTerms(snippetTokens);
  const averageLength = Math.max(1, fallbackContext.averageLength);
  const documentLength = titleTokens.length * 2.2 + snippetTokens.length;
  let score = 0;
  let maximum = 0;

  for (const term of queryTerms) {
    const documentFrequency = fallbackContext.documentFrequency.get(term) ?? 0;
    const inverseFrequency = Math.log(
      1 + (fallbackContext.documentCount - documentFrequency + 0.5) / (documentFrequency + 0.5),
    );
    const titleFrequency = titleCounts.get(term) ?? 0;
    const bodyFrequency = bodyCounts.get(term) ?? 0;
    const frequency = titleFrequency * 2.2 + bodyFrequency;
    const normalizedFrequency =
      (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * (documentLength / averageLength)));
    score += inverseFrequency * normalizedFrequency;
    maximum += inverseFrequency * 2.2;
  }

  const bm25 = maximum > 0 ? score / maximum : 0;
  const titleTermSet = new Set(titleTokens);
  const documentTerms = new Set([...titleTermSet, ...snippetTokens]);
  const coverage = overlap(queryTerms, documentTerms);
  const titleCoverage = overlap(queryTerms, titleTermSet);
  const queryPhrase = tokenizeList(topic).join(" ");
  const phraseMatch = queryPhrase.length > 3 && titleTokens.join(" ").includes(queryPhrase);
  return Math.min(1, 0.65 * bm25 + 0.2 * coverage + 0.1 * titleCoverage + (phraseMatch ? 0.05 : 0));
}

function tokenizeList(value: string): string[] {
  return (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(normalizeTerm)
    .filter((term) => term.length > 2 && !STOP_WORDS.has(term));
}

function countTerms(terms: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1);
  return counts;
}

function applyReciprocalRankFusion(
  scored: ScoredEvidence[],
  persona: PersonaId,
  echoById?: Map<string, import("./echoCluster").EvidenceClusterResult>,
): Map<string, number> {
  if (!scored.length) return new Map();
  const weights = PERSONAS[persona].rankingWeights;
  const fusedScores = new Map(scored.map((item) => [item.evidence.url, 0]));
  let idealScore = 0;

  for (const expert of EXPERTS) {
    const weight = weights[expert];
    idealScore += weight / (RRF_CONSTANT + 1);
    const consensusItems = [...scored].filter(
      (item) => (echoById?.get(item.evidence.id)?.independentWeight ?? 1) > 0,
    );
    const ordered = consensusItems.sort(
      (a, b) =>
        b.experts[expert] - a.experts[expert] || a.evidence.url.localeCompare(b.evidence.url),
    );
    let start = 0;
    while (start < ordered.length) {
      let end = start + 1;
      while (
        end < ordered.length &&
        ordered[end].experts[expert] === ordered[start].experts[expert]
      ) {
        end++;
      }
      const averageRank = (start + 1 + end) / 2;
      for (let index = start; index < end; index++) {
        const item = ordered[index];
        const fused = fusedScores.get(item.evidence.url) ?? 0;
        fusedScores.set(item.evidence.url, fused + weight / (RRF_CONSTANT + averageRank));
      }
      start = end;
    }
  }

  if (!idealScore) return new Map();
  for (const [url, score] of fusedScores) {
    fusedScores.set(url, score / idealScore);
  }
  return fusedScores;
}

function informationCompleteness(candidate: EvidenceCandidate): number {
  return (
    Math.min(1, candidate.title.trim().length / 70) +
    Math.min(1, candidate.snippet.trim().length / 240) +
    (candidate.publishedAt ? 0.25 : 0)
  );
}

function getInformationQuality(candidate: EvidenceCandidate, uniqueTermCount: number): number {
  const wordCount = `${candidate.title} ${candidate.snippet}`.trim().split(/\s+/).length;
  const detail = Math.min(1, uniqueTermCount / 24);
  const hasSpecificData = /\b\d+(?:[.,]\d+)?%?\b|[$€£]\s?\d/i.test(
    `${candidate.title} ${candidate.snippet}`,
  );
  const hasPublicationDate = Boolean(candidate.publishedAt);
  const specificity = (hasSpecificData ? 0.55 : 0) + (hasPublicationDate ? 0.2 : 0);
  const primarySource = isPrimarySource(candidate.url);
  return Math.min(
    1,
    0.45 * Math.min(1, wordCount / 35) + 0.25 * detail + 0.15 * specificity + 0.15 * primarySource,
  );
}

function getPersonaFit(
  candidate: EvidenceCandidate,
  documentTerms: Set<string>,
  persona: PersonaId,
): number {
  if (persona === "custom") return 0.5;
  const definition = PERSONAS[persona];
  const expectedTerms = tokenize(definition.fitTerms.join(" "));
  const contentFit = overlap(expectedTerms, documentTerms);
  const host = new URL(candidate.url).hostname.toLowerCase();
  const domainFit =
    matchesDomain(host, definition.sourceQualityPolicy.preferredDomains) ||
    matchesDomain(host, definition.fitDomains)
      ? 1
      : 0;
  return Math.min(1, 0.75 * contentFit + 0.25 * domainFit);
}

function isPrimarySource(value: string): number {
  const url = new URL(value);
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.toLowerCase();
  if (
    host.endsWith(".gov") ||
    host.endsWith(".edu") ||
    host.endsWith(".int") ||
    /\/(research|papers?|data|filings?|investors?|reports?)\b/.test(path)
  ) {
    return 1;
  }
  if (matchesDomain(host, AUTHORITATIVE_DOMAINS)) return 0.7;
  return 0;
}

function getAuthorityScore(value: string, persona: PersonaId): number {
  const host = new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  const policy = PERSONAS[persona].sourceQualityPolicy;
  if (matchesDomain(host, policy.disfavoredDomains)) return 0.25;
  if (matchesDomain(host, policy.preferredDomains)) return 0.95;
  if (
    host.endsWith(".gov") ||
    host.endsWith(".gov.uk") ||
    host.endsWith(".edu") ||
    host.endsWith(".ac.uk")
  ) {
    return 0.95;
  }
  if (matchesDomain(host, AUTHORITATIVE_DOMAINS)) return 0.9;
  if (matchesDomain(host, USER_GENERATED_DOMAINS)) return 0.35;
  if (host.endsWith(".int")) return 0.9;
  if (host.endsWith(".org")) return 0.65;
  return 0.55;
}

function getDomain(value: string): string {
  return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
}

function matchesDomain(host: string, domains: string[]): boolean {
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function getRecencyScore(publishedAt: string | undefined, now: number, persona: PersonaId): number {
  if (!publishedAt) return 0.5;
  const publishedTime = parsePublishedDate(publishedAt, now);
  if (publishedTime === undefined) return 0.5;
  const ageDays = (now - publishedTime) / DAY_MS;
  if (ageDays < -7) return 0.15;
  const horizonDays = persona === "founder" ? 180 : persona === "student" ? 1825 : 3650;
  return Math.max(0, Math.min(1, 1 - Math.max(0, ageDays) / horizonDays));
}

function parsePublishedDate(value: string, now: number): number | undefined {
  const absolute = Date.parse(value);
  if (Number.isFinite(absolute)) return absolute;

  const relative = value
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s+(minute|hour|day|week|month|year)s?\s+ago$/i);
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    const unitDays: Record<string, number> = {
      minute: 1 / 1440,
      hour: 1 / 24,
      day: 1,
      week: 7,
      month: 30.44,
      year: 365,
    };
    return now - amount * unitDays[unit] * DAY_MS;
  }
  if (/^today$/i.test(value.trim())) return now;
  if (/^yesterday$/i.test(value.trim())) return now - DAY_MS;
  return undefined;
}

function round(value: number): number {
  return Number(value.toFixed(2));
}
