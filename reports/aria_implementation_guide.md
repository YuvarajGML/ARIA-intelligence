# ARIA — Novel Algorithmic Upgrades

This guide specifies the architecture, data structures, algorithms, and integration points for four concrete upgrades to `src/lib/aria/` in **ARIA — Autonomous Intelligence**. Each module runs deterministically in TypeScript (no GPU or Python microservice required) and directly addresses known failure modes in web-research agents.

---

## Overview & Integration Order

Implement in this order so each stage builds cleanly on the previous one:

1. **Echo-Source Clustering (`src/lib/aria/echoCluster.ts`)** — Runs right after Serper canonicalization/deduplication, before BM25/RRF consensus scoring.
2. **Negative Retrieval Frontier (`src/lib/aria/negativeFrontier.ts`)** — Runs inside the sequential query planner loop before dispatching the next Serper request.
3. **Deterministic Numeric & Entity Verifier (`src/lib/aria/numericVerifier.ts`)** — Runs on the generated Markdown report *before* the single LLM refinement pass.
4. **Margin-Based Active Pairwise Tuning (`src/lib/aria/activeMargin.ts`)** — Computes the closest-scored source pair during evidence selection and surfaces a one-click micro-prompt in the UI.

---

## 1. Collapsing "Echo Sources" Before Counting Consensus

**File:** `src/lib/aria/echoCluster.ts`

### Problem
Publisher-concentration capping stops multiple URLs from the same domain (e.g., 3 `forbes.com` links), but cannot stop 5 *different* domains from rewriting the exact same Reuters article, arXiv preprint, or press release.

### Algorithm
1. **Normalize text:** Lowercase, strip punctuation, and collapse whitespace for each evidence snippet and title.
2. **Extract attribution origins:** Match explicit secondary-reporting patterns via regex:
   ```ts
   const ATTRIBUTION_REGEX =
     /\b(?:according to|reported by|cited by|per|via|source:|from)\s+([A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*){0,3})/g;
   ```
   Normalize extracted entity names (e.g., `"Reuters"`, `"SEC filing"`).
3. **Compute 5-gram Jaccard similarity:** Build sets of word 5-grams per evidence item. Compute:
   $$J(A, B) = \frac{|G_5(A) \cap G_5(B)|}{|G_5(A) \cup G_5(B)|}$$
4. **Cluster with Union-Find:** Merge items $i$ and $j$ if:
   * $J(i, j) \ge 0.28$ (near-duplicate rewrite), **OR**
   * They share a normalized attribution origin string (e.g., both cite `"Reuters"`) **and** share at least 2 rare content tokens (length $\ge 5$, not in stopwords).
5. **Select canonical root per cluster:** Pick the highest-credibility item (tie-break by earliest publication date, then longest snippet) as `clusterRootId`.
6. **Discount consensus weight:** Assign each item an `independentWeight`:
   * Root item: `1.0`
   * Echo items in the same cluster: `0.0` for consensus/source-count scoring (retain them in the UI as collapsed `"Also cited by..."` links so users can still inspect them).

### Types & Interface
```ts
export interface EvidenceClusterResult {
  evidenceId: string;
  clusterId: string;
  isClusterRoot: boolean;
  clusterSize: number;
  attributedOrigin?: string;
  independentWeight: number; // 1.0 for root, 0.0 for echo
}

export function clusterEchoSources(items: EvidenceItem[]): EvidenceClusterResult[];
```

### Verification
* **Unit test:** Pass 3 snippets from distinct domains rewriting the same press release (`"according to Acme Corp's Q3 filing"`). Verify all 3 share the same `clusterId`, `clusterSize === 3`, and the sum of `independentWeight` equals `1.0`.

---

## 2. Query-Level "Dead End" Memory (Negative Retrieval Frontier)

**File:** `src/lib/aria/negativeFrontier.ts`

### Problem
When a query pattern returns low-credibility SEO listicles, paywalled stubs, or high overlap with already-seen snippets, sequential planners often try slight paraphrases of the same dead-end query.

### Algorithm
1. **Maintain a per-run buffer:** Store `FailedQueryEntry[]` containing the query string, its character 3-gram TF-IDF vector (or normalized token set), and the failure reason (`low_credibility`, `zero_novel_evidence`, `duplicate_heavy`).
2. **Define query failure after each Serper call:** Mark the executed query as failed if **any** apply:
   * Mean credibility score of returned items $< 0.35$.
   * Zero new `clusterRoot` items added (100% echo/duplicate of existing evidence).
   * Fewer than 2 usable snippets after filtering paywalls/empty snippets.
