// Server-only connector calls.
import type { Channel, Delivery } from "./types";

const SERPER_CACHE = new Map<string, { at: number; data: SerperResult[] }>();

export interface SerperResult {
  title: string;
  link: string;
  snippet: string;
  source?: string;
  date?: string;
}

export class SearchConnectorError extends Error {
  constructor(
    message: string,
    readonly status: 502 | 503,
  ) {
    super(message);
    this.name = "SearchConnectorError";
  }
}

export async function serperSearch(query: string, num = 8): Promise<SerperResult[]> {
  const normalizedQuery = normalizeSearchQuery(query);
  if (!normalizedQuery) throw new Error("Search query cannot be empty.");
  if (normalizedQuery.length > 2048) {
    throw new Error("Search query must be 2048 characters or fewer.");
  }
  if (!Number.isInteger(num) || num < 1 || num > 20) {
    throw new Error("Search result count must be an integer from 1 to 20.");
  }

  const key = `${normalizedQuery}::${num}`;
  const cached = SERPER_CACHE.get(key);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.data;

  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) {
    throw new SearchConnectorError(
      "SERPER_API_KEY is not configured; live web search is unavailable.",
      503,
    );
  }
  let res: Response;
  try {
    res = await requestSerper(apiKey, normalizedQuery, num);
  } catch (error) {
    throw new SearchConnectorError(
      `Could not reach Serper: ${error instanceof Error ? error.message : "network request failed"}`,
      502,
    );
  }
  let responseDetail = "";
  if (!res.ok) {
    responseDetail = await readSerperError(res);
    if (res.status === 400) {
      const fallbackQuery = simplifySearchQuery(normalizedQuery);
      if (fallbackQuery && fallbackQuery !== normalizedQuery) {
        try {
          res = await requestSerper(apiKey, fallbackQuery, num);
        } catch (error) {
          throw new SearchConnectorError(
            `Could not retry Serper search: ${error instanceof Error ? error.message : "network request failed"}`,
            502,
          );
        }
        if (!res.ok) responseDetail = await readSerperError(res);
      }
    }
    if (!res.ok) {
      const detail = responseDetail ? `: ${responseDetail}` : "";
      throw new SearchConnectorError(
        `Serper search failed with status ${res.status}${detail}`,
        502,
      );
    }
  }

  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new SearchConnectorError("Serper returned invalid JSON.", 502);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new SearchConnectorError("Serper returned an invalid response.", 502);
  }
  const organicValue = (payload as { organic?: unknown }).organic;
  if (organicValue !== undefined && !Array.isArray(organicValue)) {
    throw new SearchConnectorError("Serper returned an invalid organic-results payload.", 502);
  }
  const organic = (organicValue ?? []) as Array<Partial<SerperResult> | null>;
  const data = organic
    .flatMap((result) => {
      if (
        !result ||
        typeof result.title !== "string" ||
        typeof result.link !== "string" ||
        typeof result.snippet !== "string"
      )
        return [];
      let url: URL;
      try {
        url = new URL(result.link);
      } catch {
        return [];
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") return [];
      return [
        {
          title: result.title,
          link: url.toString(),
          snippet: result.snippet,
          source:
            typeof result.source === "string" ? result.source : url.hostname.replace(/^www\./, ""),
          date: typeof result.date === "string" ? result.date : undefined,
        },
      ];
    })
    .slice(0, num);
  SERPER_CACHE.set(key, { at: Date.now(), data });
  return data;
}

async function requestSerper(apiKey: string, query: string, num: number): Promise<Response> {
  return fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ q: query, num }),
  });
}

async function readSerperError(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  if (!body) return response.statusText.slice(0, 200);
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") {
      const detail = parsed as { message?: unknown; error?: unknown };
      const message =
        typeof detail.message === "string"
          ? detail.message
          : typeof detail.error === "string"
            ? detail.error
            : "";
      if (message) return message.replace(/\s+/g, " ").slice(0, 200);
    }
  } catch {
    // Keep a bounded plain-text provider response for useful diagnostics.
  }
  return body.replace(/\s+/g, " ").slice(0, 200);
}

