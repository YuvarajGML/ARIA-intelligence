# ARIA — AI/ML Novelty Implementation Guide

This guide specifies the exact mathematics, TypeScript modules, React/Recharts UI components, verification tests, and `README.md` updates to implement three research-backed AI/ML capabilities inside **ARIA — Autonomous Intelligence**—along with three novel ML extensions that address noisy LLM-as-a-judge scores, preference-ranker cold starts, and Dempster–Shafer chain-length miscalibration:

1. **`MaxShapley` Cooperative Game-Theory Attribution** (`src/lib/aria/maxShapley.ts`)
   - Exact $O(m \log m)$ Shapley value computation over weighted report keypoints, attributing fair causal credit to every cited source.
   - **Extension 1A — Bootstrap Rank-Stability Intervals:** Monte Carlo resampling over bounded judge-uncertainty spreads $\delta_{i,j}$ to produce 5th/95th percentile credit intervals and pairwise dominance probabilities $P(\phi_a > \phi_b)$.
   - **Extension 1B — Closed-Loop `KL`-Distilled Persona Weight Learning:** Distills `MaxShapley`'s attribution distribution into ARIA's local linear persona feature scorer via regularized `KL` gradient descent—turning attribution into dense, label-free supervision.
2. **Contestable QBAF Argumentation (`ArgRAG`)** (`src/lib/aria/qbaf.ts`) — A Quantitative Bipolar Argumentation Framework solved via damped gradual semantics, turning static Markdown reports into live, interactive reasoning graphs where users can mute, flip, or reweight sources in the browser with zero extra LLM calls.
3. **Calibrated Yager Evidential Ignorance vs. Conflict Fusion** (`src/lib/aria/evidentialFusion.ts`)
   - Dempster–Shafer Basic Belief Assignments (BBAs) fused with **Yager’s combination rule** and Shafer discounting to mathematically separate **Belief** (verified support), **Conflict ($K$)** (active source disagreement), and **Ignorance ($m(\Theta)$)** (missing evidence).
   - **Extension 3A — Jousselme Correlation- & Chain-Length-Calibrated Discounting:** Replaces raw Shafer discounting with a two-factor calibrated discount using pairwise **Jousselme distance** ($\rho_{ij} = 1 - d_J(m_i, m_j)$) and chain-length tempering ($m^{-\beta}$), fixing documented 2026 Dempster–Shafer ECE overconfidence (`arXiv:2608.14617`).

Together, modules (2) and (3) form a hybrid neurosymbolic + evidential reasoning layer in the spirit of 2026 `X-RAG` architectures. All modules run deterministically in TypeScript with your existing React 19, Radix UI, Tailwind CSS, and Recharts stack—no local GPU or Python microservice required.

---

## Architecture & Pipeline Placement

```text
Serper Evidence (canonicalized & ranked)
  │
  ├─► [1] Keypoint & Claim Extraction (single structured Gemini/Groq call)
  │         ├── Keypoints P = {p_1..p_n} with weights w_j, support v_{i,j}, optional spread δ_{i,j}
  │         └── Claim-level argument graph (Sup / Att edges + source confidence)
  │
  ├─► [2] src/lib/aria/maxShapley.ts        ──► Exact O(m log m) credit
  │         ├── computeMaxShapley()              point estimates φ_i
  │         ├── computeMaxShapleyBootstrap()     5th/95th intervals & P(φ_a > φ_b)
  │         └── distillPersonaWeightsKL()        label-free KL update to persona scorer w
  ├─► [3] src/lib/aria/evidentialFusion.ts  ──► Raw vs. Jousselme/length-calibrated Yager fusion
  └─► [4] src/lib/aria/qbaf.ts              ──► Interactive gradual-semantics claim acceptability
            │
            ▼
      React / Recharts / Radix UI (Report View)
        ├── MaxShapleySourceChart.tsx        (Bar chart + 5th/95th error bars + instability flags)
        ├── EpistemicMeter.tsx               (Stacked Belief / Conflict / Ignorance + Raw vs. Calibrated)
        └── ContestableGraphPanel.tsx        (Toggle/mute/flip sources → instant recompute)
```

---

## 1. `MaxShapley` Cooperative Game-Theory Attribution

**File:** `src/lib/aria/maxShapley.ts`  
**Research basis:** *MaxShapley: Towards Incentive-compatible Generative Search with Fair Context Attribution* (Patel, Zhou, Fanti, `arXiv:2512.05958`).

### 1.1 Mathematical Formulation (Exact $O(m \log m)$ Solver)

