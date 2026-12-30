// Runs the production build of the app in Chrome, with the run API and its live event stream
// controlled by the test. No provider keys, research or deliveries are involved.
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { AriaEvent, Run, RunRequest } from "../../lib/aria/types.ts";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((file) => file && existsSync(file));

type Unstamped<T> = T extends unknown ? Omit<T, "at"> : never;
export type EventInput = Unstamped<AriaEvent>;
interface RunRecord {
  run: Run;
  events: AriaEvent[];
  streams: Set<ServerResponse>;
}

export class RunApi {
  records = new Map<string, RunRecord>();
  started: RunRequest[] = [];
  private seen: { path: string; resolve: () => void }[] = [];

  add(run: Partial<Run> & { id: string; topic: string }, events: EventInput[] = []) {
    const record: RunRecord = {
      run: {
        persona: "student",
        depth: 3,
        channels: [],
        status: "running",
        confidence: 0,
        createdAt: new Date().toISOString(),
        evidenceCount: 0,
        retries: 0,
        ...run,
      },
      events: events.map((event) => ({ ...event, at: Date.now() }) as AriaEvent),
      streams: new Set(),
    };
    this.records.set(run.id, record);
  }

  update(id: string, change: Partial<Run>) {
    Object.assign(this.records.get(id)!.run, change);
  }

  emit(id: string, ...events: EventInput[]) {
    const { run, events: history, streams } = this.records.get(id)!;
    for (const input of events) {
      const event = { ...input, at: Date.now() } as AriaEvent;
      history.push(event);
      if (event.type === "run.completed") run.status = "completed";
      if (event.type === "run.failed") run.status = "failed";
      for (const stream of streams) stream.write(`data: ${JSON.stringify(event)}\n\n`);
      if (run.status === "completed" || run.status === "failed") {
        for (const stream of streams) stream.end();
      }
    }
  }

  /** Resolves when the page next asks for this path. Arm it before the action that causes it. */
  requested(pathname: string): Promise<void> {
    return new Promise((resolve) => this.seen.push({ path: pathname, resolve }));
  }

  async handle(request: IncomingMessage, response: ServerResponse, pathname: string) {
    const json = (status: number, value: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(value));
    };
    const [, id, stream] = /^\/api\/aria\/runs(?:\/([^/]+))?(\/events)?$/.exec(pathname) ?? [];
    if (!id && request.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = JSON.parse(Buffer.concat(chunks).toString()) as RunRequest;
      this.started.push(body);
      const newId = `run_started_${this.started.length}`;
      const { topic, persona, depth, channels } = body;
      this.add({ id: newId, topic, persona, depth, channels, status: "pending" });
      json(200, { run: this.records.get(newId)!.run });
    } else if (!id) {
      json(200, { runs: [...this.records.values()].map((record) => record.run) });
    } else {
      const record = this.records.get(id);
      if (!record) json(404, { run: null, events: [], deliveries: [], report: "" });
      else if (!stream) json(200, { run: record.run, events: record.events });
      else {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        for (const event of record.events) response.write(`data: ${JSON.stringify(event)}\n\n`);
        if (record.run.status === "completed" || record.run.status === "failed") response.end();
        else {
          record.streams.add(response);
          response.on("close", () => record.streams.delete(response));
        }
      }
    }
    this.seen = this.seen.filter((waiter) => {
      if (waiter.path !== pathname) return true;
      waiter.resolve();
      return false;
    });
  }
}

type Json = Record<string, unknown>;
type Send = (method: string, params?: Json) => Promise<Json>;

export class Page {
  constructor(
    private send: Send,
    private origin: string,
    private api: RunApi,
  ) {}

  /** Opens a page and waits until it has hydrated and asked the API for its data. */
  async open(pathname: string) {
    const data = pathname === "/" ? "/api/aria/runs" : `/api/aria${pathname}/events`;
    const ready = this.api.requested(data);
    await this.send("Page.navigate", { url: this.origin + pathname });
    await within(ready, `${pathname} did not request ${data}`);
  }

  async run<T>(expression: string): Promise<T> {
    const reply = await this.send("Runtime.evaluate", { expression, returnByValue: true });
    const failure = reply.exceptionDetails as { exception?: { description?: string } } | undefined;
    if (failure) throw new Error(failure.exception?.description ?? "Page script failed");
    return (reply.result as { value: T }).value;
  }

  /** Polls page state until it equals the expected value, then asserts it. */
  async expect(expression: string, expected: unknown, message: string) {
    const deadline = Date.now() + 6_000;
    let actual = await this.run<unknown>(expression);
    while (JSON.stringify(actual) !== JSON.stringify(expected) && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      actual = await this.run<unknown>(expression);
    }
    assert.deepEqual(actual, expected, message);
  }

  async click(element: string) {
    await this.expect(`!!(${element})`, true, `Control is available: ${element}`);
    const [x, y] = await this.run<[number, number]>(`(() => {
      const target = ${element};
      target.scrollIntoView({ block: "center", behavior: "instant" });
      const box = target.getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    })()`);
    const mouse = { x, y, button: "left", clickCount: 1 };
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
  }

