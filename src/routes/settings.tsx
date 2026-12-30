import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Shell } from "@/components/redesign/Shell";
import { getApiErrorMessage } from "@/lib/aria/client-errors";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Settings — ARIA" }] }),
  component: Page,
});

// The server only reports whether each value is set, never the value itself.
const GROUPS = [
  {
    title: "Research",
    note: "Search needs Serper. Reports need Gemini or Groq.",
    items: [
      { name: "Serper web search", keys: ["SERPER_API_KEY"] },
      { name: "Google Gemini", keys: ["GOOGLE_GEMINI_API_KEY"] },
      { name: "Groq", keys: ["GROQ_API_KEY"] },
    ],
  },
  {
    title: "Delivery",
    note: "Optional places to send a finished report.",
    items: [
      { name: "Discord", keys: ["DISCORD_WEBHOOK_URL"] },
      { name: "Telegram", keys: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"] },
    ],
  },
];

function Page() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<Record<string, boolean>>();
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/aria/settings")
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load settings (${response.status}).`);
        const data = (await response.json()) as { status: Record<string, boolean> };
        if (active) setStatus(data.status);
      })
      .catch((cause) => {
        if (active) setError(getApiErrorMessage(cause, "Could not load settings."));
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Shell page="settings" onNavigate={(to) => void navigate({ to })}>
      <header className="top">
        <div>
          <h1>Settings</h1>
          <p className="sub">What ARIA is connected to on this computer.</p>
        </div>
      </header>
      {error && (
        <p role="alert" className="mb-4 text-destructive">
          {error}
        </p>
      )}
      <div className="stack max-w-[720px]">
        {GROUPS.map((group) => (
          <section className="card" key={group.title}>
            <h2>{group.title}</h2>
            <p className="sub">{group.note}</p>
            <div className="mt-3">
              {group.items.map((item) => {
                const on = item.keys.every((key) => status?.[key]);
                return (
                  <div className="connection" key={item.name}>
                    <div>
                      {item.name}
                      <div className="meta">{item.keys.join(", ")}</div>
                    </div>
                    <span className={`badge ${on ? "on" : "off"}`}>
                      {!status ? (error ? "Unknown" : "Checking…") : on ? "Connected" : "Not set"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        <p className="meta">
          To change a connection, edit <code>.env.local</code> and restart ARIA. Keys stay on this
          computer.
        </p>
      </div>
    </Shell>
  );
}
