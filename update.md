# ARIA Project Update

Updated: December 30, 2026

This document records the current ARIA MVP capabilities and the major research, reasoning, and reporting improvements added to the project. For setup, scripts, deployment notes, and the technology stack, see [README.md](./README.md).

## Research personas

- **Research contracts:** Student, Founder, Investor, and Custom define a research question, search plan, preferred and disfavored evidence, source-quality rules, validation checklist, report structure, and recommendation style. The Personas page exposes the built-in contracts.
- **Distinct research strategies:** Student research emphasizes mechanisms, methods, replication, and scholarly evidence. Founder research emphasizes customer needs, traction, pricing, and distribution. Investor research emphasizes filings, cash flows, valuation, and downside risk.
- **Adaptive search planning:** Searches are selected one at a time. After each result, ARIA reevaluates information gain using uncovered evidence angles, validation gaps, persona fit, query novelty, and the observed yield of similar queries.
- **Bounded, focused retries:** Research depth controls search budgets, evidence targets, and validation thresholds. Failed evidence checks guide follow-up research; retries avoid prior queries and can emphasize source diversity. Search limits remain bounded.
- **Negative-query frontier:** During a run, low-credibility, duplicate-heavy, and zero-novel-evidence searches are recorded. Similar dead-end queries are penalized or skipped in later planning.
- **Search-provider recovery:** When Serper rejects a query with HTTP 400, ARIA makes one retry using a simplified query. Upstream error details are surfaced when the fallback also fails.

The adaptive search policy is a transparent heuristic, not a trained contextual bandit. It does not yet classify source disagreement.

## Evidence quality and personalization

- **Evidence ranking:** Results are canonicalized and deduplicated, then ranked using corpus-aware BM25 relevance and a persona-weighted ensemble of source credibility, freshness, content quality, persona fit, and (when available) feedback-trained preference.
- **Evidence diversity:** Secondary pages that rewrite or attribute the same primary source are clustered using attribution detection and 5-gram similarity, so duplicated reporting does not count as independent evidence. Final selection also limits publisher concentration when alternatives are available.
- **Persona-aware freshness and source policy:** Ranking applies persona-specific freshness horizons and preferred/disfavored source guidance rather than using one global evidence policy.
- **Local preference learning:** Evidence ratings train a pairwise preference ranker separately for each persona. Validated feedback models can influence later runs. Feedback is stored in the current browser and is not shared across users. The closest-scored evidence pair is offered as a quick comparison prompt; holdout accuracy is labeled an early estimate until at least 10 pairs are evaluated.
- **Evidence transparency:** Evidence cards show relevance, authority, freshness, quality, and persona-fit signals, along with controls for providing feedback.

## Report generation and validation

- **Persona-led report generation:** The report request includes the selected persona's decision question, evidence policy, validation checklist, recommendation style, required section headings, and a depth-based length target. Reports cite the supplied evidence and end with source titles and URLs.
- **One report-generation attempt:** ARIA generates one report draft per run. It does not make a follow-up provider request to rewrite a structurally incomplete report or repair numeric claims. This avoids report-refinement loops and keeps the original generated report.
- **Internal quality checks:** Required sections, order, citations, depth, and cited numeric values are checked internally. The numeric verifier compares reported figures with the cited source snippets, allowing a 1.5% tolerance for scaled values and requiring exact years. These checks do not trigger another report-generation call.
- **Quiet validation UI:** Report-quality warnings and issue details are not displayed in the run page or live event stream. Evidence-gathering retries remain enabled and are separate from report generation.
- **Provider timeout:** Gemini and Groq report-provider requests have a 90-second timeout.
- **Export and delivery:** Reports render as Markdown. Completed reports can be printed or saved as PDF through the browser; Discord delivery attaches the complete report as a Markdown file.

## Reasoning and AI/ML features

- **MaxShapley source attribution:** Computes exact cooperative-game attribution in `O(m log m)` for the supported model, reports bootstrap rank-stability intervals, and supports KL-distilled persona-weight learning.
- **QBAF argumentation:** Builds a Quantitative Bipolar Argumentation Framework and evaluates it with damped gradual semantics. Users can mute or flip sources in the browser to contest the argument without another LLM call.
- **Yager evidential fusion:** Combines evidence while distinguishing active conflict from missing-evidence ignorance. Jousselme redundancy and chain-length calibration help limit overconfidence from correlated evidence.
- **Novelty clustering and numeric verification:** Echo-source clustering and cited-number checks provide deterministic, source-grounded checks alongside the generated report.

## Verification

The latest implementation check completed with a successful production build, targeted ESLint, `git diff --check`, and all 40 ARIA tests passing. The build reports an existing large client-chunk advisory.
