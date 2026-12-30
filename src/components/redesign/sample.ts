// Sample data for design review only; none of it comes from a real run.
import type { AgentName, AriaEvent, Delivery, Evidence, Run, Verdict } from "@/lib/aria/types";

const run = (
  id: string,
  topic: string,
  persona: Run["persona"],
  status: Run["status"],
  confidence: number,
  evidenceCount: number,
  retries = 0,
): Run => ({
  id,
  topic,
  persona,
  status,
  confidence,
  evidenceCount,
  retries,
  depth: 3,
  channels: ["telegram"],
  createdAt: "2026-12-30T17:26:00Z",
  reportPreview:
    status === "completed"
      ? "Reviewing a fact a few days later makes you rebuild the memory…"
      : undefined,
});

export const runs: Run[] = [
  run("run_live", "How do heat pumps perform in cold climates?", "founder", "running", 0, 0),
  run(
    "run_done",
    "Benefits of spaced repetition for college students",
    "student",
    "completed",
    0.79,
    3,
  ),
  run(
    "run_failed",
    "Demand for electric scooters in Indian cities",
    "investor",
    "failed",
    0.54,
    2,
    1,
  ),
];

const source = (
  n: number,
  site: string,
  title: string,
  snippet: string,
  score: number,
): Evidence => ({
  id: `ev-${n}`,
  url: `https://${site}/article-${n}`,
  title,
  snippet,
  source: site,
  score,
  scoreBreakdown: {
    relevance: score,
    authority: 0.9,
    recency: 0.6,
    quality: 0.8,
    personaFit: 0.75,
  },
});

export const evidence: Evidence[] = [
  source(
    1,
    "pmc.ncbi.nlm.nih.gov",
    "Spacing effect in university courses",
    "Students who reviewed material at spaced intervals retained more at the final exam than those who studied it in one block.",
    0.88,
  ),
  source(
    2,
    "files.eric.ed.gov",
    "Spaced repetition in STEM learning",
    "Spacing practice across weeks improved later problem solving without increasing total study time.",
    0.81,
  ),
  source(
    3,
    "dl.acm.org",
    "Retrieval practice and spacing: a review",
    "Testing yourself at spaced intervals improved retention, and the best interval depended on how long material had to be remembered.",
    0.72,
  ),
];

export const report = `## Intuition in 60 seconds

Students who reviewed material at spaced intervals retained more at the final exam than those who studied it in one block [1].

## What to do with it

- Spacing practice across weeks improved later problem solving without increasing total study time [2].
- Testing yourself at spaced intervals improved retention [3].

## Sources

1. [Spacing effect in university courses](${evidence[0].url})
2. [Spaced repetition in STEM learning](${evidence[1].url})
3. [Retrieval practice and spacing](${evidence[2].url})`;

export const verdict: Verdict = {
  score: 0.79,
  passed: true,
  reasons: [
    "Confidence is above the threshold",
    "Enough independent sources",
    "All search angles returned results",
    "Source quality meets the persona minimum",
  ],
};

export const deliveries: Delivery[] = [
  {
    id: "d1",
    runId: "run_done",
    channel: "telegram",
    status: "sent",
    target: "chat",
    at: "2026-12-30T17:28:00Z",
  },
  {
    id: "d2",
    runId: "run_done",
    channel: "discord",
    status: "failed",
    detail: "DISCORD_WEBHOOK_URL not set",
    at: "2026-12-30T17:28:00Z",
  },
];

const at = Date.parse("2026-12-30T17:26:00Z");
export const events: AriaEvent[] = [
  { type: "run.started", runId: "run_live", topic: runs[0].topic, persona: "founder", at },
  { type: "agent.started", agent: "Researcher", at: at + 1000 },
  {
    type: "agent.tool_call",
    agent: "Researcher",
    tool: "serper.search",
    args: { q: "heat pump cold climate" },
    at: at + 2000,
  },
  {
    type: "agent.tool_result",
    agent: "Researcher",
    tool: "serper.search",
    ok: true,
    latency_ms: 640,
    at: at + 3000,
  },
  { type: "agent.completed", agent: "Researcher", at: at + 4000 },
  { type: "agent.started", agent: "Validator", at: at + 5000 },
];

const AGENTS: AgentName[] = ["Researcher", "Validator", "Critic", "Synthesizer", "Deliverer"];
export const finishedEvents: AriaEvent[] = AGENTS.flatMap((agent, n): AriaEvent[] => [
  { type: "agent.started", agent, at: at + n * 1000 },
  { type: "agent.completed", agent, at: at + n * 1000 + 500 },
]);
