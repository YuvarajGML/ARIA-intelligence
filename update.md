# ARIA Update

Updated: December 12, 2026

## Current Features

- **Persona-specific research contracts:** Student, Founder, Investor, and Custom each define a research question, initial and retry search plans, preferred and disfavored evidence and domains, source-quality thresholds, ranking weights, validation checklist, report sections, and recommendation style. The Personas page presents these contracts.
- **Evidence ranking and recommendations:** Research results are deduplicated and ranked using corpus-aware BM25 relevance, reciprocal-rank fusion across credibility, freshness, content quality, and persona-fit signals, plus persona-specific weights. Preferred and disfavored sources affect quality scoring, while relevance domains guide persona fit. Selection limits over-reliance on a single publisher when alternatives are available.
- **Depth-aware research and validation:** Depth affects the number of search angles, recommended evidence target, and retry budget. Validation checks confidence, evidence quantity and quality, source diversity, query coverage, authority, persona fit, and preferred-source representation. Failed checks guide focused follow-up searches.
- **Feedback-trained personalization:** Users can mark evidence useful or not useful. Feedback is stored in the current browser and used to train a separate pairwise ranking model for each persona after enough examples are collected. The model includes a chronological holdout pairwise-accuracy measure and is used on a subsequent research run.
- **Persona-led reporting:** Report generation uses the persona’s decision question, evidence policy, validation checklist, recommendation style, required sections, and depth-based word budget. Generated reports are checked for required sections and order, citations, sources, and depth-appropriate length; one refinement pass is available when validation finds issues.
- **PDF export:** Completed reports include a **Save as PDF** option that opens the browser print dialog.
- **Evidence transparency:** Evidence cards show relevance, authority, recency, quality, and persona-fit scores, with feedback controls for ranking personalization.

## Verification

The current implementation passed 22 ARIA tests, TypeScript checking, targeted ESLint, diff checks, and a production build.