function normalizeSearchQuery(query: string): string {
  return Array.from(query, (character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? " " : character;
  })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function simplifySearchQuery(query: string): string {
  return normalizeSearchQuery(
    query
      .replace(/-?site:[^\s)]+/gi, " ")
      .replace(/\b(?:OR|AND|NOT)\b/gi, " ")
      .replace(/[()[\]{}"']/g, " "),
  )
    .slice(0, 2000)
    .trim();
}

// ---- Delivery channels ----

export async function deliver(
  channel: Channel,
  payload: {
    runId: string;
    topic: string;
    report: string;
    confidence: number;
    topEvidence: { title: string; url: string }[];
  },
): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  try {
    if (channel === "discord") return await sendDiscord(payload);
    if (channel === "telegram") return await sendTelegram(payload);
    if (channel === "email") return await sendEmail(payload);
    if (channel === "notion") return await sendNotion(payload);
    if (channel === "github") return await sendGithub(payload);
    return { channel, status: "failed", detail: "unknown channel" };
  } catch (err) {
    return {
      channel,
      status: "failed",
      detail: err instanceof Error ? err.message : "Delivery failed unexpectedly.",
    };
  }
}

async function sendDiscord(p: {
  topic: string;
  report: string;
  confidence: number;
  topEvidence: { title: string; url: string }[];
}): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) return { channel: "discord", status: "failed", detail: "DISCORD_WEBHOOK_URL not set" };
  const fileStem =
    p.topic
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "aria-report";
  const embed = {
    title: `ARIA Report — ${p.topic}`.slice(0, 256),
    description: `Confidence: ${Math.round(p.confidence * 100)}%. The complete report is attached as a Markdown file.`,
    color: 0x22d3ee,
    fields: [
      {
        name: "Top sources",
        value:
          p.topEvidence
            .slice(0, 3)
            .map(
              (e) =>
                `• ${e.title.replace(/[\r\n]+/g, " ").slice(0, 80)} — ${new URL(e.url).hostname}`,
            )
            .join("\n") || "—",
      },
    ],
    timestamp: new Date().toISOString(),
  };
  const body = new FormData();
  body.set(
    "payload_json",
    JSON.stringify({ username: "ARIA", embeds: [embed], allowed_mentions: { parse: [] } }),
  );
  body.set("files[0]", new Blob([p.report], { type: "text/markdown" }), `${fileStem}.md`);
  const res = await fetch(url, {
    method: "POST",
    body,
  });
  if (!res.ok) {
    const responseText = await res.text().catch(() => "");
    let responseDetail = responseText;
    try {
      const parsed = JSON.parse(responseText) as { message?: unknown };
      if (typeof parsed.message === "string") responseDetail = parsed.message;
    } catch {
      // Keep the bounded plain-text response as the failure detail.
    }
    const detail = responseDetail.trim().slice(0, 240) || res.statusText;
    return {
      channel: "discord",
      status: "failed",
      detail: `Discord rejected the report (${res.status})${detail ? `: ${detail}` : ""}`,
    };
  }
  return { channel: "discord", status: "sent", target: "webhook" };
}

const TELEGRAM_MESSAGE_LIMIT = 4096;

