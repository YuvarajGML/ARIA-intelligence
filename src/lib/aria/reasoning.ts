import type { Evidence } from "./types";
import type { KeypointMatrix } from "./maxShapley";
import type { EvidentialInput } from "./evidentialFusion";
import type { QBAFGraph } from "./qbaf";

export interface ReasoningModel {
  keypoints: KeypointMatrix;
  evidentialInputs: EvidentialInput[];
  qbaf: QBAFGraph;
}

export function extractReasoningModel(
  reportMarkdown: string,
  evidence: Evidence[],
): ReasoningModel {
  const sourceIds = evidence.map((item) => item.id);
  const clean = reportMarkdown
    .replace(/^\s*```(?:markdown|md)?\s*\r?\n/i, "")
    .replace(/\r?\n```\s*$/, "");
  const sentences = clean
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !/^#{1,6}\s+/.test(sentence));

  const keypoints = sentences
    .filter((sentence) => /\[\d+\]/.test(sentence))
    .slice(0, 12)
    .map((sentence, index) => {
      const cited = new Set(
        Array.from(sentence.matchAll(/\[(\d+)\]/g), (match) => Number(match[1])),
      );
      const support: Record<string, number> = {};
      evidence.forEach((item, evidenceIndex) => {
        if (cited.has(evidenceIndex + 1)) {
          support[item.id] = clamp(
            item.scoreBreakdown.authority * 0.55 + item.scoreBreakdown.quality * 0.45,
            0,
            1,
          );
        } else {
          support[item.id] = 0;
        }
      });
      return {
        id: `keypoint-${index + 1}`,
        label: sentence.replace(/\s*\[\d+\]\.?$/, "").slice(0, 180),
        weight: 1,
        support,
      };
    });

  if (!keypoints.length && evidence.length) {
    keypoints.push({
      id: "keypoint-1",
      label: "Overall report evidence",
      weight: 1,
      support: Object.fromEntries(evidence.map((item) => [item.id, clamp(item.score, 0, 1)])),
    });
  }

  const evidentialInputs = evidence.map((item) => {
    const attackTerms = /\b(contradict|contrary|dispute|refute|risk|decline|challenge|downside)\b/i;
    const citingText = sentences
      .filter((sentence) => {
        const citation = evidence.indexOf(item) + 1;
        return new RegExp(`\\[${citation}\\]`).test(sentence);
      })
      .join(" ");
    return {
      sourceId: item.id,
      polarity: attackTerms.test(citingText) ? ("attack" as const) : ("support" as const),
      strength: clamp(
        item.scoreBreakdown.quality * 0.55 + item.scoreBreakdown.relevance * 0.45,
        0,
        1,
      ),
      reliability: clamp(item.scoreBreakdown.authority, 0, 1),
    };
  });

  const claimSentence =
    sentences.find((sentence) => /\[\d+\]/.test(sentence)) ?? "Generated report claim";
  const claimId = "claim";
  const claimNode = {
    id: claimId,
    label: claimSentence.replace(/\s*\[\d+\]\.?$/, "").slice(0, 180),
    kind: "claim" as const,
    baseScore: 0.5,
  };
  const evidenceNodes = evidence.map((item) => ({
    id: item.id,
    label: item.title,
    kind: "evidence" as const,
    baseScore: clamp(
      item.scoreBreakdown.authority * 0.55 + item.scoreBreakdown.quality * 0.45,
      0,
      1,
    ),
    domain: getDomain(item.url),
    url: item.url,
  }));
  const edges = evidence.map((item) => {
    const citation = evidence.indexOf(item) + 1;
    const citedText = sentences
      .filter((sentence) => new RegExp(`\\[${citation}\\]`).test(sentence))
      .join(" ");
    return {
      from: item.id,
      to: claimId,
      polarity: /\b(contradict|contrary|dispute|refute|risk|decline|challenge|downside)\b/i.test(
        citedText,
      )
        ? ("attack" as const)
        : ("support" as const),
      weight: clamp(item.score, 0, 1),
    };
  });

  return {
    keypoints: { sourceIds, keypoints },
    evidentialInputs,
    qbaf: { claimId, nodes: [claimNode, ...evidenceNodes], edges },
  };
}

function getDomain(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return value;
  }
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