Given $m$ retrieved sources $S = \{1, \dots, m\}$ and $n$ weighted report keypoints $P = \{1, \dots, n\}$ (with importance weights $w_j \ge 0$), let $v_{i,j} \in [0, 1]$ denote how strongly source $i$ supports keypoint $j$.

Instead of running $2^m$ LLM coalitions, `MaxShapley` defines a decomposable max-sum utility function:

$$
U(I) = \sum_{j=1}^{n} w_j \max_{i \in I} v_{i,j}
$$

Because cooperative Shapley values are **linear** across summed games, we compute the exact Shapley value $\phi_{i,j}$ independently for each keypoint $j$ in $O(m \log m)$ time:

1. Sort sources for keypoint $j$ in ascending order of support: $v_{(1),j} \le v_{(2),j} \le \dots \le v_{(m),j}$ (with $v_{(0),j} = 0$).
2. Compute marginal increments $\Delta_r = v_{(r),j} - v_{(r-1),j}$.
3. Notice that $\Delta_r$ is realized whenever at least one source in the top suffix $\{r, r+1, \dots, m\}$ is present, which splits credit equally across the $(m - r + 1)$ sources in that suffix:

$$
\phi_{(r),j} = w_j \sum_{t=1}^{r} \frac{v_{(t),j} - v_{(t-1),j}}{m - t + 1}
$$

4. Sum across all keypoints to get each source’s exact total contribution:

$$
\phi_i = \sum_{j=1}^{n} \phi_{i,j}, \qquad \sum_{i=1}^{m} \phi_i = U(S)
$$

Normalize $\tilde{\phi}_i = \phi_i / \max(U(S), 10^{-9})$ so percentages sum cleanly to `100%`.

### 1.2 Extension 1A: Bootstrap Rank-Stability Intervals Over Noisy `LLM-as-Judge` Scores

Because the max-game integral depends on the exact sort order of $v_{i,j}$, a small judge swing (`0.78` vs. `0.73`) can silently flip who receives `#1` credit. Model each judged score as a bounded interval $[v_{i,j} - \delta_{i,j},\; v_{i,j} + \delta_{i,j}]$—either estimated from two cheap temperature-varied passes or a calibrated per-provider judge spread $\delta$ (default `0.06`).

Run $B = 500$ Monte Carlo draws through the deterministic $O(m \log m)$ solver:

$$
v^{(b)}_{i,j} \sim \operatorname{Uniform}\!\bigl(\max(0, v_{i,j} - \delta_{i,j}),\; \min(1, v_{i,j} + \delta_{i,j})\bigr)
$$

From the empirical distribution of $\tilde{\phi}^{(b)}_i$, compute:
- **5th and 95th percentile share intervals** $[\text{low}_i, \text{high}_i]$ rendered as Recharts `<ErrorBar />` whiskers.
- **Pairwise dominance probability** $P(\phi_a > \phi_b) = \frac{1}{B} \sum_{b=1}^{B} \mathbb{I}[\phi^{(b)}_a > \phi^{(b)}_b]$.
- Flag adjacent ranked pairs with $P(\phi_a > \phi_b) \in [0.35, 0.65]$ as **rank-unstable** so ARIA never presents false precision—and route those uncertain ties to the browser-local pairwise preference prompt.

### 1.3 Extension 1B: Closed-Loop `KL`-Distilled Persona Weight Learning

Instead of treating `MaxShapley` as a disposable read-only chart, use its attribution vector as a **dense, label-free supervision target** for ARIA's local linear persona feature scorer $s = Xw$ (`credibility`, `freshness`, `quality`, `persona_fit`, domain tier).

After each completed run, compute the temperature-scaled target distribution $p = \operatorname{softmax}(\phi / T)$ and update $w$ in TypeScript via $K = 20$ gradient steps on the regularized `KL` divergence:

$$
\mathcal{L}(w) = D_{\mathrm{KL}}\!\bigl(p \,\big\|\, q(w)\bigr) + \frac{\lambda}{2}\|w - w_0\|^2, \qquad q(w) = \operatorname{softmax}(Xw)
$$

With exact gradient:

$$
\nabla_w \mathcal{L}(w) = X^\top \bigl(q(w) - p\bigr) + \lambda (w - w_0)
$$

Explicit user pairwise clicks retain higher weight when present; between explicit ratings, every run automatically nudges the persona (`student`, `founder`, `investor`) toward source features that produced *unique load-bearing causal substance* rather than mere Serper rank.

### TypeScript Interface

