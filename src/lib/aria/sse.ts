import type { AriaEvent } from "./types";

export function subscribeRunEvents(
  runId: string,
  onEvent: (event: AriaEvent) => void,
  onError?: (message: string) => void,
): () => void {
  const source = new EventSource(`/api/aria/runs/${encodeURIComponent(runId)}/events`);
  source.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as AriaEvent;
      onEvent(event);
      if (event.type === "run.completed" || event.type === "run.failed") source.close();
    } catch (error) {
      console.error("Could not parse an ARIA event.", error);
    }
  };
  source.onerror = () => {
    if (source.readyState === EventSource.CLOSED) {
      onError?.("Live event stream closed unexpectedly.");
    }
  };
  return () => source.close();
}