function splitForTelegram(text: string): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > TELEGRAM_MESSAGE_LIMIT) {
    const head = rest.slice(0, TELEGRAM_MESSAGE_LIMIT);
    let end = Math.max(head.lastIndexOf("\n"), head.lastIndexOf(" "));
    if (end <= 0) {
      end = TELEGRAM_MESSAGE_LIMIT;
      // Keep surrogate pairs (such as emoji) in one message.
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;
    }
    parts.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function sendTelegram(p: { report: string }): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  const missing = [
    ...(token ? [] : ["TELEGRAM_BOT_TOKEN"]),
    ...(chatId ? [] : ["TELEGRAM_CHAT_ID"]),
  ];
  if (missing.length) {
    return { channel: "telegram", status: "failed", detail: `${missing.join(" and ")} not set` };
  }

  const parts = splitForTelegram(p.report);
  if (!parts.length) {
    return { channel: "telegram", status: "failed", detail: "The report is empty" };
  }
  for (const [index, text] of parts.entries()) {
    const progress = parts.length > 1 ? ` (part ${index + 1} of ${parts.length})` : "";
    let res: Response;
    try {
      res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        // Plain text: report Markdown is not valid Telegram markup and could be rejected.
        body: JSON.stringify({
          chat_id: chatId,
          text,
          link_preview_options: { is_disabled: true },
        }),
      });
    } catch {
      // The request URL contains the bot token, so do not surface the underlying error.
      return {
        channel: "telegram",
        status: "failed",
        detail: `Could not reach Telegram${progress}`,
      };
    }
    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
    } | null;
    if (!res.ok || !body?.ok) {
      const reason = body?.description ? `: ${body.description.slice(0, 240)}` : "";
      return {
        channel: "telegram",
        status: "failed",
        detail: `Telegram rejected the report (${res.status})${progress}${reason}`,
      };
    }
  }
  return { channel: "telegram", status: "sent", target: "chat" };
}

async function sendEmail(p: {
  topic: string;
  report: string;
  confidence: number;
  topEvidence: { title: string; url: string }[];
}): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { channel: "email", status: "failed", detail: "RESEND_API_KEY not set" };
  const html = `<div style="font-family:Inter,sans-serif;max-width:640px;margin:auto;color:#0f172a">
    <h1 style="margin:0 0 8px">ARIA — ${escapeHtml(p.topic)}</h1>
    <p style="color:#64748b;margin:0 0 24px">Confidence ${Math.round(p.confidence * 100)}%</p>
    <pre style="white-space:pre-wrap;font-family:Inter,sans-serif;line-height:1.55">${escapeHtml(p.report)}</pre>
    <h3>Sources</h3>
    <ol>${p.topEvidence.map((e) => `<li><a href="${e.url}">${escapeHtml(e.title)}</a></li>`).join("")}</ol>
  </div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "ARIA <onboarding@resend.dev>",
      to: ["delivered@resend.dev"],
      subject: `ARIA · ${p.topic}`,
      html,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    return { channel: "email", status: "failed", detail: JSON.stringify(body).slice(0, 200) };
  return {
    channel: "email",
    status: "sent",
    target: "delivered@resend.dev",
    externalId: (body as { id?: string }).id,
  };
}

async function sendNotion(p: {
  topic: string;
  report: string;
  confidence: number;
}): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  const apiKey = process.env.NOTION_API_KEY;
  if (!apiKey) return { channel: "notion", status: "failed", detail: "NOTION_API_KEY not set" };
  return {
    channel: "notion",
    status: "failed",
    detail: "Notion page creation is not implemented yet.",
  };
}

async function sendGithub(p: {
  topic: string;
  report: string;
}): Promise<Omit<Delivery, "id" | "runId" | "at">> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return { channel: "github", status: "failed", detail: "GITHUB_TOKEN not set" };
  const res = await fetch("https://api.github.com/gists", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "ARIA",
    },
    body: JSON.stringify({
      description: `ARIA report: ${p.topic}`,
      public: false,
      files: { "ARIA-report.md": { content: p.report } },
    }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    html_url?: string;
    id?: string;
    message?: string;
  };
  if (!res.ok)
    return { channel: "github", status: "failed", detail: body.message ?? `github ${res.status}` };
  return { channel: "github", status: "sent", target: body.html_url, externalId: body.id };
}

function escapeHtml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}
