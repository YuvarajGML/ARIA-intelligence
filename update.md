# ARIA Update

Updated: December 12, 2026

## Current Features

- **Persona-specific research contracts:** Student, Founder, Investor, and Custom each define a research question, initial and retry search plans, preferred and disfavored evidence and domains, source-quality thresholds, ranking weights, validation checklist, report sections, and recommendation style. The Personas page presents these contracts.
- **Evidence ranking and recommendations:** Research results are deduplicated and ranked using corpus-aware BM25 relevance, reciprocal-rank fusion across credibility, freshness, content quality, and persona-fit signals, plus persona-specific weights. Preferred and disfavored sources affect quality scoring, while relevance domains guide persona fit. Selection limits over-reliance on a single publisher when alternatives are available.
- **Adaptive information-gain research planning:** ARIA selects search queries one at a time and re-scores the next angle after each result. A transparent heuristic estimates information gain per Serper request using validation gaps, persona fit, angle terms not yet represented in evidence, query novelty, and observed unique-evidence/source yield from similar earlier searches. Retries avoid previously issued queries and can exclude up to three common domains when source diversity is a failed check. Search count remains bounded by the existing depth and retry budgets. This is an explainable online policy, not yet a trained contextual bandit; it uses evidence snippets and validation gaps, and does not yet identify unsupported claims or classify source disagreement.
- **Depth-aware research and validation:** Depth affects the number of search angles, recommended evidence target, and retry budget. Validation checks confidence, evidence quantity and quality, source diversity, query coverage, authority, persona fit, and preferred-source representation. Failed checks guide focused follow-up searches.
- **Feedback-trained personalization:** Users can mark evidence useful or not useful. Feedback is stored in the current browser and used to train a separate pairwise ranking model for each persona after enough examples are collected. The validated model is passed to the research pipeline for subsequent runs. Its chronological holdout estimate is labeled as early when it has fewer than 10 evaluated pairs.
- **Persona-led reporting:** Report generation uses the persona’s decision question, evidence policy, validation checklist, recommendation style, required sections, and depth-based word budget. Generated reports are checked for required sections and order, citations, sources, and depth-appropriate length; one refinement pass is available when validation finds issues.
- **PDF export:** Completed reports include a **Save as PDF** option that opens the browser print dialog.
- **Evidence transparency:** Evidence cards show relevance, authority, recency, quality, and persona-fit scores, with feedback controls for ranking personalization.

## Verification

The current implementation passed 22 ARIA tests, TypeScript checking, targeted ESLint, and a production build.