```ts
export interface KeypointMatrix {
  sourceIds: string[]; // length m
  keypoints: Array<{
    id: string;
    label: string;
    weight: number; // w_j >= 0
    support: Record<string, number>; // sourceId -> v_{i,j} in [0, 1]
    spread?: Record<string, number>; // optional sourceId -> δ_{i,j} judge spread
  }>;
}

export interface MaxShapleyScore {
  sourceId: string;
  rawValue: number; // exact φ_i
  sharePct: number; // normalized 0..100
  uniqueKeypoints: number; // count of keypoints where this source is strictly top-1
}

export interface MaxShapleyResult {
  totalUtility: number;
  scores: MaxShapleyScore[];
}

export interface BootstrapInterval {
  sourceId: string;
  meanSharePct: number;
  p05SharePct: number;
  p95SharePct: number;
}

export interface UnstablePair {
  sourceA: string;
  sourceB: string;
  probAGreaterThanB: number; // in [0.35, 0.65]
}

export interface MaxShapleyBootstrapResult {
  base: MaxShapleyResult;
  intervals: Record<string, BootstrapInterval>;
  unstablePairs: UnstablePair[];
  draws: number;
}

export function computeMaxShapley(matrix: KeypointMatrix): MaxShapleyResult {
  const m = matrix.sourceIds.length;
  const raw = new Map<string, number>();
  const uniqueTop = new Map<string, number>();

  for (const id of matrix.sourceIds) {
    raw.set(id, 0);
    uniqueTop.set(id, 0);
  }

  if (m === 0) return { totalUtility: 0, scores: [] };

  let totalUtility = 0;

  for (const kp of matrix.keypoints) {
    const sorted = matrix.sourceIds
      .map((id) => ({ id, v: Math.max(0, Math.min(1, kp.support[id] ?? 0)) }))
      .sort((a, b) => a.v - b.v);

    const maxV = sorted[m - 1].v;
    totalUtility += kp.weight * maxV;

    if (maxV > 0 && (m === 1 || maxV > sorted[m - 2].v)) {
      const topId = sorted[m - 1].id;
      uniqueTop.set(topId, (uniqueTop.get(topId) ?? 0) + 1);
    }

    let runningShare = 0;
    for (let r = 0; r < m; r++) {
      const prevV = r === 0 ? 0 : sorted[r - 1].v;
      const delta = sorted[r].v - prevV;
      runningShare += delta / (m - r);
      const contrib = kp.weight * runningShare;
      raw.set(sorted[r].id, (raw.get(sorted[r].id) ?? 0) + contrib);
    }
  }

  const denom = totalUtility > 1e-9 ? totalUtility : 1;
  const scores: MaxShapleyScore[] = matrix.sourceIds
    .map((sourceId) => {
      const rawValue = raw.get(sourceId) ?? 0;
      return {
        sourceId,
        rawValue,
        sharePct: (rawValue / denom) * 100,
        uniqueKeypoints: uniqueTop.get(sourceId) ?? 0,
      };
    })
    .sort((a, b) => b.rawValue - a.rawValue);

  return { totalUtility, scores };
}

export function computeMaxShapleyBootstrap(
  matrix: KeypointMatrix,
  draws = 500,
  defaultDelta = 0.06,
  rng: () => number = Math.random
): MaxShapleyBootstrapResult {
  const base = computeMaxShapley(matrix);
  const m = matrix.sourceIds.length;
  const samples = new Map<string, number[]>();
  for (const id of matrix.sourceIds) samples.set(id, []);

  for (let b = 0; b < draws; b++) {
    const perturbed: KeypointMatrix = {
      sourceIds: matrix.sourceIds,
      keypoints: matrix.keypoints.map((kp) => {
        const support: Record<string, number> = {};
        for (const id of matrix.sourceIds) {
          const v = Math.max(0, Math.min(1, kp.support[id] ?? 0));
          const delta = kp.spread?.[id] ?? defaultDelta;
          const lo = Math.max(0, v - delta);
          const hi = Math.min(1, v + delta);
          support[id] = lo + rng() * (hi - lo);
        }
        return { ...kp, support };
      }),
    };

    const res = computeMaxShapley(perturbed);
    for (const s of res.scores) {
      samples.get(s.sourceId)?.push(s.sharePct);
    }
  }

  const intervals: Record<string, BootstrapInterval> = {};
  for (const id of matrix.sourceIds) {
    const arr = (samples.get(id) ?? []).slice().sort((a, b) => a - b);
    const mean = arr.reduce((acc, x) => acc + x, 0) / Math.max(arr.length, 1);
    const p05 = arr[Math.floor(0.05 * (arr.length - 1))] ?? 0;
    const p95 = arr[Math.floor(0.95 * (arr.length - 1))] ?? 0;
    intervals[id] = { sourceId: id, meanSharePct: mean, p05SharePct: p05, p95SharePct: p95 };
  }

  // Check adjacent pairs in the base ranking for rank instability
  const unstablePairs: UnstablePair[] = [];
  for (let i = 0; i < m - 1; i++) {
    const a = base.scores[i].sourceId;
    const b = base.scores[i + 1].sourceId;
    const sa = samples.get(a) ?? [];
    const sb = samples.get(b) ?? [];
    let wins = 0;
    for (let k = 0; k < draws; k++) {
      if ((sa[k] ?? 0) > (sb[k] ?? 0)) wins++;
    }
    const prob = wins / Math.max(draws, 1);
    if (prob >= 0.35 && prob <= 0.65) {
      unstablePairs.push({ sourceA: a, sourceB: b, probAGreaterThanB: prob });
    }
  }

  return { base, intervals, unstablePairs, draws };
}

function softmax(logits: number[]): number[] {
  const maxL = Math.max(...logits);
  const exps = logits.map((x) => Math.exp(x - maxL));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

export function distillPersonaWeightsKL(
  featureMatrix: number[][], // shape [m, d] aligned with targetScores
  targetScores: number[], // shape [m] (e.g., raw MaxShapley φ_i)
  priorWeights: number[], // shape [d] (current persona scorer weights w_0)
  opts?: { temperature?: number; learningRate?: number; reg?: number; steps?: number }
): number[] {
  const m = featureMatrix.length;
  const d = priorWeights.length;
  if (m === 0 || d === 0) return priorWeights.slice();

  const temp = opts?.temperature ?? 0.5;
  const lr = opts?.learningRate ?? 0.08;
  const reg = opts?.reg ?? 0.05;
  const steps = opts?.steps ?? 20;

  const p = softmax(targetScores.map((s) => s / temp));
  const w = priorWeights.slice();

  for (let step = 0; step < steps; step++) {
    const logits = featureMatrix.map((row) =>
      row.reduce((acc, x, j) => acc + x * w[j], 0)
    );
    const q = softmax(logits);

    for (let j = 0; j < d; j++) {
      let grad = reg * (w[j] - priorWeights[j]);
      for (let i = 0; i < m; i++) {
        grad += featureMatrix[i][j] * (q[i] - p[i]);
      }
      w[j] -= lr * grad;
    }
  }

  return w;
}
```

