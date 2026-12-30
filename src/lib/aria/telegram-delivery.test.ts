import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DeliveryChips } from "../../components/aria/DeliveryChips.tsx";
import { RunComposer } from "../../components/aria/RunComposer.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Route as RunRoute } from "../../routes/api/aria/runs.$id.ts";
import { Route as RunsRoute } from "../../routes/api/aria/runs.ts";
import { getRun, subscribe } from "./store.ts";
import type { Delivery, Run } from "./types.ts";

// Every external host is faked here: no real credentials or network are used.
const TOKEN = "100200:fake-token";
const CHAT_ID = "424242";
const MESSAGE_LIMIT = 4096;
const TEST_OPTIONS = { timeout: 30_000 };
const ENV_KEYS = [
  "SERPER_API_KEY",
  "GOOGLE_GEMINI_API_KEY",
  "GROQ_API_KEY",
  "DISCORD_WEBHOOK_URL",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_CHAT_ID",
];

type Handler = (context: { request: Request; params: { id: string } }) => Promise<Response>;
function handler(route: unknown, method: "GET" | "POST"): Handler {
  return (route as { options: { server: { handlers: Record<string, Handler> } } }).options.server
    .handlers[method];
}

// Reports are made of numbered markers, so completeness and order are checked by identity.
const range = (count: number) => Array.from({ length: count }, (_, index) => index);
function reportOf(count: number) {
  return range(count)
    .map((n) => `seq${String(n).padStart(5, "0")}end${n % 12 === 11 ? "\n" : " "}`)
    .join("");
}
const markers = (text: string) => Array.from(text.matchAll(/seq(\d{5})end/g), (m) => Number(m[1]));

// Same as comparing with range(count), but a failure reports a position, not thousands of lines.
function assertComplete(text: string, count: number) {
  const found = markers(text);
  assert.equal(found.length, count);
  assert.equal(
    found.findIndex((marker, index) => marker !== index),
    -1,
  );
}

type TelegramMode = "accept" | "reject" | "unreachable" | "reject-later-parts";

async function telegramFields(input: Request): Promise<Record<string, unknown>> {
  const query = Object.fromEntries(new URL(input.url).searchParams);
  if (input.method === "GET") return query;
  const type = input.headers.get("content-type") ?? "";
  const body = type.includes("json")
    ? ((await input.json()) as Record<string, unknown>)
    : Object.fromEntries(await input.formData());
  return { ...query, ...body };
}

