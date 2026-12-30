# ARIA Test Results

Date: 2026-12-30

## Summary

- Production build: passed.
- TypeScript check: passed.
- `git diff --check`: passed.
- Route, API validation, SSE, report streaming, reasoning-event, and active pairwise-weight checks: passed.
- All 20 persona/depth combinations generated a report after transient Groq rate-limit cases were rerun sequentially.
- Critic validation passed for 10 of 20 combinations. Custom passed at every depth; Founder failed validation at every depth.
- Recommendation-policy tests: 3/3 passed.
- Full ARIA test collection: 38/40 tests passed; 2 files could not start under Node's strip-only TypeScript runner because they use parameter properties.

## Live matrix

Topics used:

- Student: Retrieval augmented generation evaluation methods and reproducibility benchmarks
- Founder: Cursor enterprise pricing customer switching complaints and distribution channels
- Investor: Microsoft 10-K cloud AI capital allocation and valuation risk
- Custom: Open source LLM licensing changes and practical implications

| Persona | Depth | Report | Critic | Notes |
| --- | ---: | --- | --- | --- |
| Student | 1 | Worked | Fail | Confidence/source diversity below policy |
| Student | 2 | Worked | Pass | — |
| Student | 3 | Worked | Pass | — |
| Student | 4 | Worked | Pass | — |
| Student | 5 | Worked | Pass | — |
| Founder | 1 | Worked | Fail | Low persona fit; no preferred source |
| Founder | 2 | Worked | Fail | Low confidence/persona fit |
| Founder | 3 | Worked | Fail | Persona fit below 18% |
| Founder | 4 | Worked | Fail | Persona fit below 18% |
| Founder | 5 | Worked | Fail | Persona fit below 18% |
| Investor | 1 | Worked | Fail | Low persona fit, quality, and preferred sources |
| Investor | 2 | Worked | Fail | Low persona fit and evidence quality |
| Investor | 3 | Worked | Pass | — |
| Investor | 4 | Worked | Fail | Low persona fit and evidence quality |
| Investor | 5 | Worked | Fail | Low persona fit and evidence quality |
| Custom | 1 | Worked | Pass | — |
| Custom | 2 | Worked | Pass | — |
| Custom | 3 | Worked | Pass | — |
| Custom | 4 | Worked | Pass | — |
| Custom | 5 | Worked | Pass | — |

`Worked` means the pipeline completed and generated a report. `Critic Fail` means the evidence did not satisfy every validation gate; the current engine still proceeds to report generation after the final critic failure.

## Connector tests

| Connector | Result | Details |
| --- | --- | --- |
| Serper | Passed | Live search returned results. |
| Groq | Passed | Valid key generated reports. Concurrent stress initially hit HTTP 429 TPM limits; sequential retries passed. |
| Discord | Passed | One labeled smoke-test report was delivered; delivery status was `sent`. |


## Feature checks

- Evidence ranking, persona-aware scoring, feedback personalization, active pairwise weights, retries, negative-query handling, report streaming, and SSE replay were exercised.
- Completed runs contained `reasoning.analyze` events used by MaxShapley, evidential fusion, and QBAF panels.
- Route pages `/`, `/personas`, `/settings`, and `/deliveries` returned HTTP 200.
- Invalid search requests correctly returned HTTP 400 responses.
- Discord delivery records appeared in run state and the delivery-log path. GitHub, email, and Notion are outside the current product scope.

## Recommendation-system check

- Evidence targets and retry budgets scale correctly by persona and depth.
- Failed recommendations produce focused retry gaps for evidence, source diversity, preferred sources, authority, persona fit, and quality.
- A complete persona-specific evidence set is accepted.
- Live results matched the policy: 10/20 matrix combinations passed all critic gates; failures were driven by low persona fit, preferred-source coverage, evidence quality, confidence, or source diversity rather than report-provider errors.

## Findings

1. The engine generates a report even after the final critic verdict is `FAIL`, although the verdict says the report is not validated.
2. Concurrent runs can exceed Groq's 8,000-token-per-minute limit and fail with HTTP 429. Sequential runs passed.
3. ESLint currently reports 114 existing Prettier errors and 6 warnings.
4. The update note claims 40 ARIA tests passed. The available Node runner executed 38 tests successfully; `connectors.test.ts` and `negativeFrontier.test.ts` could not start because Node strip-only mode does not support TypeScript parameter properties.