### Verification Tests
- **Efficiency axiom:** Assert $|\sum_i \phi_i - U(S)| < 10^{-9}$.
- **Identical sources (Symmetry):** Two sources with identical $v_{i,j}$ receive equal $\phi_i$.
- **Null player:** A source with $v_{i,j} = 0$ across all keypoints receives $\phi_i = 0$.
- **Redundant rider vs. unique source:** If sources A and B share $v=1.0$ on keypoint 1 ($w=1$) and C uniquely has $v=1.0$ on keypoint 2 ($w=1$), assert $\phi_A = 0.5, \phi_B = 0.5, \phi_C = 1.0$.
- **Bootstrap rank stability:** With two near-tied sources (`0.78` vs `0.76`, `delta = 0.08`), assert `unstablePairs.length === 1` and `p05SharePct <= meanSharePct <= p95SharePct`.
- **KL distillation convergence:** Assert $D_{\mathrm{KL}}(p \| q(w_{\text{after}})) < D_{\mathrm{KL}}(p \| q(w_{\text{before}}))$ after calling `distillPersonaWeightsKL()`.

---

## 2. Contestable QBAF Argumentation (`ArgRAG`)

**File:** `src/lib/aria/qbaf.ts`  
**Research basis:** *ArgRAG: Explainable Retrieval Augmented Generation using Quantitative Bipolar Argumentation* (Zhu et al., `arXiv:2508.20131`).

### Mathematical Formulation

For each major claim in the report, build a **Quantitative Bipolar Argumentation Framework (QBAF)**:
- **Nodes** $A = \{a_0, a_1, \dots, a_k\}$ where $a_0$ is the target claim and $a_1 \dots a_k$ are retrieved evidence arguments.
- **Base scores** $\beta(a) \in [0, 1]$: initialized from the claim prior (default `0.5`) and source credibility/persona-fit score.
- **Signed edges:** Adjacency matrix $G \in \{-1, 0, 1\}^{|A| \times |A|}$ where $+1$ is a **support** (`Sup`) edge and $-1$ is an **attack** (`Att`) edge (including evidence-to-evidence attacks when two sources contradict each other).

Compute final dialectical acceptability $\sigma(a) \in [0, 1]$ deterministically using **Quadratic Energy (QE) / damped gradual semantics**:

For each iteration $t = 1 \dots T$ (default $T = 25$, convergence tolerance $\epsilon = 10^{-5}$):

