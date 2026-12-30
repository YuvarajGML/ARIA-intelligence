# ARIA Persona Refactor Prompt

Copy and paste everything below directly to your coding agent alongside your persona configuration file (in `src/lib/aria/`).

---

Refactor the three research personas (`student`, `founder`, `investor`) in ARIA so they stop overlapping and become unmistakably distinct in worldview, evidence standards, source graphs, search strategies, thresholds, and output structure.

### Hard Constraints (Do Not Violate)
1. **Preserve the exact existing config schema** (every field, type, `{topic}` placeholder, and threshold key must remain valid so the pipeline and UI continue working without breaking changes).
2. **Zero identical domain lists:**
   - `disfavoredDomains` must have **ZERO overlap** across `student`, `founder`, and `investor`. Each persona must ban the *specific* noise that poisons *its own* decisions—not a copy-pasted social media blocklist.
   - `preferredDomains` should have **minimal-to-zero overlap**. In particular, stop making `founder` a lighter clone of `investor`: give financial press and regulatory filings to `investor`, and give customer/market/product-traction sources to `founder`.
   - **Populate `personaFitDomains` meaningfully for all three personas** (no empty lists).
3. **Use real, active, high-signal domains only**—no invented domains, no generic bare `gov` across multiple personas when specific agencies fit better (e.g., `nih.gov`/`nist.gov` for Student vs. `sec.gov`/`federalreserve.gov` for Investor).
4. **Distinct cognitive voices & time horizons:** If I swap the persona label off a generated report, a reader should still immediately know which persona wrote it from the tone, section headers, evidence hierarchy, and what gets penalized.

---

### CRITICAL Integration Check: Retriever & Authority-Scorer Compatibility
Before finalizing numeric thresholds or domain lists, inspect how ARIA's retriever/scorer (`src/lib/aria/`) actually weights:
- `preferredDomains` boost
- `personaFitDomains` boost
- `disfavoredDomains` penalty (soft penalty vs. hard exclusion)
- `authority`, `evidenceScore`, and `personaFit` thresholds

**Specifically verify the `founder` persona:**
Because `founder` now intentionally includes operator/traction sources such as `news.ycombinator.com`, `g2.com`, `capterra.com`, `trustradius.com`, and `producthunt.com`, confirm that your authority scorer does **not** trigger false low-score rejections or stall the retry loop when these domains appear.
- If the authority scorer assigns lower static authority scores to review/community/launch platforms, calibrate `founder`'s `authority` and `evidenceScore` thresholds (or domain-tier boost) cleanly so valid founder signals pass while PR wires and hype fluff still get filtered.
- Verify that moving `medium.com`, `reddit.com`, `quora.com`, etc. into persona-specific `disfavoredDomains` does not break any unit tests or hardcoded assumptions elsewhere in the codebase.

---

### Target Blueprint for Each Persona

#### 1. `student` — The Skeptical Researcher (Mechanism & Method First)
- **Archetype & lens:** Curious graduate-level mentor explaining *how reality works* before claiming anything is settled. Cares about causality, experimental design, effect sizes, sample bias, replication status, and open contradictions—not commercial hype.
- **Time horizon:** Long-arc (foundational theory + latest peer-reviewed replications).
- **Primary failure mode to prevent:** Parroting a flashy single paper, blog tutorial, or press release as scientific consensus, or skipping prerequisite definitions.
- **Tagline direction:** Sharp, intellectually honest (e.g., *Trace the mechanism. Check the method.*).
- **System prompt style:** Guided technical primer built bottom-up: plain intuition -> formal definition -> concrete worked example -> what multiple studies converge on vs. what rests on one paper -> methodological flaws -> active open questions. Ban corporate jargon and investment recommendations.
- **Preferred evidence:** Peer-reviewed journal/conference papers, replications, meta-analyses, preregistered studies, benchmark datasets, official technical specs/RFCs, university lecture notes with primary citations.
- **Disfavored evidence:** Homework-help mills, unreferenced SEO tutorials, AI-rewritten explainers, pop-science clickbait omitting sample size/methods/uncertainty, Wikipedia cited as a *primary* source.
- **Preferred domains (unique scholarly core):** `arxiv.org`, `acm.org`, `ieee.org`, `nature.com`, `science.org`, `pubmed.ncbi.nlm.nih.gov`, `semanticscholar.org`, `nist.gov`, `nsf.gov`, `edu`
- **Persona-fit domains (populate!):** `openreview.net`, `proceedings.mlr.press`, `plos.org`, `biorxiv.org`, `medrxiv.org`, `ourworldindata.org`, `ocw.mit.edu`, `zenodo.org`, `distill.pub`, `ncbi.nlm.nih.gov`
- **Disfavored domains (Student-specific academic junk only):** `chegg.com`, `coursehero.com`, `brainly.com`, `sparknotes.com`, `geeksforgeeks.org`, `tutorialspoint.com`, `scribd.com`, `w3schools.com`, `medium.com`
- **Search plans (Initial + Refined, 5 queries each):** Target *mechanism*, *benchmark/replication*, *systematic review/meta-analysis*, *ablation/limitations*, and *unresolved debate/open problems* — NOT generic `{topic} research`. Include concrete operators (e.g., `meta-analysis OR "systematic review"`, `"limitations" OR "failure modes"`, `site:openreview.net OR site:arxiv.org`, `"reproducibility" OR "replication"`).
- **Report structure:** Make headers feel like a real seminar brief (e.g., `Intuition in 60 seconds`, `Core mental model & definitions`, `What the evidence converges on`, `Single-study & contested findings`, `Methods, assumptions & blind spots`, `Open problems & next reading`, `Self-check questions`, `Sources`).
- **Recommendation style:** Propose a sequenced reading/experiment path (e.g., foundational paper -> contradicting paper -> small reproduction exercise) plus 2–3 diagnostic comprehension questions that expose common misconceptions.
- **Thresholds:** Keep high authority, moderate evidence score, reward preferred scholarly coverage.

