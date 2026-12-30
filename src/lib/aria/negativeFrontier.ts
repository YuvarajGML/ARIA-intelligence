export interface FailedQueryEntry {
  query: string;
  tokens: Set<string>;
  reason: "low_credibility" | "zero_novel_evidence" | "duplicate_heavy";
  timestamp: number;
}

const STOP_WORDS = new Set(["the", "and", "for", "with", "from", "about", "listicle", "listicles"]);

function queryTokens(query: string): Set<string> {
  return new Set(
    (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (token) => token.length > 2 && !STOP_WORDS.has(token),
    ),
  );
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection++;
  return intersection / (left.size + right.size - intersection);
}

export class NegativeFrontier {
  private entries: FailedQueryEntry[] = [];

  constructor(
    private threshold = 0.45,
    private penaltyWeight = 0.65,
  ) {}

  record(query: string, reason: FailedQueryEntry["reason"], timestamp = Date.now()): void {
    this.entries.push({ query, tokens: queryTokens(query), reason, timestamp });
  }

  penalty(candidateQuery: string): number {
    const candidate = queryTokens(candidateQuery);
    const similarity = this.maximumSimilarity(candidate);
    return Math.max(0, similarity - this.threshold) * this.penaltyWeight;
  }

  shouldSkip(candidateQuery: string): boolean {
    return this.maximumSimilarity(queryTokens(candidateQuery)) >= 0.8;
  }

  snapshot(): FailedQueryEntry[] {
    return this.entries.map((entry) => ({
      ...entry,
      tokens: new Set(entry.tokens),
    }));
  }

  private maximumSimilarity(candidate: Set<string>): number {
    let maximum = 0;
    for (const entry of this.entries) maximum = Math.max(maximum, jaccard(candidate, entry.tokens));
    return maximum;
  }
}