$$
E(a) = \sum_{b \in \text{Sup}(a)} w_b \sigma^{(t-1)}(b) - \sum_{c \in \text{Att}(a)} w_c \sigma^{(t-1)}(c)
$$

$$
\sigma^{(t)}(a) = \begin{cases}
\beta(a) + (1 - \beta(a)) \cdot \dfrac{E(a)^2}{1 + E(a)^2} & \text{if } E(a) \ge 0 \\[10pt]
\beta(a) - \beta(a) \cdot \dfrac{E(a)^2}{1 + E(a)^2} & \text{if } E(a) < 0
\end{cases}
$$

Where $w_b \in [0, 1]$ is the user-controllable trust weight (default `1.0`; `0.0` when muted in the UI).

### TypeScript Interface

```ts
export type ArgumentPolarity = 'support' | 'attack';

export interface QBAFNode {
  id: string;
  label: string;
  kind: 'claim' | 'evidence';
  baseScore: number; // β(a) in [0, 1]
  domain?: string;
  url?: string;
  muted?: boolean; // interactive UI override
}

export interface QBAFEdge {
  from: string;
  to: string;
  polarity: ArgumentPolarity; // interactive UI can flip support <-> attack
  weight?: number; // default 1.0
}

export interface QBAFGraph {
  claimId: string;
  nodes: QBAFNode[];
  edges: QBAFEdge[];
}

export interface QBAFResult {
  claimId: string;
  strengths: Record<string, number>; // nodeId -> σ(a) in [0, 1]
  verdict: 'accepted' | 'contested' | 'rejected';
  strongestSupport?: { nodeId: string; label: string; strength: number };
  strongestAttack?: { nodeId: string; label: string; strength: number };
  explanation: string;
}

export function solveQBAF(graph: QBAFGraph, maxIter = 25, tol = 1e-5): QBAFResult {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const strengths: Record<string, number> = {};

  for (const node of graph.nodes) {
    strengths[node.id] = node.muted ? 0 : Math.max(0, Math.min(1, node.baseScore));
  }

  for (let iter = 0; iter < maxIter; iter++) {
    let maxDelta = 0;
    const next: Record<string, number> = { ...strengths };

    for (const node of graph.nodes) {
      if (node.muted) {
        next[node.id] = 0;
        continue;
      }

      let energy = 0;
      for (const edge of graph.edges) {
        if (edge.to !== node.id) continue;
        const src = nodeMap.get(edge.from);
        if (!src || src.muted) continue;
        const w = edge.weight ?? 1;
        const sign = edge.polarity === 'support' ? 1 : -1;
        energy += sign * w * strengths[edge.from];
      }

      const b = Math.max(0, Math.min(1, node.baseScore));
      const e2 = energy * energy;
      const damp = e2 / (1 + e2);
      const updated = energy >= 0 ? b + (1 - b) * damp : b - b * damp;

      maxDelta = Math.max(maxDelta, Math.abs(updated - strengths[node.id]));
      next[node.id] = updated;
    }

    Object.assign(strengths, next);
    if (maxDelta < tol) break;
  }

  const claimStrength = strengths[graph.claimId] ?? 0.5;
  const verdict =
    claimStrength >= 0.62 ? 'accepted' : claimStrength <= 0.38 ? 'rejected' : 'contested';

  let strongestSupport: QBAFResult['strongestSupport'];
  let strongestAttack: QBAFResult['strongestAttack'];

  for (const edge of graph.edges) {
    if (edge.to !== graph.claimId) continue;
    const src = nodeMap.get(edge.from);
    if (!src || src.muted) continue;
    const s = strengths[src.id] ?? 0;

    if (edge.polarity === 'support' && (!strongestSupport || s > strongestSupport.strength)) {
      strongestSupport = { nodeId: src.id, label: src.label, strength: s };
    }
    if (edge.polarity === 'attack' && (!strongestAttack || s > strongestAttack.strength)) {
      strongestAttack = { nodeId: src.id, label: src.label, strength: s };
    }
  }

  const supText = strongestSupport ? `"${strongestSupport.label}" (${strongestSupport.strength.toFixed(2)})` : 'none';
  const attText = strongestAttack ? `"${strongestAttack.label}" (${strongestAttack.strength.toFixed(2)})` : 'none';
  const explanation = `Claim ${verdict} (${claimStrength.toFixed(2)}) — strongest support: ${supText}; strongest attack: ${attText}.`;

  return { claimId: graph.claimId, strengths, verdict, strongestSupport, strongestAttack, explanation };
}
```

### Verification Tests
- **No edges:** Claim retains exact $\sigma(a_0) = \beta(a_0)$.
- **Monotonicity:** Adding or strengthening a `support` edge strictly increases $\sigma(a_0)$; muting an `attack` edge strictly increases $\sigma(a_0)$.
- **Boundedness:** Output stays strictly in $[0, 1]$ even with 20+ strong attackers.