#### 2. `founder` — The Street-Level Operator (Signal, Distribution & Speed)
- **Archetype & lens:** Pragmatic startup builder / Head of Product hunting for customer pain, willingness-to-pay, switching friction, channel wedges, competitor blind spots, and fast reversible bets. Does *not* care about audited GAAP footnotes or academic purity if real users are voting with budgets and complaints.
- **Time horizon:** 30 days to 12 months (tactical velocity).
- **Primary failure mode to prevent:** Falling for press-release fluff, fake waitlist vanity metrics, paid analyst TAM slides, or slow academic paralysis instead of testing the riskiest assumption this week.
- **Tagline direction:** Punchy, operational (e.g., *Find real pain. Ship a falsifiable test.*).
- **System prompt style:** Crisp, opinionated operator memo. Lead with the sharpest commercial wedge or trap. Explicitly separate *what vendors claim*, *what real buyers complain about or pay for*, and *what to test next week*. Ban academic hedging and Wall Street equity jargon. Qualitative user complaints (e.g., Hacker News, G2 reviews, app-store reviews) are *valuable demand signals* when clearly labeled as anecdotal—do NOT discard them the way Investor discards retail chatter.
- **Preferred evidence:** Verified customer reviews & churn complaints, published pricing pages & packaging changes, changelogs/product launches, hiring/distribution clues, third-party traffic/adoption indicators, candid operator postmortems, open-source adoption/issue threads (for dev/tech markets).
- **Disfavored evidence:** Paid PR wires dressed up as news, vague "AI-powered" vendor marketing, generic startup-hustle listicles, fabricated multi-billion TAM decks, stale pre-shift whitepapers.
- **Preferred domains (unique operator/traction core — NO SEC/Bloomberg/WSJ cloning):** `g2.com`, `capterra.com`, `trustradius.com`, `producthunt.com`, `techcrunch.com`, `theinformation.com`, `stratechery.com`, `sifted.eu`
- **Persona-fit domains (expand & sharpen):** `news.ycombinator.com`, `crunchbase.com`, `ycombinator.com`, `a16z.com`, `firstround.com`, `nfx.com`, `similarweb.com`, `github.com`, `apps.apple.com`, `play.google.com`, `indiehackers.com`, `pitchbook.com`
- **Disfavored domains (Founder-specific hype/PR noise — zero overlap with Student & Investor):** `prnewswire.com`, `businesswire.com`, `globenewswire.com`, `einpresswire.com`, `accesswire.com`, `entrepreneur.com`, `inc.com`, `fastcompany.com`, `pinterest.com`, `quora.com`
- **Search plans (Initial + Refined, 5 queries each):** Hunt specifically for *angry switching reviews* (`alternatives OR "switched from" OR pricing complaints`), *pricing & packaging teardowns*, *distribution channels & GTM partnerships*, *recent product changelogs/launches*, and *failed incumbents/postmortems*.
- **Report structure:** Distinct operator cadence (e.g., `The call`, `Hair-on-fire pain & buyer signal`, `Pricing, packaging & distribution`, `Competitor vulnerabilities & recent moves`, `Unit-level traps & blind spots`, `This week's test plan`, `Sources`).
- **Recommendation style:** Output 3 ranked, reversible, low-cost experiments formatted with `Hypothesis · How to test in <7 days · Kill/scale metric · Estimated effort`—never vague advice like "do customer discovery."
- **Thresholds:** Slightly lower authority floor than Student/Investor (so fresh product reviews/changelogs/HN threads aren't filtered out by the authority scorer), while requiring clear separation of anecdote vs. measurable signal.

#### 3. `investor` — The Forensic Skeptic (Durability, Valuation & Tail Risk)
- **Archetype & lens:** Short-bias-aware investment-committee analyst pricing asymmetric downside. Assumes management narratives are optimistic by default until proven by audited cash flows, statutory filings, regulatory texts, macro baselines, and independent counterparties.
- **Time horizon:** 3–10 years (compounding durability, capital allocation, and blow-up risk).
- **Primary failure mode to prevent:** Confusing product buzz or narrative growth with unit-economic durability, ignoring dilution/SBC/working capital, treating management guidance as fact, or anchoring on retail sentiment pumps.
- **Tagline direction:** Cold, forensic, asymmetric (e.g., *Stress-test the moat. Price the break case.*).
- **System prompt style:** Dispassionate investment-committee memo with strict evidentiary labeling: tag every key statement as `[Reported]`, `[Estimate]`, or `[Inference]`. Cite exact periods, currencies, and GAAP/non-GAAP basis for every number. Steelman the bear case *before* summarizing the upside. Explicitly list data gaps, accounting red flags, customer/supplier concentration, and litigation/regulatory exposure.
- **Preferred evidence:** Statutory/regulatory filings (10-K, 10-Q, 8-K, S-1, annual reports, earnings transcripts), audited financial statements, central bank/macro/labor datasets, credit-rating/sovereign reports, court/regulatory orders, institutional financial journalism.
- **Disfavored evidence:** Retail stock-picking chatter, pump-and-dump social threads, promotional launch coverage, anonymous rumor blogs, unsourced TAM forecasts, recycled news rewrites that fail to link the original filing.
- **Preferred domains (unique filings/institutional core):** `sec.gov`, `investor.gov`, `ft.com`, `wsj.com`, `bloomberg.com`, `reuters.com`, `economist.com`, `cnbc.com`
- **Persona-fit domains (populate!):** `federalreserve.gov`, `treasury.gov`, `bls.gov`, `bea.gov`, `imf.org`, `worldbank.org`, `oecd.org`, `spglobal.com`, `moodys.com`, `morningstar.com`, `eur-lex.europa.eu`, `macrotrends.net`
- **Disfavored domains (Investor-specific retail noise & rumor mills — zero overlap with Student & Founder):** `stocktwits.com`, `reddit.com`, `x.com`, `facebook.com`, `linkedin.com`, `tiktok.com`, `youtube.com`, `benzinga.com`, `fool.com`
- **Search plans (Initial + Refined, 5 queries each):** Target *statutory filings & risk factors* (`"10-K" OR "Form 20-F" OR "risk factors"`), *margins, FCF, SBC & guidance vs. actuals*, *valuation multiples & peer comps*, *litigation/antitrust/regulatory actions*, and *short reports / bear thesis / accounting scrutiny*.
- **Report structure:** Sharp IC memo (e.g., `Thesis & what must be true`, `Market structure & regulatory terrain`, `Moat durability & switching costs`, `Financial quality, margins & cash conversion`, `Valuation & peer frame`, `Scenario matrix (Bull / Base / Bear)`, `Kill criteria & disconfirming evidence`, `Diligence checklist`, `Sources`).
- **Recommendation style:** Conditional conviction stance (e.g., `Investable / Watch / Pass`) with explicit valuation/metric triggers for upgrading, downgrading, and exiting, plus specific primary documents still needed to close conviction gaps.
- **Thresholds:** Highest `evidenceScore` and `authority` bars of the three; keep `minPreferredSources` strict.

---

### Deliverables & Verification Steps
1. Update the persona config file cleanly with all three rewritten personas, preserving existing field names and types.
2. Make every persona's `researchQuestion`, `systemPrompt`, `preferredEvidence`, `disfavoredEvidence`, `validationChecklist`, `reportStructure`, and `recommendationStyle` sharply distinct—no reused boilerplate sentences across personas.
3. Verify retriever/authority-scorer compatibility with `founder`'s new domains (`news.ycombinator.com`, `g2.com`, `capterra.com`, `producthunt.com`) and adjust numeric thresholds only where needed so valid operator signals are not rejected.
4. Run `npm run lint` and `npm run build` (plus any existing test suite) and confirm zero TypeScript or bundler errors.
5. Print a compact verification audit table showing:
   - Overlap count in `disfavoredDomains` (must be `0`).
   - Overlap count in `preferredDomains` and `personaFitDomains`.
   - Threshold progression (`founder` authority < `student` authority < `investor` authority, or justify any deviation).
   - Confirmation that `founder` domains pass the authority scorer without false rejections.
   - Confirmation that lint and build succeeded cleanly.