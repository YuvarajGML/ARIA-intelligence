import {
  AlertTriangle,
  Check,
  FileSearch,
  Flag,
  Loader2,
  PenLine,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import {
  buildActivity,
  formatDuration,
  type ActivityItem,
  type ActivityStep,
} from "@/lib/aria/activity";
import type { AgentName, AriaEvent } from "@/lib/aria/types";

const AGENT_ICONS: Record<AgentName, LucideIcon> = {
  Researcher: Search,
  Validator: FileSearch,
  Critic: ShieldCheck,
  Synthesizer: PenLine,
  Deliverer: Send,
};
const TONE_CHIP = { neutral: "violet", good: "teal", warn: "amber", bad: "rose" };
const TONE_TEXT = { neutral: "", good: "text-success", warn: "text-warn", bad: "text-destructive" };

function stepIcon(step: ActivityStep): LucideIcon {
  if (step.agent) return AGENT_ICONS[step.agent];
  return { neutral: Flag, good: Check, warn: RotateCcw, bad: AlertTriangle }[step.tone];
}

function Item({ item }: { item: ActivityItem }) {
  return (
    <li className="flex gap-2 text-[15px] leading-6">
      <span className="flex h-6 w-4 shrink-0 items-center justify-center text-muted-foreground">
        {item.pending ? <Loader2 size={14} className="animate-spin" /> : <span aria-hidden>•</span>}
      </span>
      <div className="min-w-0 break-words">
        {item.url ? (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="text-primary hover:underline"
          >
            {item.text}
          </a>
        ) : (
          <span className={TONE_TEXT[item.tone]}>{item.text}</span>
        )}
        {item.note && <span className="text-[13px] text-muted-foreground"> · {item.note}</span>}
        {item.details && item.details.length > 0 && (
          <details>
            <summary>Why ({item.details.length} checks)</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
              {item.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

export function LiveEventLog({ events }: { events: AriaEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const shouldStickToBottom = useRef(true);
  const steps = useMemo(() => buildActivity(events), [events]);
  useEffect(() => {
    if (ref.current && shouldStickToBottom.current)
      ref.current.scrollTop = ref.current.scrollHeight;
  }, [events.length]);

  return (
    <div
      ref={ref}
      onScroll={(event) => {
        const element = event.currentTarget;
        shouldStickToBottom.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 24;
      }}
      className="max-h-[70vh] overflow-y-auto py-4"
    >
      {steps.length === 0 && <p className="text-muted-foreground">Waiting for the first update…</p>}
      <ol className="space-y-6 pr-5">
        {steps.map((step, index) => {
          const Icon = stepIcon(step);
          return (
            <li key={index} className="flex gap-4">
              <span className={`chip ${TONE_CHIP[step.tone]}`}>
                {step.state === "running" ? (
                  <Loader2 size={18} className="animate-spin" />
                ) : (
                  <Icon size={18} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-[17px] font-medium">{step.title}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {step.state === "stopped" && "Stopped · "}
                    {step.endedAt && `${formatDuration(step.endedAt - step.at)} · `}
                    {new Date(step.at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </span>
                </div>
                {step.summary && (
                  <p className="break-words text-[15px] leading-6 text-muted-foreground">
                    {step.summary}
                  </p>
                )}
                {step.items.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {step.items.map((item, position) => (
                      <Item key={position} item={item} />
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