---

## 3. Calibrated Yager Evidential Ignorance vs. Conflict Fusion

**File:** `src/lib/aria/evidentialFusion.ts`  
**Research basis:** *Evidential Graph Reasoning for LLM Factuality* (`arXiv:2612.06456`, Findings of EACL 2027) and *Calibrated Trust, Not Sharper Prediction* (`arXiv:2608.14617`, Jul 2026).

### 3.1 Mathematical Formulation (Yager’s Rule)

Over the binary frame of discernment $\Theta = \{\text{Confirmed} (C), \text{Refuted} (R)\}$, each evidence item yields a **Basic Belief Assignment (BBA)** discounted by its effective reliability $\alpha^{\text{eff}}_i \in [0, 1]$:

- If source supports the claim: $m_i(C) = \alpha^{\text{eff}}_i$, $m_i(R) = 0$, $m_i(\Theta) = 1 - \alpha^{\text{eff}}_i$.
- If source attacks the claim: $m_i(C) = 0$, $m_i(R) = \alpha^{\text{eff}}_i$, $m_i(\Theta) = 1 - \alpha^{\text{eff}}_i$.

Fuse two BBAs $m_1, m_2$ using **Yager’s Combination Rule**, which explicitly routes contradiction mass $K$ into **Ignorance** $m(\Theta)$ instead of hiding it via normalization:

$$
K = m_1(C) m_2(R) + m_1(R) m_2(C)
$$

$$
m_{1 \oplus 2}(C) = m_1(C) m_2(C) + m_1(C) m_2(\Theta) + m_1(\Theta) m_2(C)
$$

$$
m_{1 \oplus 2}(R) = m_1(R) m_2(R) + m_1(R) m_2(\Theta) + m_1(\Theta) m_2(R)
$$

$$
m_{1 \oplus 2}(\Theta) = m_1(\Theta) m_2(\Theta) + K
$$

Track **cumulative peak conflict** $K_{\text{total}} = 1 - \prod_i (1 - K_i)$ separately from residual ignorance $m(\Theta)$.

### 3.2 Extension 3A: Correlation- & Chain-Length-Calibrated Discounting

Recent evaluation (`arXiv:2608.14617`) shows that naively chaining LLM evidence scores into sequential Dempster–Shafer fusion **more than doubles calibration error (ECE from ~0.16 to ~0.46)** via prior-mismatch compounding on long evidence chains. To fix this, replace raw Shafer discount $\alpha_i = s_i r_i$ with a two-factor calibrated discount computed across the claim’s $m$ retrieved BBAs:

$$
\alpha^{\text{eff}}_i = \alpha_i \cdot \underbrace{\frac{1}{1 + \eta \sum_{j \ne i} \rho_{ij}}}_{\text{continuous redundancy damping}} \cdot \underbrace{m^{-\beta}}_{\text{chain-length tempering}}
$$

where $\rho_{ij} = 1 - d_J(m_i, m_j) \in [0, 1]$ is derived from the pairwise **Jousselme distance** between source BBAs $m_i$ and $m_j$. For the binary frame $\{C, R, \Theta\}$ with Jaccard similarity matrix $D$ ($D_{C,\Theta} = D_{R,\Theta} = \frac{1}{2}$, $D_{C,R} = 0$, diagonal $1$):

$$
d_J(m_i, m_j) = \sqrt{\tfrac{1}{2}(m_i - m_j)^\top D (m_i - m_j)}
$$

Two echoing sources with near-identical mass assignments yield $\rho_{ij} \approx 1$ and continuously damp each other; two strongly *opposing* sources yield high $d_J$ ($\rho_{ij} \approx 0$) and keep full weight so conflict $K$ stays honest. Fit $(\eta, \beta)$ once on a small held-out calibration table of ~50–100 verified claim pairs in Supabase by minimizing **Brier score / ECE** via grid search.

### TypeScript Interface

