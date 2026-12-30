export interface EvidenceItem {
  id: string;
  url: string;
  title: string;
  snippet: string;
  score?: number;
  publishedAt?: string;
}

export interface EvidenceClusterResult {
  evidenceId: string;
  clusterId: string;
  isClusterRoot: boolean;
  clusterSize: number;
  attributedOrigin?: string;
  independentWeight: number;
}

const ATTRIBUTION_REGEX =
  /\b(?:according to|reported by|cited by|per|via|source:|from)\s+([A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*){0,3})/gi;
const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "also",
  "among",
  "because",
  "before",
  "being",
  "between",
  "could",
  "during",
  "from",
  "have",
  "into",
  "other",
  "over",
  "their",
  "there",
  "these",
  "those",
  "through",
  "under",
  "where",
  "which",
  "while",
  "with",
  "would",
]);

class UnionFind {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, index) => index);
  }
  find(index: number): number {
    if (this.parent[index] !== index) this.parent[index] = this.find(this.parent[index]);
    return this.parent[index];
  }
  union(left: number, right: number): void {
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot !== rightRoot) this.parent[rightRoot] = leftRoot;
  }
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function grams(value: string, size = 5): Set<string> {
  const words = normalizeText(value).split(" ").filter(Boolean);
  const result = new Set<string>();
  for (let index = 0; index + size <= words.length; index++) {
    result.add(words.slice(index, index + size).join(" "));
  }
  return result;
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection++;
  return intersection / (left.size + right.size - intersection);
}

function attributedOrigins(value: string): Set<string> {
  const origins = new Set<string>();
  ATTRIBUTION_REGEX.lastIndex = 0;
  for (const match of value.matchAll(ATTRIBUTION_REGEX)) {
    const origin = normalizeText(match[1])
      .replace(/\b(?:inc|corp|company|llc)\b/g, "")
      .trim();
    if (origin) origins.add(origin);
  }
  return origins;
}

function rareTokens(value: string): Set<string> {
  return new Set(
    normalizeText(value)
      .split(" ")
      .filter((token) => token.length >= 5 && !STOP_WORDS.has(token)),
  );
}

function sharedOrigin(left: Set<string>, right: Set<string>): boolean {
  for (const origin of left) if (right.has(origin)) return true;
  return false;
}

function shareRareTokens(left: Set<string>, right: Set<string>): boolean {
  let matches = 0;
  for (const token of left) if (right.has(token) && ++matches >= 2) return true;
  return false;
}

function publicationTime(value?: string): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
}

export function clusterEchoSources(items: EvidenceItem[]): EvidenceClusterResult[] {
  const fiveGrams = items.map((item) => grams(`${item.title} ${item.snippet}`));
  const origins = items.map((item) => attributedOrigins(`${item.title} ${item.snippet}`));
  const rare = items.map((item) => rareTokens(`${item.title} ${item.snippet}`));
  const unionFind = new UnionFind(items.length);

  for (let left = 0; left < items.length; left++) {
    for (let right = left + 1; right < items.length; right++) {
      if (
        jaccard(fiveGrams[left], fiveGrams[right]) >= 0.28 ||
        (sharedOrigin(origins[left], origins[right]) && shareRareTokens(rare[left], rare[right]))
      ) {
        unionFind.union(left, right);
      }
    }
  }

  const clusters = new Map<number, number[]>();
  for (let index = 0; index < items.length; index++) {
    const root = unionFind.find(index);
    const members = clusters.get(root) ?? [];
    members.push(index);
    clusters.set(root, members);
  }

  const result = new Array<EvidenceClusterResult>(items.length);
  for (const members of clusters.values()) {
    const canonical = [...members].sort((left, right) => {
      const scoreDifference = (items[right].score ?? 0) - (items[left].score ?? 0);
      if (scoreDifference !== 0) return scoreDifference;
      const dateDifference =
        publicationTime(items[left].publishedAt) - publicationTime(items[right].publishedAt);
      if (dateDifference !== 0) return dateDifference;
      return (
        items[right].snippet.length - items[left].snippet.length ||
        items[left].id.localeCompare(items[right].id)
      );
    })[0];
    const clusterId = `cluster-${items[canonical].id}`;
    const originsInCluster = members
      .flatMap((index) => [...origins[index]])
      .sort((left, right) => left.localeCompare(right));
    const origin = originsInCluster[0];
    for (const index of members) {
      result[index] = {
        evidenceId: items[index].id,
        clusterId,
        isClusterRoot: index === canonical,
        clusterSize: members.length,
        attributedOrigin: origin,
        independentWeight: index === canonical ? 1 : 0,
      };
    }
  }
  return result;
}
