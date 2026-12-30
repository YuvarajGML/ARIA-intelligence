import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { HomeScreen } from "@/components/redesign/HomeScreen";
import type { Run } from "@/lib/aria/types";
import { getApiErrorMessage } from "@/lib/aria/client-errors";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ARIA — Autonomous Intelligence" },
      { name: "description", content: "Live web research, evidence validation, and reporting." },
      { property: "og:title", content: "ARIA — Autonomous Intelligence" },
      { property: "og:description", content: "Live web research and evidence validation." },
    ],
  }),
  component: Page,
});

function Page() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState<Run[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/aria/runs");
        if (!response.ok) throw new Error(`Could not load runs (${response.status}).`);
        const data = (await response.json()) as { runs: Run[] };
        if (active) {
          setRuns(data.runs);
          setError("");
        }
      } catch (cause) {
        console.error("Could not load ARIA runs.", cause);
        if (active) setError(getApiErrorMessage(cause, "Could not load runs."));
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <HomeScreen
      runs={runs}
      error={error}
      onOpen={(run) => void navigate({ to: "/runs/$id", params: { id: run.id } })}
      onHome={() => void navigate({ to: "/" })}
    />
  );
}
