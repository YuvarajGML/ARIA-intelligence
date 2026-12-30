// Turns the raw run event stream into readable steps: one per agent turn, with streamed words
// joined, tool calls paired with their results and report fragments counted instead of listed.
import type { AgentName, AriaEvent, Channel } from "./types";

export type ActivityTone = "neutral" | "good" | "warn" | "bad";
export interface ActivityItem {
  text: string;
  note?: string;
  url?: string;
  details?: string[];
  tone: ActivityTone;
  pending?: boolean;
}
export interface ActivityStep {
  title: string;
  agent?: AgentName;
  at: number;
  endedAt?: number;
  state: "running" | "done" | "stopped";
  tone: ActivityTone;
  summary: string;
  items: ActivityItem[];
}

const CHANNELS: Record<Channel, string> = {
  email: "email",
  discord: "Discord",
  telegram: "Telegram",
  notion: "Notion",
  github: "GitHub",
};
const PROVIDERS: Record<string, string> = {
  "google.gemini.stream": "Gemini",
  "groq.openai.stream": "Groq",
};

export function formatDuration(ms: number): string {
  if (ms < 1000) return "under 1s";
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export function buildActivity(events: AriaEvent[]): ActivityStep[] {
  const steps: ActivityStep[] = [];
  const waiting = new Map<string, ActivityItem>();
  let report: { item: ActivityItem; text: string } | undefined;

  const addStep = (step: Partial<ActivityStep> & { title: string; at: number }) => {
    const full: ActivityStep = { state: "done", tone: "neutral", summary: "", items: [], ...step };
    steps.push(full);
    return full;
  };
  const stepFor = (at: number, agent?: AgentName) => {
    const latest = [...steps].reverse().find((step) => (agent ? step.agent === agent : step.agent));
    return latest ?? addStep({ title: agent ?? "Run", agent, at });
  };
  const addItem = (step: ActivityStep, item: Partial<ActivityItem> & { text: string }) => {
    const full: ActivityItem = { tone: "neutral", ...item };
    step.items.push(full);
    return full;
  };

  for (const event of events) {
    switch (event.type) {
      case "run.started":
        addStep({ title: "Research started", at: event.at, summary: event.topic });
        break;
      case "agent.started":
        addStep({ title: event.agent, agent: event.agent, at: event.at, state: "running" });
        break;
      case "agent.thinking":
        stepFor(event.at, event.agent).summary += event.token;
        break;
      case "agent.completed": {
        const step = stepFor(event.at, event.agent);
        step.state = "done";
        step.endedAt = event.at;
        break;
      }
      case "agent.tool_call": {
        const { tool, args } = event;
        const step = stepFor(event.at, event.agent);
        if (tool === "serper.search") {
          const text = `Searching: ${String(args.q ?? "")}`;
          waiting.set(tool, addItem(step, { text, pending: true }));
        } else if (tool === "score.evidence") {
          addItem(step, { text: `Compared ${args.candidates} sources and kept ${args.kept}` });
        } else if (tool === "report.generate") {
          waiting.set(tool, addItem(step, { text: "Writing the report", pending: true }));
        } else if (tool.endsWith(".send")) {
          const name = CHANNELS[tool.slice(0, -5) as Channel] ?? tool;
          waiting.set(tool, addItem(step, { text: `Sending to ${name}`, pending: true }));
        } else if (tool !== "reasoning.analyze") addItem(step, { text: tool });
        break;
      }
      case "agent.tool_result": {
        const took = formatDuration(event.latency_ms);
        const provider = PROVIDERS[event.tool];
        const key = provider ? "report.generate" : event.tool;
        const item = waiting.get(key);
        // Deliveries are settled by their own event, which also carries the reason.
        if (!item || event.tool.endsWith(".send")) break;
        waiting.delete(key);
        item.pending = false;
        item.note = provider ? `${provider}, ${took}` : took;
        if (provider) item.text = "Wrote the report";
        else if (event.ok) item.text = item.text.replace(/^Searching/, "Searched");
        if (!event.ok) item.tone = "bad";
        break;
      }
      case "evidence.added": {
        const { title, source, url } = event.evidence;
        addItem(stepFor(event.at), { text: title, note: source, url });
        break;
      }
      case "confidence.updated":
        addItem(stepFor(event.at), { text: `Confidence: ${Math.round(event.score * 100)}%` });
        break;
      case "critic.verdict": {
        const { passed, reasons } = event.verdict;
        addItem(stepFor(event.at), {
          text: passed ? "The evidence passed" : "The evidence did not pass",
          tone: passed ? "good" : "warn",
          details: reasons,
        });
        break;
      }
      case "retry.scheduled":
        addStep({ title: "Trying again with new searches", at: event.at, tone: "warn" });
        break;
      case "report.chunk": {
        report ??= {
          item: waiting.get("report.generate") ?? addItem(stepFor(event.at), { text: "Report" }),
          text: "",
        };
        report.text += event.token;
        break;
      }
      case "delivery.sent": {
        const { channel, status, detail } = event.delivery;
        const item =
          waiting.get(`${channel}.send`) ?? addItem(stepFor(event.at), { text: "", pending: true });
        waiting.delete(`${channel}.send`);
        const sent = status === "sent";
        item.pending = false;
        item.text = sent
          ? `Sent to ${CHANNELS[channel]}`
          : `Could not send to ${CHANNELS[channel]}`;
        item.tone = sent ? "good" : "bad";
        item.note = detail;
        break;
      }
      case "run.completed":
      case "run.failed": {
        const failed = event.type === "run.failed";
        for (const step of steps) if (step.state === "running") step.state = "stopped";
        for (const item of waiting.values()) item.pending = false;
        addStep({
          title: failed ? "Run failed" : "Finished",
          at: event.at,
          tone: failed ? "bad" : "good",
          summary: failed ? event.error : `Took ${formatDuration(event.at - events[0].at)}`,
        });
        break;
      }
    }
  }
  if (report) {
    const words = `${report.text.split(/\s+/).filter(Boolean).length} words`;
    report.item.note = report.item.note ? `${words}, ${report.item.note}` : words;
  }
  return steps;
}