3. **Penalize candidate queries:** Before selecting the next query $q$, compute max cosine (or Jaccard) similarity $s_{\max}(q)$ against all entries in the negative frontier:
   $$\text{adjustedScore}(q) = \text{baseInfoGainScore}(q) - \lambda \cdot \max(0, s_{\max}(q) - \tau)$$
   Recommended defaults: threshold $\tau = 0.45$, penalty weight $\lambda = 0.65$.
4. **Hard skip:** If $s_{\max}(q) \ge 0.80$, prune the candidate query from the current turn entirely.

### Types & Interface
```ts
export interface FailedQueryEntry {
  query: string;
  tokens: Set<string>;
  reason: 'low_credibility' | 'zero_novel_evidence' | 'duplicate_heavy';
  timestamp: number;
}

export class NegativeFrontier {
  record(query: string, reason: FailedQueryEntry['reason']): void;
  penalty(candidateQuery: string): number;
  shouldSkip(candidateQuery: string): boolean;
  snapshot(): FailedQueryEntry[];
}
```

### Verification
* **Unit test:** Record `"best ai tools 2026 listicle"` as `low_credibility`. Verify `"top ai tools 2026 listicles"` receives a negative penalty $> 0$, while `"ai inference benchmark arxiv 2026"` receives `0` penalty.

---

## 3. Deterministic Numeric & Entity Tolerance Checking

**File:** `src/lib/aria/numericVerifier.ts`

### Problem
LLMs routinely attach a real citation `[k]` to a slightly warped number (`$4.2B` becomes `$4.8B`, `2024` becomes `2025`, `12%` becomes `21%`). Asking the same LLM to self-audit misses these errors because of confirmation bias.

### Algorithm
1. **Parse report claims:** Split the generated Markdown report into sentences. Keep only sentences containing at least one citation marker `\[(\d+)\]`.
2. **Extract numeric tuples:** Run a deterministic parser over both the sentence and the raw snippet(s) of the cited source(s):
   ```ts
   const NUMERIC_REGEX =
     /(?:[$€£₹]\s*)?\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*(?:%|billion|million|thousand|[BMK]|bps|x|YoY|QoQ)?\b/gi;
   ```
   Normalize each match into `{ raw: string, value: number, multiplier: number, unit: string }`:
   * `K`/`thousand` $\rightarrow 10^3$, `M`/`million` $\rightarrow 10^6$, `B`/`billion` $\rightarrow 10^9$
   * Strip commas before `parseFloat`.
   * Compare 4-digit years (`1990–2035`) by exact match.
3. **Tolerance check:** For every numeric tuple $n$ in the cited sentence, check whether **any** numeric tuple $m$ in the cited source snippet(s) matches:
   * **Exact match** for 4-digit years (`1990–2035`).
   * **Relative tolerance $\pm 1.5\%$** (same unit category) for currencies, percentages, and counts:
     $$\frac{|n_{\text{scaled}} - m_{\text{scaled}}|}{\max(|m_{\text{scaled}}|, 10^{-9})} \le 0.015$$
4. **Surgical repair only:** Return the list of flagged sentences with their mismatched numbers and the actual raw snippets of `[k]`. Pass **only** those flagged sentences into the existing refinement prompt—leave all verified sentences untouched.

### Types & Interface
```ts
export interface NumericMismatch {
  sentence: string;
  citedIndices: number[];
  unmatchedValues: string[];
  sourceSnippets: string[];
}

export function verifyReportNumbers(
  reportMarkdown: string,
  sourcesByIndex: Record<number, { title: string; snippet: string; url: string }>
): {
  verifiedCount: number;
  flagged: NumericMismatch[];
};
```

### Verification
* **Unit test:** Given source `[1]` containing `"Revenue reached $4.2 billion in 2024"`, verify:
  * `"Revenue hit $4.2B in 2024 [1]."` $\rightarrow$ `0` flagged.
  * `"Revenue hit $4.8B in 2024 [1]."` $\rightarrow$ `1` flagged (`["$4.8B"]`).
  * `"Revenue hit $4.2B in 2025 [1]."` $\rightarrow$ `1` flagged (`["2025"]`).

---

## 4. Adaptive Persona Weight Learning via Pairwise Margins

**File:** `src/lib/aria/activeMargin.ts`

### Problem
The existing browser-local pairwise preference ranker requires at least 10 rated pairs before holdout accuracy is reliable. Users rarely finish rating 10 full runs.