```ts
export interface EvidentialInput {
  sourceId: string;
  polarity: 'support' | 'attack';
  strength: number; // [0, 1] extraction confidence
  reliability: number; // [0, 1] source credibility
}

export interface BBA {
  confirmed: number; // m(C)
  refuted: number; // m(R)
  ignorance: number; // m(Θ) including routed conflict
}

export interface EvidentialCalibrationParams {
  eta: number; // redundancy damping weight (default 0.35)
  beta: number; // chain-length tempering exponent (default 0.25)
}

export interface EvidentialVerdict {
  beliefConfirmed: number;
  beliefRefuted: number;
  conflict: number; // explicit contradiction mass K
  ignorance: number; // epistemic uncertainty m(Θ)
  shouldAbstain: boolean;
  label: 'verified_support' | 'verified_refute' | 'high_conflict' | 'insufficient_evidence';
}

export interface CalibratedEvidentialResult {
  raw: EvidentialVerdict;
  calibrated: EvidentialVerdict;
  effectiveDiscounts: Record<string, number>;
}

export function jousselmeDistance(a: BBA, b: BBA): number {
  const dc = a.confirmed - b.confirmed;
  const dr = a.refuted - b.refuted;
  const dt = a.ignorance - b.ignorance;
  // Binary frame Jaccard matrix D: diag = 1, D(C,Θ) = D(R,Θ) = 0.5, D(C,R) = 0
  const quad = dc * dc + dr * dr + dt * dt + dc * dt + dr * dt;
  return Math.sqrt(Math.max(0, 0.5 * quad));
}

function toRawBBA(item: EvidentialInput): BBA {
  const d = Math.max(0, Math.min(1, item.strength * item.reliability));
  return item.polarity === 'support'
    ? { confirmed: d, refuted: 0, ignorance: 1 - d }
    : { confirmed: 0, refuted: d, ignorance: 1 - d };
}

function runYagerLoop(
  items: Array<{ bba: BBA }>,
  abstentionThreshold: number
): EvidentialVerdict {
  let m: BBA = { confirmed: 0, refuted: 0, ignorance: 1 };
  let cumulativeConflict = 0;

  for (const { bba: next } of items) {
    const k = m.confirmed * next.refuted + m.refuted * next.confirmed;
    const confirmed =
      m.confirmed * next.confirmed + m.confirmed * next.ignorance + m.ignorance * next.confirmed;
    const refuted =
      m.refuted * next.refuted + m.refuted * next.ignorance + m.ignorance * next.refuted;
    const ignorance = m.ignorance * next.ignorance + k;

    m = { confirmed, refuted, ignorance };
    cumulativeConflict = 1 - (1 - cumulativeConflict) * (1 - k);
  }

  const label: EvidentialVerdict['label'] =
    cumulativeConflict >= 0.35
      ? 'high_conflict'
      : m.ignorance >= abstentionThreshold
        ? 'insufficient_evidence'
        : m.confirmed >= m.refuted
          ? 'verified_support'
          : 'verified_refute';

  return {
    beliefConfirmed: m.confirmed,
    beliefRefuted: m.refuted,
    conflict: cumulativeConflict,
    ignorance: m.ignorance,
    shouldAbstain: label === 'insufficient_evidence' || label === 'high_conflict',
    label,
  };
}

export function fuseYager(
  inputs: EvidentialInput[],
  abstentionThreshold = 0.55
): EvidentialVerdict {
  return runYagerLoop(
    inputs.map((item) => ({ bba: toRawBBA(item) })),
    abstentionThreshold
  );
}

export function fuseYagerCalibrated(
  inputs: EvidentialInput[],
  params: EvidentialCalibrationParams = { eta: 0.35, beta: 0.25 },
  abstentionThreshold = 0.55
): CalibratedEvidentialResult {
  const m = inputs.length;
  const rawBBAs = inputs.map(toRawBBA);
  const raw = runYagerLoop(
    rawBBAs.map((bba) => ({ bba })),
    abstentionThreshold
  );

  const effectiveDiscounts: Record<string, number> = {};
  const lengthFactor = m > 0 ? Math.pow(m, -params.beta) : 1;

  const calibratedBBAs = inputs.map((item, i) => {
    let simSum = 0;
    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      simSum += 1 - jousselmeDistance(rawBBAs[i], rawBBAs[j]);
    }
    const alphaRaw = Math.max(0, Math.min(1, item.strength * item.reliability));
    const alphaEff = (alphaRaw / (1 + params.eta * simSum)) * lengthFactor;
    effectiveDiscounts[item.sourceId] = alphaEff;

    const bba: BBA =
      item.polarity === 'support'
        ? { confirmed: alphaEff, refuted: 0, ignorance: 1 - alphaEff }
        : { confirmed: 0, refuted: alphaEff, ignorance: 1 - alphaEff };
    return { bba };
  });

  const calibrated = runYagerLoop(calibratedBBAs, abstentionThreshold);
  return { raw, calibrated, effectiveDiscounts };
}
```