  async type(text: string) {
    await this.send("Input.insertText", { text });
  }

  async press(key: string, windowsVirtualKeyCode: number) {
    const event = { key, code: key, windowsVirtualKeyCode };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...event });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  }

  async beforeEveryLoad(source: string) {
    await this.send("Page.addScriptToEvaluateOnNewDocument", { source });
  }

  async screenshot(): Promise<Buffer> {
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    return Buffer.from(data as string, "base64");
  }
}

async function within<T>(work: Promise<T>, message: string, limit = 15_000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), limit);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

interface Browser {
  send: (method: string, params?: Json, sessionId?: string) => Promise<Json>;
  close: () => Promise<void>;
}

async function launchChrome(): Promise<Browser> {
  assert.ok(CHROME, "Chrome is required for these tests; set CHROME_PATH if it is elsewhere.");
  const profile = await mkdtemp(path.join(tmpdir(), "aria-chrome-"));
  const chrome: ChildProcess = spawn(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  const killWithTests = () => chrome.kill("SIGKILL");
  process.once("exit", killWithTests);
  const address = await within(
    new Promise<string>((resolve, reject) => {
      let output = "";
      chrome.stderr!.on("data", (chunk: Buffer) => {
        output += chunk;
        const match = /DevTools listening on (ws:\S+)/.exec(output);
        if (match) resolve(match[1]);
      });
      chrome.once("exit", () => reject(new Error(`Chrome exited early.\n${output}`)));
    }),
    "Chrome did not start",
  );
  const socket = new WebSocket(address);
  await within(
    new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("Could not connect to Chrome"));
    }),
    "Chrome did not accept a connection",
  );
  let lastId = 0;
  const pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void }>();
  socket.onmessage = (message) => {
    const reply = JSON.parse(String(message.data)) as {
      id?: number;
      result?: Json;
      error?: { message: string };
    };
    const waiter = reply.id === undefined ? undefined : pending.get(reply.id);
    if (!waiter) return;
    pending.delete(reply.id!);
    if (reply.error) waiter.reject(new Error(reply.error.message));
    else waiter.resolve(reply.result ?? {});
  };
  return {
    send: (method, params = {}, sessionId) =>
      within(
        new Promise<Json>((resolve, reject) => {
          const id = ++lastId;
          pending.set(id, { resolve, reject });
          socket.send(JSON.stringify({ id, method, params, sessionId }));
        }),
        `Chrome did not answer ${method}`,
      ),
    async close() {
      socket.close();
      if (chrome.exitCode === null && chrome.signalCode === null) {
        const exited = once(chrome, "exit");
        chrome.kill("SIGKILL");
        await exited;
      }
      process.off("exit", killWithTests);
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

type FetchHandler = { fetch: (request: Request) => Promise<Response> };

function buildApp(): Promise<FetchHandler> {
  const build = spawnSync("npm", ["run", "build"], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "production" },
  });
  if (build.status !== 0) throw new Error(`The app did not build.\n${build.stdout}${build.stderr}`);
  const entry = pathToFileURL(path.join(ROOT, "dist/server/server.js")).href;
  return import(`${entry}?built=${Date.now()}`).then((module) => module.default as FetchHandler);
}

const TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

let shared: Promise<{ app: FetchHandler; browser: Browser }> | undefined;

export async function withApp(exercise: (page: Page, api: RunApi) => Promise<void>) {
  shared ??= buildApp().then(async (app) => ({ app, browser: await launchChrome() }));
  const { app, browser } = await shared;
  const api = new RunApi();

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url!, origin);
      if (url.pathname.startsWith("/api/aria/runs")) {
        await api.handle(request, response, url.pathname);
        return;
      }
      if (url.pathname.startsWith("/assets/")) {
        const file = path.join(ROOT, "dist/client", path.normalize(url.pathname));
        const type = TYPES[path.extname(file)] ?? "application/octet-stream";
        response.writeHead(200, { "Content-Type": type }).end(await readFile(file));
        return;
      }
      const page = await app.fetch(new Request(url, { headers: { accept: "text/html" } }));
      response.writeHead(page.status, Object.fromEntries(page.headers));
      response.end(Buffer.from(await page.arrayBuffer()));
    })().catch((error: unknown) => {
      if (!response.headersSent) response.writeHead(500);
      response.end(String(error));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  // A separate browser context keeps each test's saved ranking to itself.
  const { browserContextId } = await browser.send("Target.createBrowserContext");
  try {
    const { targetId } = await browser.send("Target.createTarget", {
      url: "about:blank",
      browserContextId,
    });
    const attached = await browser.send("Target.attachToTarget", { targetId, flatten: true });
    const send: Send = (method, params) =>
      browser.send(method, params, attached.sessionId as string);
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await exercise(new Page(send, origin, api), api);
  } finally {
    await browser.send("Target.disposeBrowserContext", { browserContextId });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

export async function closeBrowser() {
  const started = await shared?.catch(() => undefined);
  shared = undefined;
  await started?.browser.close();
}
