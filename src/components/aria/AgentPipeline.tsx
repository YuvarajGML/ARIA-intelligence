import type { AgentName, AriaEvent } from "@/lib/aria/types";
import { useMemo } from "react";

const AGENTS: AgentName[] = ["Researcher", "Validator", "Critic", "Synthesizer", "Deliverer"];

export function AgentPipeline({ events }: { events: AriaEvent[] }) {
  const states = useMemo(() => {
    const result = new Map<AgentName, "idle" | "running" | "done">();
    AGENTS.forEach((agent) => result.set(agent, "idle"));
    events.forEach((event) => {
      if (event.type === "agent.started") result.set(event.agent, "running");
      if (event.type === "agent.completed") result.set(event.agent, "done");
    });
    return result;
  }, [events]);

  return (
    <div className="border-y border-border py-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 sm:gap-4">
        {AGENTS.map((agent) => {
          const status = states.get(agent);
          return (
            <div key={agent} className="flex min-w-0 items-center gap-2 text-[13px]">
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                  status === "done"
                    ? "border-success text-success"
                    : status === "running"
                      ? "border-primary text-primary"
                      : "border-border text-muted-foreground"
                }`}
                aria-label={status === "done" ? "Complete" : status === "running" ? "Running" : "Not started"}
              >
                {status === "done" ? "✓" : status === "running" ? "·" : ""}
              </span>
              <span className={status === "idle" ? "text-muted-foreground" : "text-foreground"}>{agent}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

