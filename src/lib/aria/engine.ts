// Multi-agent research engine. Server-only.
// Researcher → Validator → Critic (maybe retry) → Synthesizer → Deliverer.
import { createHash } from "node:crypto";
import { PERSONAS } from "./personas";
import { deliver, serperSearch } from "./connectors";
import { pushEvent, setStatus, getRun, getReport } from "./store";
import type { AgentName, AriaEvent, Channel, Evidence, RunRequest } from "./types";
import {
  assessConfidence,
  canonicalEvidenceUrl,
  rankEvidence,
  scoreEvidence,
  type EvidenceCandidate,
} from "./evidence-scoring";
import { rankAdaptiveQueries, type SearchOutcome } from "./search-planning";
import {
  getRecommendationPolicy,
  getRetryFocus,
  validateRecommendations,
} from "./recommendation-policy";
import { validateReportDraft } from "./report-validation";
import { NegativeFrontier } from "./negativeFrontier";
import { clusterEchoSources } from "./echoCluster";
import { verifyReportNumbers } from "./numericVerifier";
import { extractReasoningModel } from "./reasoning";
import { computeMaxShapley } from "./maxShapley";
import { fuseYagerCalibrated } from "./evidentialFusion";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const jitter = (a: number, b: number) => a + Math.random() * (b - a);
const id = () => Math.random().toString(36).slice(2, 10);

function evidenceId(url: string): string {
  return `ev-${createHash("sha256").update(canonicalEvidenceUrl(url)).digest("hex").slice(0, 12)}`;
}

function getMostCommonDomains(candidates: Map<string, EvidenceCandidate>): string[] {
  const counts = new Map<string, number>();
  for (const candidate of candidates.values()) {
    const domain = new URL(candidate.url).hostname.toLowerCase().replace(/^www\./, "");
    counts.set(domain, (counts.get(domain) ?? 0) + 1);
  }
  return Array.from(counts)
    .sort(
      ([domainA, countA], [domainB, countB]) => countB - countA || domainA.localeCompare(domainB),
    )
    .slice(0, 3)
    .map(([domain]) => domain);
}

function emit(runId: string, e: Record<string, unknown> & { type: AriaEvent["type"] }) {
  pushEvent(runId, { ...(e as object), at: Date.now() } as AriaEvent);
}