### Verification Tests
- **No evidence (`[]`):** `ignorance === 1`, `conflict === 0`, `label === 'insufficient_evidence'`.
- **Two strong contradicting sources** (`0.9` support vs `0.9` attack): `raw.conflict === 0.81`, `raw.label === 'high_conflict'`, `raw.shouldAbstain === true`.
- **Jousselme redundancy damping:** Given 5 identical weak supporters (`0.5` support), assert `calibrated.beliefConfirmed < raw.beliefConfirmed` while `calibrated.ignorance > raw.ignorance`.
- **Conflict preservation:** Given 1 strong supporter (`0.9`) vs. 1 strong attacker (`0.9`), assert `jousselmeDistance` is high (`> 0.8`) so `rho` stays low and conflict is not damped away by redundancy.

---

## 4. React, Recharts & Radix UI Integration

Create three lightweight, accessible UI components under `src/components/aria/`:

1. **`MaxShapleySourceChart.tsx`**
   - Uses Recharts `ResponsiveContainer`, `BarChart`, `Bar`, `ErrorBar`, `XAxis`, `YAxis`, and `Tooltip`.
   - Renders each cited domain sorted by `sharePct`, with **5th/95th bootstrap error bars** from `computeMaxShapleyBootstrap()`, a badge showing `uniqueKeypoints` (e.g., `2 unique`), and a subtle `"Rank tie"` indicator when the source appears in `unstablePairs`.
2. **`EpistemicMeter.tsx`**
   - Uses a compact horizontal Recharts stacked `BarChart` displaying `Belief` (emerald), `Conflict (K)` (amber), and `Ignorance` (slate), with a toggle comparing **Raw vs. Calibrated** fusion from `fuseYagerCalibrated()`.
   - Displays a Radix `Alert`/badge when `shouldAbstain === true` (`"High source conflict"` or `"Insufficient evidence"`).
3. **`ContestableGraphPanel.tsx`**
   - Wraps claims in a Radix `Accordion` or `Tabs`.
   - Lists each evidence node targeting the claim with:
     - Radix `Switch` to **mute/unmute** the source (`muted: true/false`).
     - Button to **flip polarity** (`support` ↔ `attack`).
   - Calls `solveQBAF()` inside `useMemo()` so the claim verdict (`accepted` / `contested` / `rejected`), strength meter, and `explanation` string update **instantaneously in the browser with zero API calls**.

---

## Implementation Checklist

- [ ] Add `src/lib/aria/maxShapley.ts` with `computeMaxShapley`, `computeMaxShapleyBootstrap`, and `distillPersonaWeightsKL`, plus unit tests.
- [ ] Add `src/lib/aria/qbaf.ts` and unit tests verifying monotonicity and boundedness.
- [ ] Add `src/lib/aria/evidentialFusion.ts` with `jousselmeDistance`, `fuseYager`, and `fuseYagerCalibrated`, plus unit tests for conflict separation, redundancy damping, and chain-length tempering.
- [ ] Wire `distillPersonaWeightsKL()` into the local browser persona-ranker update step after each completed run.
- [ ] Add structured keypoint & argument-edge extraction to the report generation pipeline in `src/lib/aria/`.
- [ ] Create `MaxShapleySourceChart.tsx`, `EpistemicMeter.tsx`, and `ContestableGraphPanel.tsx` in `src/components/aria/`.
- [ ] Run `npm run lint` and `npm run build` to confirm TypeScript strict-mode and Vite bundling pass.

---

## Required `README.md` Update Instructions

After implementing and verifying all three modules, update **`README.md`**:

1. **In `## 🌐 Local MVP`**, replace or extend the sentence *"it does not yet detect unsupported claims or classify source disagreement"* with:
   > ARIA pairs generated reports with three deterministic AI/ML reasoning layers: **MaxShapley** exact $O(m \log m)$ cooperative game-theory attribution (with **bootstrap rank-stability intervals** over judge noise and closed-loop **`KL`-distilled persona weight learning**); a **Quantitative Bipolar Argumentation Framework (QBAF)** solved with damped gradual semantics so users can mute or flip sources live in the browser to contest verdicts without extra LLM calls; and **Jousselme- & chain-length-calibrated Yager evidential fusion** to separate active source **Conflict** from missing-evidence **Ignorance** while curbing multi-evidence overconfidence.
2. **In `## 🏗️ Project Structure`**, confirm `src/lib/aria/` notes the new reasoning modules (`maxShapley.ts`, `qbaf.ts`, `evidentialFusion.ts`) and `src/components/` notes the Recharts/Radix interactive panels.
3. **Optionally add a short `## 🧠 AI & ML Modules` section** linking each module to its underlying papers (`arXiv:2512.05958` for MaxShapley, `arXiv:2508.20131` for ArgRAG/QBAF, `arXiv:2612.06456` for Yager evidential fusion, and `arXiv:2608.14617` for Dempster–Shafer calibration).