### Algorithm
1. **Find the most uncertain pair:** After ranking final candidate sources for the current persona using the current weights $w$, sort by predicted score $s_i = w^\top x_i$.
2. **Compute adjacent margins:** For every pair $(i, j)$ with distinct domains and distinct cluster roots, compute:
   $$\text{margin}(i, j) = |s_i - s_j|$$
   Select the pair $(a, b)$ that **minimizes** $\text{margin}(i, j)$ (closest to $P(a > b) = 0.50$).
3. **Expose a one-click micro-prompt in the UI:** In the report header component (using existing Radix UI / Tailwind components), render a compact bar:
   > *Quick tune: which source is stronger for this topic?* `[Domain A]` · `[Domain B]` · `Skip`
4. **Online logistic update:** When the user clicks winner $y \in \{a, b\}$ (with loser $l$), update persona weight vector $w$ immediately using a single stochastic gradient step on the pairwise logistic loss:
   $$p = \sigma(w^\top (x_y - x_l)), \quad w \leftarrow w + \eta (1 - p)(x_y - x_l) - \eta \lambda_{\text{reg}} w$$
   Recommended defaults: learning rate $\eta = 0.15$, L2 regularization $\lambda_{\text{reg}} = 0.01$.
5. **Persist locally:** Save updated weights and the incremented pair count in the existing browser preference store (keeping feedback strictly local per persona).

### Types & Interface
```ts
export interface MarginPair {
  sourceA: { id: string; domain: string; title: string; features: number[] };
  sourceB: { id: string; domain: string; title: string; features: number[] };
  margin: number;
}

export function pickMostUncertainPair(
  rankedSources: Array<{
    id: string;
    domain: string;
    title: string;
    score: number;
    clusterId: string;
    features: number[];
  }>
): MarginPair | null;

export function updatePairwiseWeights(
  weights: number[],
  winnerFeatures: number[],
  loserFeatures: number[],
  learningRate?: number,
  reg?: number
): number[];
```

### Verification
* **Unit test:** Pass two sources with scores `0.61` and `0.59` and a third with `0.90`. Verify `pickMostUncertainPair` returns the `0.61`/`0.59` pair. Confirm `updatePairwiseWeights` strictly increases $w^\top (x_{\text{winner}} - x_{\text{loser}})$ after one click.

---

## Integration Checklist

- [ ] Add `src/lib/aria/echoCluster.ts` and call `clusterEchoSources()` right after deduplication in the research pipeline.
- [ ] Add `src/lib/aria/negativeFrontier.ts` and instantiate `new NegativeFrontier()` per research run inside the sequential planner loop.
- [ ] Add `src/lib/aria/numericVerifier.ts` and run `verifyReportNumbers()` before the refinement pass; pass only `flagged` items to the refinement prompt.
- [ ] Add `src/lib/aria/activeMargin.ts` and wire the one-click micro-prompt component into the report view header using Radix UI + Tailwind.
- [ ] Run `npm run lint` and `npm run build` to verify TypeScript strict-mode safety and Vite bundling.

---

## Required `README.md` Update Instructions

Once all four modules are implemented and passing `npm run build`, update the **`## 🌐 Local MVP`** section of `README.md` so the documentation accurately reflects the new capabilities:

1. **Echo-source clustering:** After the sentence on canonicalization, deduplication, and publisher-concentration limits, add:
   > Secondary articles rewriting or attributing the same primary source (detected via 5-gram Jaccard similarity and attribution regexes) are collapsed with union-find clustering so each primary origin counts once toward evidence consensus.
2. **Negative retrieval frontier:** In the sequential query-planner description, add:
   > A per-run negative retrieval frontier tracks dead-end queries (low credibility or zero novel root sources) and penalizes or skips near-duplicate paraphrases before spending additional Serper calls.
3. **Deterministic numeric verification:** Replace or extend the sentence *"it does not yet detect unsupported claims or classify source disagreement"* with:
   > Before the refinement pass, a deterministic numeric and year verifier cross-checks every cited figure against the raw snippet of its cited source (within $\pm 1.5\%$ tolerance for scaled values and exact match for years) and flags only mismatched sentences for targeted repair.
4. **Margin-based active pairwise tuning:** In the pairwise preference ranker sentence, append:
   > In addition to full-run ratings, ARIA surfaces the closest-scored (most uncertain) source pair per run as a one-click micro-prompt to accelerate local persona weight convergence with fewer clicks.
5. **Architecture tree (optional):** If you add a dedicated UI component for the micro-prompt or cluster badges, verify the `src/lib/aria/` and `src/components/` descriptions in the **Project Structure** block still match the repository layout.