async function thinkStream(runId: string, agent: AgentName, text: string) {
  const tokens = text.split(/(\s+)/);
  for (const t of tokens) {
    if (!t) continue;
    emit(runId, { type: "agent.thinking", agent, token: t });
    await sleep(jitter(40, 120));
  }
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  onToken: (token: string) => void,
) {
  const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GOOGLE_GEMINI_API_KEY is not configured.");
  }

  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.4 },
      }),
    },
  );
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Gemini request failed (${res.status}): ${detail || res.statusText}`);
  }
  if (!res.body) throw new Error("Gemini returned an empty response stream.");

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let receivedText = false;
  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;

    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      throw new Error("Gemini returned malformed streaming data.");
    }
    if (!payload || typeof payload !== "object") return;
    const candidates = (
      payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> }
    ).candidates;
    const text = candidates?.[0]?.content?.parts
      ?.map((part) => part.text)
      .filter((part): part is string => typeof part === "string")
      .join("");
    if (text) {
      receivedText = true;
      onToken(text);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      consumeLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
    if (done) break;
  }
  if (buffer.trim()) consumeLine(buffer);
  if (!receivedText) throw new Error("Gemini completed without returning report text.");
}

async function callGroq(
  systemPrompt: string,
  userPrompt: string,
  onToken: (token: string) => void,
) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const model = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.4,
      stream: true,
    }),
  });

  if (!res.ok) {
    const detail = (await res.text()).slice(0, 400);
    throw new Error(`Groq request failed (${res.status}): ${detail || res.statusText}`);
  }
  if (!res.body) throw new Error("Groq returned an empty response stream.");

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let receivedText = false;
  const consumeLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") return;

    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      throw new Error("Groq returned malformed streaming data.");
    }
    if (!payload || typeof payload !== "object") return;
    const choices = (
      payload as {
        choices?: Array<{ delta?: { content?: unknown } }>;
      }
    ).choices;
    const text = choices?.[0]?.delta?.content;
    if (typeof text === "string" && text) {
      receivedText = true;
      onToken(text);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      consumeLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
    }
    if (done) break;
  }
  if (buffer.trim()) consumeLine(buffer);
  if (!receivedText) throw new Error("Groq completed without returning report text.");
}

async function callReportProvider(
  systemPrompt: string,
  userPrompt: string,
  onToken: (token: string) => void,
) {
  const hasGemini = !!process.env.GOOGLE_GEMINI_API_KEY;
  const hasGroq = !!process.env.GROQ_API_KEY;

  if (hasGemini) {
    let text = "";
    try {
      await callGemini(systemPrompt, userPrompt, (token) => {
        text += token;
      });
      onToken(text);
      return "google.gemini.stream";
    } catch (cause) {
      if (!hasGroq) throw cause;
      text = "";
      await callGroq(systemPrompt, userPrompt, (token) => {
        text += token;
      });
      onToken(text);
      return "groq.openai.stream";
    }
  }

  if (hasGroq) {
    let text = "";
    await callGroq(systemPrompt, userPrompt, (token) => {
      text += token;
    });
    onToken(text);
    return "groq.openai.stream";
  }

  throw new Error("No report provider is configured. Set GOOGLE_GEMINI_API_KEY or GROQ_API_KEY.");
}

export async function runAgentPipeline(runId: string, req: RunRequest) {
  setStatus(runId, "running");
  emit(runId, { type: "run.started", runId, topic: req.topic, persona: req.persona });

  const persona = PERSONAS[req.persona];
  const policy = getRecommendationPolicy(req.persona, req.depth);
  let confidence = 0;
  let attempt = 0;
  let failedChecks: string[] = [];
  const candidates = new Map<string, EvidenceCandidate>();
  let evidence: Evidence[] = [];
  let totalQueries = 0;
  let queriesWithResults = 0;
  let confidenceMetrics = assessConfidence([], 0, 0, req.persona);
  let verdictPassed = false;
  const searchedQueries = new Set<string>();
  const searchOutcomes: SearchOutcome[] = [];
  const negativeFrontier = new NegativeFrontier();

  try {
    // Researcher loop with possible retry
    while (!verdictPassed && attempt < policy.maximumAttempts) {
      attempt++;

      // Researcher
      emit(runId, { type: "agent.started", agent: "Researcher" });
      await thinkStream(
        runId,
        "Researcher",
        attempt === 1
          ? `Selecting up to ${req.depth} ${persona.label.toLowerCase()} research angles for "${req.topic}", updating after each search.`
          : `Replanning for ${persona.label.toLowerCase()} research gaps: ${failedChecks.join(", ")}; updating expected information gain after each search.`,
      );

      for (let queryIndex = 0; queryIndex < req.depth; queryIndex++) {
        const resultLimit = 5 + req.depth + (attempt > 1 ? 2 : 0);
        const plannedQuery = rankAdaptiveQueries(req.topic, req.persona, attempt > 1, {
          evidence: Array.from(candidates.values()),
          failedChecks,
          retryFocus: getRetryFocus(failedChecks),
          previousQueries: Array.from(searchedQueries),
          searchOutcomes,
          excludeDomains: failedChecks.includes("source-diversity")
            ? getMostCommonDomains(candidates)
            : [],
          maxResultsPerQuery: resultLimit,
          negativeFrontier,
        })[0];
        if (!plannedQuery) break;

        const q = plannedQuery.query;
        searchedQueries.add(q);
        totalQueries++;
        const evidenceCountBefore = candidates.size;
        const rootsCountBefore = clusterEchoSources(
          Array.from(candidates.values()).map((candidate) => ({
            ...candidate,
            score: scoreEvidence(candidate, req.topic, Date.now(), req.persona).score,
          })),
        ).filter((cluster) => cluster.isClusterRoot).length;
        const domainsBefore = new Set(
          Array.from(candidates.values(), (candidate) =>
            new URL(candidate.url).hostname.toLowerCase().replace(/^www\./, ""),
          ),
        );
        emit(runId, {
          type: "agent.tool_call",
          agent: "Researcher",
          tool: "serper.search",
          args: {
            q,
            planner: "adaptive-information-gain-v1",
            expectedInformationGain: plannedQuery.expectedInformationGain,
            estimatedCost: plannedQuery.estimatedCost,
            costUnit: "Serper search request",
            rationale: plannedQuery.rationale,
          },
        });
        const t0 = Date.now();
        const results = await serperSearch(q, resultLimit);
        if (results.length) queriesWithResults++;
        emit(runId, {
          type: "agent.tool_result",
          agent: "Researcher",
          tool: "serper.search",
          ok: true,
          latency_ms: Date.now() - t0,
        });
        for (const r of results) {
          const candidate: EvidenceCandidate = {
            id: evidenceId(r.link),
            url: r.link,
            title: r.title,
            snippet: r.snippet,
            source: r.source ?? "web",
            publishedAt: r.date,
          };
          const canonicalUrl = canonicalEvidenceUrl(candidate.url);
          const previous = candidates.get(canonicalUrl);
          if (!previous || candidate.snippet.length > previous.snippet.length) {
            candidates.set(canonicalUrl, candidate);
          }
        }
        const usableResults = results.filter((result) => result.snippet?.trim().length > 0);
        const clusterResult = clusterEchoSources(
          Array.from(candidates.values()).map((candidate) => ({
            ...candidate,
            score: scoreEvidence(candidate, req.topic, Date.now(), req.persona).score,
          })),
        );
        const rootsCountAfter = clusterResult.filter((cluster) => cluster.isClusterRoot).length;
        const evidenceCountAfter = candidates.size;
        if (usableResults.length < 2) {
          negativeFrontier.record(q, "duplicate_heavy");
        } else if (evidenceCountAfter === evidenceCountBefore) {
          negativeFrontier.record(q, "zero_novel_evidence");
        } else {
          const returnedScores = usableResults.map(
            (result) =>
              scoreEvidence(
                {
                  id: evidenceId(result.link),
                  url: result.link,
                  title: result.title,
                  snippet: result.snippet,
                  source: result.source ?? "web",
                  publishedAt: result.date,
                },
                req.topic,
                Date.now(),
                req.persona,
              ).score,
          );
          const meanCredibility =
            returnedScores.reduce((total, score) => total + score, 0) /
            Math.max(1, returnedScores.length);
          if (meanCredibility < 0.35) {
            negativeFrontier.record(q, "low_credibility");
          } else if (rootsCountAfter <= rootsCountBefore) {
            negativeFrontier.record(q, "zero_novel_evidence");
          }
        }
        const newDomains = new Set(
          Array.from(candidates.values(), (candidate) =>
            new URL(candidate.url).hostname.toLowerCase().replace(/^www\./, ""),
          ),
        );
        searchOutcomes.push({
          query: q,
          newEvidenceCount: candidates.size - evidenceCountBefore,
          newDomainCount: Array.from(newDomains).filter((domain) => !domainsBefore.has(domain))
            .length,
        });
      }
      emit(runId, { type: "agent.completed", agent: "Researcher" });
      await sleep(300);

      // Validator
      emit(runId, { type: "agent.started", agent: "Validator" });
      await thinkStream(
        runId,
        "Validator",
        `Applying the ${persona.label.toLowerCase()} ranking ensemble: topic fit, source quality, freshness, and persona-specific intent; removing duplicates and balancing source domains.`,
      );
      const validationStarted = Date.now();
      const ranked = rankEvidence(Array.from(candidates.values()), req.topic, Date.now(), {
        persona: req.persona,
        feedbackModel: req.feedbackModel,
      });
      evidence = ranked.slice(0, policy.targetEvidence);
      const dropped = ranked.length - evidence.length;
      confidenceMetrics = assessConfidence(evidence, totalQueries, queriesWithResults, req.persona);
      emit(runId, {
        type: "agent.tool_call",
        agent: "Validator",
        tool: "score.evidence",
        args: {
          candidates: candidates.size,
          kept: evidence.length,
          dropped,
          model: "persona-weighted-ranking-ensemble-v1",
          persona: req.persona,
          depth: req.depth,
          targetEvidence: policy.targetEvidence,
          experts: [
            "BM25-topic-retrieval",
            "source-credibility",
            "persona-recency",
            "content-quality",
            "persona-fit",
            ...(req.feedbackModel ? ["feedback-trained-preference"] : []),
          ],
          sourceDiversification: true,
          feedbackLearning: req.feedbackModel
            ? {
                enabled: true,
                ratings: req.feedbackModel.sampleCount,
                holdoutPairwiseAccuracy: req.feedbackModel.pairwiseAccuracy,
                evaluatedPairs: req.feedbackModel.evaluatedPairs,
              }
            : { enabled: false },
          confidenceFactors: {
            evidenceQuality: 0.55,
            sourceDiversity: 0.2,
            queryCoverage: 0.15,
            evidenceCoverage: 0.1,
          },
        },
      });
      emit(runId, {
        type: "agent.tool_result",
        agent: "Validator",
        tool: "score.evidence",
        ok: true,
        latency_ms: Date.now() - validationStarted,
      });
      for (const ev of evidence) {
        emit(runId, { type: "evidence.added", evidence: ev });
        await sleep(jitter(40, 100));
      }
      confidence = confidenceMetrics.score;
      emit(runId, { type: "confidence.updated", score: confidence });
      emit(runId, { type: "agent.completed", agent: "Validator" });
      await sleep(300);

      // Critic
      emit(runId, { type: "agent.started", agent: "Critic" });
      await thinkStream(
        runId,
        "Critic",
        `Checking persona-specific confidence, minimum ${policy.minimumEvidence} of ${policy.targetEvidence} sources, evidence quality, domain diversity, and ${Math.round(policy.minimumCoverage * 100)}% query coverage.`,
      );
      const validation = validateRecommendations(confidenceMetrics, policy);
      const passed = validation.passed;
      const reasons = [
        ...validation.reasons,
        ...(!passed
          ? [
              attempt < policy.maximumAttempts
                ? `Schedule targeted retry for: ${validation.failedChecks.join(", ")}`
                : "Retry limit reached; report is not validated",
            ]
          : []),
      ];
      emit(runId, { type: "critic.verdict", verdict: { score: confidence, passed, reasons } });
      emit(runId, { type: "agent.completed", agent: "Critic" });
      verdictPassed = passed;
      if (!passed && attempt < policy.maximumAttempts) {
        failedChecks = validation.failedChecks;
        emit(runId, { type: "retry.scheduled", attempt, reason: reasons.join("; ") });
        await sleep(600);
      }
    }

    // Synthesizer
    emit(runId, { type: "agent.started", agent: "Synthesizer" });
    await thinkStream(
      runId,
      "Synthesizer",
      `Drafting a depth-${req.depth} ${persona.label.toLowerCase()} report with ${evidence.length} persona-ranked sources.`,
    );
    const sourcesBlock = evidence
      .map((e, i) => `[${i + 1}] ${e.title} — ${e.source} (${e.url})`)
      .join("\n");
    const wordBudget =
      persona.reportWordBudget.base + req.depth * persona.reportWordBudget.perDepth;
    const userPrompt = `Topic: ${req.topic}

