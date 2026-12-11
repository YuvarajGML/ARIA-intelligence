import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/aria/AppShell";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { getApiErrorMessage } from "@/lib/aria/client-errors";

const CONNECTORS = [
  { name: "SERPER_API_KEY", description: "Live web search", required: true },
  {
    name: "GOOGLE_GEMINI_API_KEY",
    description: "Primary report generation provider",
    required: false,
  },
  {
    name: "GROQ_API_KEY",
    description: "Groq fallback report generation",
    required: false,
  },
  { name: "DISCORD_WEBHOOK_URL", description: "Optional Discord delivery", required: false },
  { name: "GITHUB_TOKEN", description: "Optional GitHub gist delivery", required: false },
];

export const Route = createFileRoute("/settings")({
  component: Page,
});

function Page() {
  const [status, setStatus] = useState<Record<string, boolean> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/aria/settings")
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load connector status (${response.status}).`);
        return (await response.json()) as { status: Record<string, boolean> };
      })
      .then(({ status: connectorStatus }) => {
        if (active) setStatus(connectorStatus);
      })
      .catch((cause) => {
        console.error("Could not load connector status.", cause);
        if (active) setError(getApiErrorMessage(cause, "Could not load connector status."));
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell>
      <div className="space-y-6 max-w-3xl">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
          <p className="text-sm text-muted-foreground mt-1">Local server and connector status.</p>
        </div>

        <div className="rounded-xl border border-border bg-card/60 p-5">
          <h2 className="font-mono text-sm uppercase tracking-wider text-muted-foreground mb-3">
            Server-side keys
          </h2>
          {error && (
            <p role="alert" className="mb-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="space-y-2">
            {CONNECTORS.map((connector) => {
              const configured = status?.[connector.name];
              return (
                <div
                  key={connector.name}
                  className="flex items-center gap-3 p-3 rounded border border-border bg-background/40"
                >
                  {configured ? (
                    <CheckCircle2 className="h-4 w-4 text-success" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-warn" />
                  )}
                  <div className="flex-1">
                    <div className="font-mono text-xs">{connector.name}</div>
                    <div className="text-xs text-muted-foreground">{connector.description}</div>
                  </div>
                  <div
                    className={`font-mono text-[10px] uppercase tracking-wider ${
                      configured ? "text-success" : "text-warn"
                    }`}
                  >
                    {status === null ? "checking" : configured ? "configured" : "missing"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card/60 p-5">
          <h2 className="font-mono text-sm uppercase tracking-wider text-muted-foreground mb-2">
            Local setup
          </h2>
          <p className="text-sm text-muted-foreground">
            Copy <code className="font-mono text-xs">.env.example</code> to{" "}
            <code className="font-mono text-xs">.env.local</code>, add your keys, then restart the
            dev server. Secrets are read by the server and are never sent to the browser. The Serper
            and one report provider (Gemini or Groq) is required for a complete live research run.
          </p>
        </div>
      </div>
    </AppShell>
  );
}
