import assert from "node:assert/strict";
import test from "node:test";
import { buildActivity } from "./activity.ts";
import type { AriaEvent } from "./types.ts";

const think = (token: string): AriaEvent => ({
  type: "agent.thinking",
  agent: "Researcher",
  token,
  at: 2,
});

test("streamed words, tool calls and report fragments become single entries", () => {
  const events: AriaEvent[] = [
    { type: "run.started", runId: "r", topic: "topic", persona: "student", at: 0 },
    { type: "agent.started", agent: "Researcher", at: 1 },
    ...["alpha", " ", "beta", " ", "gamma"].map(think),
    {
      type: "agent.tool_call",
      agent: "Researcher",
      tool: "serper.search",
      args: { q: "q1" },
      at: 3,
    },
  ];
  let researcher = buildActivity(events)[1];
  assert.equal(researcher.summary, "alpha beta gamma");
  assert.equal(researcher.state, "running");
  assert.deepEqual(
    researcher.items.map((item) => item.pending),
    [true],
  );

  events.push(
    {
      type: "agent.tool_result",
      agent: "Researcher",
      tool: "serper.search",
      ok: true,
      latency_ms: 5,
      at: 4,
    },
    { type: "agent.completed", agent: "Researcher", at: 5 },
    { type: "agent.started", agent: "Synthesizer", at: 6 },
    { type: "agent.tool_call", agent: "Synthesizer", tool: "report.generate", args: {}, at: 7 },
    ...Array.from(
      { length: 50 },
      (): AriaEvent => ({ type: "report.chunk", token: "word ", at: 8 }),
    ),
    {
      type: "agent.tool_result",
      agent: "Synthesizer",
      tool: "groq.openai.stream",
      ok: true,
      latency_ms: 9,
      at: 9,
    },
  );
  const steps = buildActivity(events);
  researcher = steps[1];
  assert.equal(researcher.state, "done");
  assert.deepEqual(
    researcher.items.map((item) => item.pending),
    [false],
  );
  assert.equal(steps.length, 3);
  assert.equal(steps[2].items.length, 1);
});

test("a repeated agent gets its own step and a failure stops unfinished work", () => {
  const steps = buildActivity([
    { type: "agent.started", agent: "Researcher", at: 1 },
    { type: "agent.completed", agent: "Researcher", at: 2 },
    { type: "retry.scheduled", attempt: 1, reason: "", at: 3 },
    { type: "agent.started", agent: "Researcher", at: 4 },
    {
      type: "agent.tool_call",
      agent: "Researcher",
      tool: "serper.search",
      args: { q: "q" },
      at: 5,
    },
    { type: "run.failed", error: "", at: 6 },
  ]);
  assert.deepEqual(
    steps.map((step) => [step.agent, step.state, step.tone]),
    [
      ["Researcher", "done", "neutral"],
      [undefined, "done", "warn"],
      ["Researcher", "stopped", "neutral"],
      [undefined, "done", "bad"],
    ],
  );
  assert.equal(steps[2].items[0].pending, false);
});
