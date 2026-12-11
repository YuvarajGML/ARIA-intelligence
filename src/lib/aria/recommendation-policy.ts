import type { PersonaId } from "./types";
import { PERSONAS } from "./personas.ts";

export const CRITIC_CONFIDENCE_THRESHOLD = 0.62;

export interface RecommendationPolicy {
  targetEvidence: number;
  minimumEvidence: number;
  maximumAttempts: number;
  minimumConfidence: number;
  minimumCoverage: number;
  minimumQuality: number;
  minimumAuthority: number;
  minimumPersonaFit: number;
  minimumPreferredSources: number;
}

export interface RecommendationMetrics {
  score: number;
  averageQuality: number;
  averageAuthority: number;
  averagePersonaFit: number;
  sourceDiversity: number;
  queryCoverage: number;
  evidenceCount: number;
  sourceCount: number;
  preferredSourceCount: number;
}

export interface RecommendationValidation {
  passed: boolean;
  reasons: string[];
  failedChecks: string[];
}

export function getRecommendationPolicy(
  persona: PersonaId,
  requestedDepth: number,
): RecommendationPolicy {
  const depth = Number.isFinite(requestedDepth)
    ? Math.max(1, Math.min(5, Math.trunc(requestedDepth)))
    : 3;
  const targetEvidence =
    persona === "investor" ? 5 + depth : persona === "founder" ? 3 + depth : 4 + depth;
  const sourcePolicy = PERSONAS[persona].sourceQualityPolicy;

  return {
    targetEvidence,
    minimumEvidence: Math.max(3, Math.ceil(targetEvidence * 0.75)),
    maximumAttempts: depth >= 4 ? 3 : 2,
    minimumConfidence: CRITIC_CONFIDENCE_THRESHOLD + (persona === "investor" ? 0.03 : 0),
    minimumCoverage: depth >= 4 ? 0.6 : 0.5,
    minimumQuality: sourcePolicy.minimumEvidenceScore,
    minimumAuthority: sourcePolicy.minimumAuthority,
    minimumPersonaFit: sourcePolicy.minimumPersonaFit,
    minimumPreferredSources: sourcePolicy.minimumPreferredSources,
  };
}

export function validateRecommendations(
  metrics: RecommendationMetrics,
  policy: RecommendationPolicy,
): RecommendationValidation {
  const failedChecks: string[] = [];
  const reasons = [
    `Confidence ${Math.round(metrics.score * 100)}% ${metrics.score >= policy.minimumConfidence ? "meets" : "is below"} the ${Math.round(policy.minimumConfidence * 100)}% persona threshold`,
    `${metrics.evidenceCount}/${policy.targetEvidence} recommended evidence items (minimum ${policy.minimumEvidence})`,
    `${metrics.sourceCount} distinct source domains${metrics.sourceCount >= 3 ? "" : " (minimum 3)"}`,
    `${metrics.preferredSourceCount} preferred sources${metrics.preferredSourceCount >= policy.minimumPreferredSources ? "" : ` (minimum ${policy.minimumPreferredSources})`}`,
    `Average source authority ${Math.round(metrics.averageAuthority * 100)}%${metrics.averageAuthority >= policy.minimumAuthority ? "" : ` (minimum ${Math.round(policy.minimumAuthority * 100)}%)`}`,
    `Average persona fit ${Math.round(metrics.averagePersonaFit * 100)}%${metrics.averagePersonaFit >= policy.minimumPersonaFit ? "" : ` (minimum ${Math.round(policy.minimumPersonaFit * 100)}%)`}`,
    `Source diversity ${Math.round(metrics.sourceDiversity * 100)}%${metrics.sourceDiversity >= 0.4 ? "" : " (minimum 40%)"}`,
    `Search coverage ${Math.round(metrics.queryCoverage * 100)}%${metrics.queryCoverage >= policy.minimumCoverage ? "" : ` (minimum ${Math.round(policy.minimumCoverage * 100)}%)`}`,
    `Average evidence score ${Math.round(metrics.averageQuality * 100)}%${metrics.averageQuality >= policy.minimumQuality ? "" : ` (minimum ${Math.round(policy.minimumQuality * 100)}%)`}`,
  ];

  if (metrics.score < policy.minimumConfidence) failedChecks.push("confidence");
  if (metrics.evidenceCount < policy.minimumEvidence) failedChecks.push("evidence");
  if (metrics.sourceCount < 3 || metrics.sourceDiversity < 0.4) {
    failedChecks.push("source-diversity");
  }
  if (metrics.preferredSourceCount < policy.minimumPreferredSources) {
    failedChecks.push("preferred-sources");
  }
  if (metrics.averageAuthority < policy.minimumAuthority) failedChecks.push("authority");
  if (metrics.averagePersonaFit < policy.minimumPersonaFit) failedChecks.push("persona-fit");
  if (metrics.queryCoverage < policy.minimumCoverage) failedChecks.push("query-coverage");
  if (metrics.averageQuality < policy.minimumQuality) failedChecks.push("quality");

  return { passed: failedChecks.length === 0, reasons, failedChecks };
}

export function getRetryFocus(failedChecks: string[]): string[] {
  const focusByCheck: Record<string, string> = {
    confidence: "independent corroboration and stronger primary sources",
    evidence: "additional independent sources and specific supporting evidence",
    "source-diversity": "different publishers, institutions, and primary sources",
    "query-coverage": "alternate research angles not covered by earlier searches",
    quality: "high-quality sources with detailed, topic-specific evidence",
    "preferred-sources":
      "preferred persona sources such as academic research, official filings, or reputable publications",
    authority: "authoritative primary sources and reputable independent publications",
    "persona-fit": "evidence directly relevant to the persona's decision question",
  };
  return Array.from(new Set(failedChecks.map((check) => focusByCheck[check]).filter(Boolean)));
}