async function withAria(
  options: { report: string; telegram?: TelegramMode; env?: Record<string, string> },
  exercise: (aria: {
    received: string[];
    attempts: () => number;
    submissions: { channels: string[] }[];
    startedRuns: Run[];
  }) => Promise<void>,
) {
  const mode = options.telegram ?? "accept";
  const received: string[] = [];
  let attempts = 0;
  const submissions: { channels: string[] }[] = [];
  const startedRuns: Run[] = [];
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));

  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, { SERPER_API_KEY: "fake", GROQ_API_KEY: "fake" }, options.env);
  // The engine paces its events for viewers; keep the ordering but drop the delays.
  globalThis.setTimeout = ((callback: () => void, _delay?: number, ...args: unknown[]) =>
    originalSetTimeout(callback, 0, ...(args as []))) as typeof setTimeout;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } },
  });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request =
      input instanceof Request
        ? input
        : new Request(new URL(String(input), "http://aria.test"), init);
    const url = new URL(request.url);
    if (url.hostname === "aria.test" && url.pathname === "/api/aria/runs") {
      submissions.push((await request.clone().json()) as { channels: string[] });
      const response = await handler(RunsRoute, "POST")({ request, params: { id: "" } });
      startedRuns.push(((await response.clone().json()) as { run: Run }).run);
      return response;
    }
    if (url.hostname === "google.serper.dev") {
      return Response.json({
        organic: range(8).map((n) => ({
          title: `Customer pricing evidence ${n}`,
          link: `https://source${n}.example/article`,
          snippet: `Independent customer interviews about pricing and adoption, sample ${n}.`,
        })),
      });
    }
    if (url.hostname === "api.groq.com") {
      const data = JSON.stringify({ choices: [{ delta: { content: options.report } }] });
      return new Response(`data: ${data}\n\ndata: [DONE]\n\n`);
    }
    if (url.hostname === "api.telegram.org") {
      attempts++;
      if (mode === "unreachable") throw new TypeError("network unreachable");
      const fail = (status: number) =>
        Response.json({ ok: false, error_code: status, description: "rejected" }, { status });
      if (url.pathname !== `/bot${TOKEN}/sendMessage`) return fail(404);
      const fields = await telegramFields(request);
      const text = String(fields.text ?? "");
      if (String(fields.chat_id) !== CHAT_ID || !text || text.length > MESSAGE_LIMIT) {
        return fail(400);
      }
      if (mode === "reject" || (mode === "reject-later-parts" && received.length > 0)) {
        return fail(400);
      }
      received.push(text);
      return Response.json({ ok: true, result: { message_id: received.length } });
    }
    throw new Error(`Unexpected request to ${url.hostname}`);
  }) as typeof fetch;

  try {
    await exercise({ received, attempts: () => attempts, submissions, startedRuns });
  } finally {
    // Let any run that is still going finish against the fakes before restoring globals.
    await Promise.all(startedRuns.map((run) => finished(run.id)));
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    for (const [key, value] of originalEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function finished(runId: string): Promise<void> {
  return new Promise((resolve) => {
    const isDone = () => ["completed", "failed"].includes(getRun(runId)?.run.status ?? "failed");
    if (isDone()) return resolve();
    const unsubscribe = subscribe(runId, (event) => {
      if (event.type !== "run.completed" && event.type !== "run.failed") return;
      unsubscribe();
      resolve();
    });
  });
}

async function runResult(runId: string) {
  await finished(runId);
  const request = new Request(`http://aria.test/api/aria/runs/${runId}`);
  const response = await handler(RunRoute, "GET")({ request, params: { id: runId } });
  return (await response.json()) as { run: Run; deliveries: Delivery[]; report: string };
}

async function startRun(channels: string[]): Promise<string> {
  const response = await fetch("/api/aria/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topic: "customer pricing", persona: "founder", depth: 1, channels }),
  });
  return ((await response.json()) as { run: Run }).run.id;
}

type Props = Record<string, unknown> & { children?: React.ReactNode };
type Element = React.ReactElement<Props>;

// The repository has no DOM environment, so this drives the real composer with just the
// hooks it uses (state and router context) and calls the handlers on its rendered controls.
function mountComposer() {
  const internals = (React as unknown as Record<string, { H: unknown }>)
    .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  const state: unknown[] = [];
  const router = { navigate: async () => {} };
  const elements = (): Element[] => {
    let cursor = 0;
    const previous = internals.H;
    internals.H = {
      useContext: () => router,
      useCallback: (callback: unknown) => callback,
      useMemo: (create: () => unknown) => create(),
      useState: (initial: unknown) => {
        const slot = cursor++;
        if (!(slot in state)) state[slot] = typeof initial === "function" ? initial() : initial;
        const set = (next: unknown) => {
          state[slot] = typeof next === "function" ? next(state[slot]) : next;
        };
        return [state[slot], set];
      },
    };
    try {
      const found: Element[] = [];
      const visit = (node: React.ReactNode) => {
        React.Children.forEach(node, (child) => {
          if (!React.isValidElement<Props>(child)) return;
          found.push(child);
          visit(child.props.children);
        });
      };
      visit(RunComposer({ initialTopic: "customer pricing" }));
      return found;
    } finally {
      internals.H = previous;
    }
  };
  const checkboxes = () => elements().filter((element) => element.props.type === "checkbox");
  return {
    checkboxes,
    toggle(index: number) {
      const event = { target: { checked: true }, currentTarget: { checked: true } };
      (checkboxes()[index].props.onChange as (event: unknown) => void)(event);
    },
    async start(aria: { startedRuns: Run[] }): Promise<string> {
      const before = aria.startedRuns.length;
      const buttons = elements().filter(
        (element) => element.type === Button && element.props.disabled === false,
      );
      assert.equal(buttons.length, 1);
      (buttons[0].props.onClick as () => void)();
      while (aria.startedRuns.length === before) await new Promise((done) => setImmediate(done));
      return aria.startedRuns[before].id;
    },
  };
}

function shownState(delivery: Delivery) {
  const markup = renderToStaticMarkup(
    React.createElement(DeliveryChips, { deliveries: [delivery] }),
  );
  const classes = Array.from(markup.matchAll(/class="([^"]*)"/g), (m) => m[1].split(" ")).flat();
  return {
    sent: classes.includes("text-success"),
    failed: classes.includes("text-destructive"),
  };
}

function assertTelegramStatus(deliveries: Delivery[], status: "sent" | "failed") {
  assert.deepEqual(
    deliveries.map((delivery) => [delivery.channel, delivery.status]),
    [["telegram", status]],
  );
  assert.deepEqual(shownState(deliveries[0]), {
    sent: status === "sent",
    failed: status === "failed",
  });
  assert.deepEqual(
    shownState(deliveries[0]),
    shownState({ id: "d", runId: "r", at: "", channel: "discord", status }),
  );
}

const CONFIGURED = { TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: CHAT_ID };

test("choosing Telegram in the composer delivers the finished report", TEST_OPTIONS, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "aria-telegram-"));
  const originalDirectory = process.cwd();
  try {
    await withAria({ report: reportOf(40) }, async (aria) => {
      // Settings reach the server the way the app loads them: from .env.local.
      await writeFile(
        path.join(directory, ".env.local"),
        `TELEGRAM_BOT_TOKEN=${TOKEN}\nTELEGRAM_CHAT_ID=${CHAT_ID}\n`,
      );
      process.chdir(directory);
      try {
        const config = path.join(originalDirectory, "vite.config.ts");
        await import(`${config}?telegram=${Date.now()}`);
      } finally {
        process.chdir(originalDirectory);
      }

      // Identify each option by the channel it submits, not by its label.
      const runs = new Map<string, string>();
      for (const index of mountComposer().checkboxes().keys()) {
        const composer = mountComposer();
        composer.toggle(index);
        assert.equal(composer.checkboxes()[index].props.checked, true);
        const runId = await composer.start(aria);
        const { channels } = aria.submissions[aria.submissions.length - 1];
        assert.equal(channels.length, 1);
        runs.set(channels[0], runId);
        await finished(runId);
      }
      assert.deepEqual([...runs.keys()].sort(), ["discord", "telegram"]);

      const result = await runResult(runs.get("telegram")!);
      assert.equal(result.run.status, "completed");
      assertComplete(aria.received.join(""), 40);
      assertTelegramStatus(result.deliveries, "sent");
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a report longer than one Telegram message arrives complete", TEST_OPTIONS, async () => {
  const report = reportOf(2500);
  assert.ok(report.length > MESSAGE_LIMIT * 2);
  await withAria({ report, env: CONFIGURED }, async (aria) => {
    const result = await runResult(await startRun(["telegram"]));
    assert.equal(result.run.status, "completed");
    assertComplete(aria.received.join(""), 2500);
    assertTelegramStatus(result.deliveries, "sent");
  });
});

test("missing Telegram settings fail only the delivery", TEST_OPTIONS, async () => {
  const variants: Record<string, string>[] = [
    { TELEGRAM_CHAT_ID: CHAT_ID },
    { TELEGRAM_BOT_TOKEN: TOKEN },
    {},
  ];
  for (const env of variants) {
    await withAria({ report: reportOf(40), env }, async (aria) => {
      const result = await runResult(await startRun(["telegram"]));
      assert.equal(result.run.status, "completed");
      assertComplete(result.report, 40);
      assert.equal(aria.received.length, 0);
      assertTelegramStatus(result.deliveries, "failed");
    });
  }
});

test("Telegram errors fail only the delivery", TEST_OPTIONS, async () => {
  const variants: { telegram: TelegramMode; count: number }[] = [
    { telegram: "reject", count: 40 },
    { telegram: "unreachable", count: 40 },
    { telegram: "reject-later-parts", count: 2500 },
  ];
  for (const { telegram, count } of variants) {
    await withAria({ report: reportOf(count), telegram, env: CONFIGURED }, async (aria) => {
      const result = await runResult(await startRun(["telegram"]));
      assert.equal(result.run.status, "completed");
      assertComplete(result.report, count);
      assertTelegramStatus(result.deliveries, "failed");
      assert.ok(aria.attempts() > 0);
      assert.equal(aria.received.length, telegram === "reject-later-parts" ? 1 : 0);
    });
  }
});

test("a run without Telegram selected sends nothing to Telegram", TEST_OPTIONS, async () => {
  await withAria({ report: reportOf(40), env: CONFIGURED }, async (aria) => {
    const result = await runResult(await mountComposer().start(aria));
    assert.equal(result.run.status, "completed");
    assertComplete(result.report, 40);
    assert.equal(aria.attempts(), 0);
    assert.deepEqual(result.deliveries, []);
  });
});
