import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RunTiles } from "@/components/redesign/HomeScreen";
import { Shell } from "@/components/redesign/Shell";
import { getApiErrorMessage } from "@/lib/aria/client-errors";
import { PERSONAS } from "@/lib/aria/personas";
import type { Run } from "@/lib/aria/types";

export const Route = createFileRoute("/reports")({
  head: () => ({ meta: [{ title: "Reports — ARIA" }] }),
  component: Page,
});

function Page() {
  const navigate = useNavigate();
  const [runs, setRuns] = useState<Run[]>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [persona, setPersona] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/aria/runs");
        if (!response.ok) throw new Error(`Could not load runs (${response.status}).`);
        const data = (await response.json()) as { runs: Run[] };
        if (!active) return;
        setRuns(data.runs);
        setError("");
      } catch (cause) {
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

  const shown = (runs ?? []).filter(
    (run) =>
      run.topic.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!persona || run.persona === persona) &&
      (!status || run.status === status),
  );

  return (
    <Shell page="reports" onNavigate={(to) => void navigate({ to })}>
      <header className="top">
        <div>
          <h1>Reports</h1>
          <p className="sub">Every research run since ARIA last started.</p>
        </div>
      </header>
      {error && (
        <p role="alert" className="mb-4 text-destructive">
          {error}
        </p>
      )}
      <section className="card">
        <div className="row">
          <input
            className="search"
            type="search"
            aria-label="Search topics"
            placeholder="Search topics"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select aria-label="Persona" value={persona} onChange={(e) => setPersona(e.target.value)}>
            <option value="">All personas</option>
            {(["student", "founder", "investor"] as const).map((id) => (
              <option key={id} value={id}>
                {PERSONAS[id].label}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>
        </div>
        {shown.length > 0 ? (
          <RunTiles
            runs={shown}
            onOpen={(run) => void navigate({ to: "/runs/$id", params: { id: run.id } })}
          />
        ) : (
          <p className="sub mt-5">
            {!runs
              ? error
                ? "Runs are unavailable right now."
                : "Loading runs…"
              : runs.length
                ? "No runs match these filters."
                : "No runs yet. Start one from Home."}
          </p>
        )}
      </section>
    </Shell>
  );
}