Persona: ${persona.label}
Decision question: ${persona.researchQuestion}
Research depth: ${req.depth}/5
Required sections, in this order: ${persona.sections.join(", ")}

Evidence policy:
- Prefer: ${persona.preferredEvidence.join("; ")}
- Disfavor: ${persona.disfavoredEvidence.join("; ")}
- Minimum evidence score: ${persona.sourceQualityPolicy.minimumEvidenceScore}
- Validation checklist: ${persona.validationChecklist.join(" ")}

Recommendation style: ${persona.recommendationStyle}

Validated sources:
${sourcesBlock}

Write a ${persona.tone} ${persona.label} report of approximately ${wordBudget} words, scaling detail to the requested research depth. Answer the decision question using the persona's recommendation style. Use every required section name as a Markdown heading, in order. Follow the validation checklist. Cite factual claims inline using only the supplied source numbers ([1], [2], etc.); cite every statistic, distinguish evidence from inference, and do not invent facts to fill gaps. Discuss meaningful disagreements or limitations when present. End with a "Sources" list containing the supplied titles and URLs.`;

    emit(runId, {
      type: "agent.tool_call",
      agent: "Synthesizer",
      tool: "report.generate",
      args: {
        persona: req.persona,
        depth: req.depth,
        requiredSections: persona.sections,
        citationValidation: true,
      },
    });
    const t0 = Date.now();
    let draft = "";
    let provider = await callReportProvider(persona.systemPrompt, userPrompt, (text) => {
      draft = text;
    });
    let reportValidation = validateReportDraft(
      draft,
      persona.sections,
      req.persona,
      req.depth,
      evidence.length,
    );
    const sourcesByIndex = Object.fromEntries(
      evidence.map((item, index) => [
        index + 1,
        { title: item.title, snippet: item.snippet, url: item.url },
      ]),
    );
    const numericVerification = verifyReportNumbers(draft, sourcesByIndex);
    if (numericVerification.flagged.length) {
      reportValidation = {
        ...reportValidation,
        passed: false,
        issues: [
          ...reportValidation.issues,
          ...numericVerification.flagged.map(
            (flag) =>
              `Numeric mismatch in "${flag.sentence}"; mismatched values: ${flag.unmatchedValues.join(", ")}. Cited source snippets: ${flag.sourceSnippets.join(" | ")}`,
          ),
        ],
      };
    }
    let reportAttempts = 1;
    if (!reportValidation.passed) {
      reportAttempts++;
      emit(runId, {
        type: "agent.tool_call",
        agent: "Synthesizer",
        tool: "report.validate.refine",
        args: {
          issues: reportValidation.issues,
          numericMismatchCount: numericVerification.flagged.length,
          numericFlaggedSentences: numericVerification.flagged.map((flag) => flag.sentence),
        },
      });
      const refinementPrompt = `${userPrompt}

Quality review of the previous draft:
${reportValidation.issues.map((issue) => `- ${issue}`).join("\n")}

Rewrite the complete report. Resolve every listed issue, keep all required sections, and cite only the provided sources.`;
      let refinedDraft = "";
      provider = await callReportProvider(persona.systemPrompt, refinementPrompt, (text) => {
        refinedDraft = text;
      });
      const refinedValidation = validateReportDraft(
        refinedDraft,
        persona.sections,
        req.persona,
        req.depth,
        evidence.length,
      );
      if (refinedDraft.trim()) {
        draft = refinedDraft;
        reportValidation = refinedValidation;
      }
    }
    const reasoningModel = extractReasoningModel(draft, evidence);
    const shapley = computeMaxShapley(reasoningModel.keypoints);
    const evidential = fuseYagerCalibrated(reasoningModel.evidentialInputs);
    emit(runId, {
      type: "agent.tool_call",
      agent: "Synthesizer",
      tool: "reasoning.analyze",
      args: {
        keypointCount: reasoningModel.keypoints.keypoints.length,
        sourceCount: reasoningModel.keypoints.sourceIds.length,
        argumentNodeCount: reasoningModel.qbaf.nodes.length,
        argumentEdgeCount: reasoningModel.qbaf.edges.length,
        topAttributedSource: shapley.scores[0]?.sourceId ?? null,
        evidentialLabel: evidential.calibrated.label,
        evidentialConflict: evidential.calibrated.conflict,
      },
    });
    emit(runId, {
      type: "report.validation",
      passed: reportValidation.passed,
      attempts: reportAttempts,
      issues: reportValidation.issues,
    });
    for (const chunk of draft.match(/[\s\S]{1,140}/g) ?? []) {
      emit(runId, { type: "report.chunk", token: chunk });
      await sleep(8);
    }
    emit(runId, {
      type: "agent.tool_result",
      agent: "Synthesizer",
      tool: provider,
      ok: reportValidation.passed,
      latency_ms: Date.now() - t0,
    });
    emit(runId, { type: "agent.completed", agent: "Synthesizer" });
    await sleep(300);

    // Deliverer
    if (req.channels.length > 0) {
      emit(runId, { type: "agent.started", agent: "Deliverer" });
      const report = getReport(runId);
      const top = evidence.map((e) => ({ title: e.title, url: e.url }));
      for (const ch of req.channels) {
        emit(runId, { type: "agent.tool_call", agent: "Deliverer", tool: `${ch}.send`, args: {} });
        const t1 = Date.now();
        const out = await deliver(ch as Channel, {
          runId,
          topic: req.topic,
          report,
          confidence,
          topEvidence: top,
        });
        emit(runId, {
          type: "agent.tool_result",
          agent: "Deliverer",
          tool: `${ch}.send`,
          ok: out.status === "sent",
          latency_ms: Date.now() - t1,
        });
        emit(runId, {
          type: "delivery.sent",
          delivery: { id: id(), runId, at: new Date().toISOString(), ...out },
        });
        await sleep(250);
      }
      emit(runId, { type: "agent.completed", agent: "Deliverer" });
    }

    emit(runId, { type: "run.completed" });
  } catch (err) {
    emit(runId, { type: "run.failed", error: (err as Error).message });
  }
}

// Idempotent kickoff: only spawns once per run id.
const STARTED = new Set<string>();
export function ensureRun(runId: string, req: RunRequest) {
  if (STARTED.has(runId)) return;
  STARTED.add(runId);
  // fire and forget
  runAgentPipeline(runId, req).catch((err) => {
    emit(runId, { type: "run.failed", error: (err as Error).message });
  });
}

export function isStarted(runId: string) {
  const rec = getRun(runId);
  return STARTED.has(runId) || rec?.run.status !== "pending";
}
