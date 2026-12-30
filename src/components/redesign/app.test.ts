import assert from "node:assert/strict";
import path from "node:path";
import test, { after } from "node:test";
import { pathToFileURL } from "node:url";
import { trainFeedbackModel, type EvidenceFeedback } from "../../lib/aria/feedback-ranker.ts";
import type { AgentName, Channel, Evidence } from "../../lib/aria/types.ts";
import { closeBrowser, withApp, type EventInput, type Page } from "./app-browser-harness.ts";

const TEST_OPTIONS = { timeout: 90_000 };
after(closeBrowser);

const TABS = { report: 0, evidence: 1, reasoning: 2, activity: 3 };
const PERSONAS = ["student", "founder", "investor"] as const;
const AGENTS: AgentName[] = ["Researcher", "Validator", "Critic", "Synthesizer", "Deliverer"];

// Page state is read through structure and generated data tokens, never through UI wording.
const SELECTED_TAB = `[...document.querySelectorAll("main [role=tab]")]
  .findIndex((tab) => tab.getAttribute("aria-selected") === "true")`;
const STEPS = `[...document.querySelectorAll(".ax .step")]
  .map((step) => ["done", "running", "idle"].find((state) => step.classList.contains(state)))`;
const SOURCE_COUNT = `Number(document.querySelectorAll("main [role=tab]")[1]?.textContent.match(/\\d+/)?.[0])`;
const CONFIDENCE = `Number(document.querySelector("aside [role=meter]")?.getAttribute("aria-valuenow"))`;
const REPORT_MARKERS = `[...(document.querySelector(".aria-report")?.innerText ?? "").matchAll(/marker(\\d+)end/g)].map((m) => Number(m[1]))`;
const CAN_SAVE_REPORT = `document.querySelector(".aria-report-print-controls")?.disabled === false`;
const VISIBLE_CHARTS = `[...document.querySelectorAll(".recharts-surface")].some((chart) => chart.checkVisibility())`;
const tab = (index: number) => `document.querySelectorAll("main [role=tab]")[${index}]`;
const tile = (topic: string) =>
  `[...document.querySelectorAll(".ax .tile")].find((item) => item.textContent.includes("${topic}"))`;
const tileNumbers = (topic: string, ...values: number[]) =>
  `${JSON.stringify(values)}.every((value) => (${tile(topic)}?.innerText.match(/\\d+/g) ?? []).includes(String(value)))`;
const shows = (area: string, token: string) =>
  `(document.querySelector("${area}")?.innerText ?? "").includes("${token}")`;
const runState = (status: string) => shows(".ax .top", status);
const statusIcon = (token: string) => `(() => {
  let row = [...document.querySelectorAll("aside *")].findLast((el) => el.textContent.includes("${token}"));
  while (row && !row.querySelector("svg")) row = row.parentElement;
  const icon = row?.querySelector("svg");
  return icon?.classList.contains("text-success") ? "sent" : icon?.classList.contains("text-destructive") ? "failed" : null;
})()`;
const numbersBeside = (token: string) => `(() => {
  const card = [...document.querySelectorAll("aside > *")].find((el) => el.innerText.includes("${token}"));
  return (card?.innerText.match(/\\d+/g) ?? []).map(Number);
})()`;

const reportText = (from: number, count: number) =>
  Array.from({ length: count }, (_, n) => `marker${from + n}end finding [1].`).join("\n\n");
const markers = (from: number, count: number) => Array.from({ length: count }, (_, n) => from + n);

function source(token: string, score = 0.8): Evidence {
  return {
    id: `ev-${token}`,
    url: `https://${token}.example/article`,
    title: token,
    snippet: `Finding from ${token}`,
    source: `${token}.example`,
    score,
    scoreBreakdown: { relevance: 0.8, authority: 0.7, recency: 0.6, quality: 0.9, personaFit: 0.5 },
  };
}

const started = (agent: AgentName): EventInput => ({ type: "agent.started", agent });
const completed = (agent: AgentName): EventInput => ({ type: "agent.completed", agent });
const found = (token: string, score?: number): EventInput => ({
  type: "evidence.added",
  evidence: source(token, score),
});

function finishedEvents(token: string, score: number, firstMarker: number): EventInput[] {
  return [
    ...AGENTS.flatMap((agent) => [started(agent), completed(agent)]),
    found(`${token}source`),
    { type: "confidence.updated", score },
    { type: "critic.verdict", verdict: { score, passed: true, reasons: [`${token}reason`] } },
    { type: "report.chunk", token: reportText(firstMarker, 4) },
  ];
}

async function visualProof(page: Page) {
  const directory = process.env.DC_WORK_VISUAL_PROOF_DIR;
  if (!directory) return undefined;
  const helper = pathToFileURL(path.join(directory, "capture.mjs")).href;
  const module = (await import(helper).catch(() => undefined)) as
    | {
        createVisualProofCapture: (options: { page: { screenshot: () => Promise<Buffer> } }) => {
          capture: (stage: string, caption: string) => Promise<void>;
          keep: (result: string) => Promise<void>;
        };
      }
    | undefined;
  return module?.createVisualProofCapture({ page });
}

test("starting research sends the choices and opens the new run", TEST_OPTIONS, async () => {
  const feedback: EvidenceFeedback[] = PERSONAS.flatMap((persona, p) =>
    Array.from({ length: 8 }, (_, n) => ({
      runId: `rated-${persona}`,
      evidenceId: `rated-${n}`,
      persona,
      label: n % 2 ? ("helpful" as const) : ("not-helpful" as const),
      features: [n % 2 ? 0.9 : 0.1, p * 0.3, 0.5, n * 0.1, 0.4] as EvidenceFeedback["features"],
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
    })),
  );
  const pairwise = Object.fromEntries(
    PERSONAS.map((persona, p) => [
      persona,
      { persona, weights: [0.1 + p, 0.2, 0.3, 0.4, 0.5], pairCount: 2 },
    ]),
  );
  const choices: { persona: number; depth: number; channels: Channel[] }[] = [
    { persona: 0, depth: 1, channels: [] },
    { persona: 2, depth: 5, channels: ["discord"] },
    { persona: 1, depth: 2, channels: ["telegram"] },
    { persona: 0, depth: 4, channels: ["discord", "telegram"] },
  ];

  await withApp(async (page, api) => {
    await page.beforeEveryLoad(`
        localStorage.setItem("aria:evidence-feedback:v1", ${JSON.stringify(JSON.stringify(feedback))});
        localStorage.setItem("aria:active-pairwise:v1", ${JSON.stringify(JSON.stringify(pairwise))});
      `);
    for (const [index, choice] of choices.entries()) {
      const persona = PERSONAS[choice.persona];
      const topic = `Topic ${index}: heat pumps & "cold" climates?`;
      await page.open("/");
      await page.expect(`!!document.querySelector(".ax .topic")`, true, "Redesigned home");
      await page.click(`document.querySelector(".ax .topic")`);
      await page.type(topic);
      await page.click(`document.querySelectorAll(".ax .choice")[${choice.persona}]`);
      await page.click(`document.querySelectorAll(".ax .depth label")[${choice.depth - 1}]`);
      await page.expect(
        `Number(document.querySelector(".ax .depth input:checked").value)`,
        choice.depth,
        "Chosen depth",
      );
      for (const channel of choice.channels) {
        const position = channel === "discord" ? 0 : 1;
        await page.click(`document.querySelectorAll(".ax .toggle")[${position}]`);
      }
      await page.click(`document.querySelector(".ax .btn:not(.ghost)")`);

      await page.expect("location.pathname", `/runs/run_started_${index + 1}`, "New run opens");
      await page.expect(STEPS + ".length", AGENTS.length, "Redesigned run page");
      await page.expect(`document.querySelector(".ax h1").innerText`, topic, "Its own topic");

      assert.equal(api.started.length, index + 1);
      const sent = api.started[index];
      assert.equal(sent.topic, topic);
      assert.equal(sent.persona, persona);
      assert.equal(sent.depth, choice.depth);
      assert.deepEqual([...sent.channels].sort(), choice.channels);
      assert.deepEqual(sent.activePairwiseWeights, pairwise[persona].weights);
      const model = trainFeedbackModel(feedback, persona);
      assert.ok(model);
      assert.deepEqual(sent.feedbackModel, JSON.parse(JSON.stringify(model)));
    }
  });
});

test("home follows real runs and opens the selected one", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    api.add({ id: "run_a", topic: "alphatopic", confidence: 0.12, evidenceCount: 2 });
    api.add(
      { id: "run_b", topic: "bravotopic", status: "completed", confidence: 0.83, evidenceCount: 7 },
      [...finishedEvents("bravo", 0.83, 200), { type: "run.completed" }],
    );
    api.add(
      {
        id: "run_c",
        topic: "charlietopic",
        status: "completed",
        confidence: 0.91,
        evidenceCount: 6,
      },
      [...finishedEvents("charlie", 0.91, 300), { type: "run.completed" }],
    );
    const spinning = `!!${tile("alphatopic")}?.querySelector(".animate-spin")`;

    await page.open("/");
    await page.expect(`document.querySelectorAll(".ax .tile").length`, 3, "Only the real runs");
    await page.expect(tileNumbers("alphatopic", 12, 2), true, "Active run details");
    await page.expect(tileNumbers("bravotopic", 83, 7), true, "Finished run details");
    await page.expect(tileNumbers("charlietopic", 91, 6), true, "Other run details");
    await page.expect(spinning, true, "Active run is shown as active");

    await page.run(`window.sameDocument = true`);
    api.update("run_a", { confidence: 0.57, evidenceCount: 5 });
    await page.expect(tileNumbers("alphatopic", 57, 5), true, "Updated details");
    await page.expect(spinning, true, "Still active");
    api.update("run_a", { status: "completed", confidence: 0.64 });
    await page.expect(tileNumbers("alphatopic", 64, 5), true, "Final details");
    await page.expect(spinning, false, "Shown as finished");
    assert.equal(await page.run(`window.sameDocument === true`), true);

    await page.click(tile("bravotopic"));
    await page.expect("location.pathname", "/runs/run_b", "Selected run opens");
    await page.expect(shows(".ax h1", "bravotopic"), true, "Its topic");
    await page.expect(CONFIDENCE, 83, "Its confidence");
    await page.expect(REPORT_MARKERS, markers(200, 4), "Its report");
    await page.expect(shows("aside", "bravoreason"), true, "Its verdict");
    await page.click(tab(TABS.evidence));
    await page.expect(shows("main", "bravosource"), true, "Its sources");
    await page.expect(shows("main", "charliesource"), false, "Not another run's sources");
  });
});

test("the run page follows live progress through to the report", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    const proof = await visualProof(page);
    const id = "run_live";
    api.add({ id, topic: "livetopic", channels: ["telegram", "discord"] }, [
      { type: "run.started", runId: id, topic: "livetopic", persona: "student" },
      started("Researcher"),
    ]);
    await page.open("/");
    await page.expect(`!!${tile("livetopic")}`, true, "Run is listed on the redesigned home");
    await proof?.capture("home", "The redesigned home page lists the real run in progress.");
    await page.run(`window.sameDocument = true`);
    await page.click(tile("livetopic"));

    await page.expect(STEPS, ["running", "idle", "idle", "idle", "idle"], "First agent working");
    await page.expect(SELECTED_TAB, TABS.activity, "Activity opens first");

    api.emit(id, completed("Researcher"), started("Validator"), found("firstsource"));
    api.emit(id, found("secondsource"), { type: "confidence.updated", score: 0.38 });
    await page.expect(STEPS, ["done", "running", "idle", "idle", "idle"], "Second agent working");
    await page.expect(SOURCE_COUNT, 2, "Sources so far");
    await page.expect(CONFIDENCE, 38, "Confidence so far");
    await page.expect(shows("main", "secondsource"), true, "Activity shows the new source");

    api.emit(id, completed("Validator"), started("Critic"), {
      type: "critic.verdict",
      verdict: { score: 0.38, passed: false, reasons: ["rejectedreason"] },
    });
    await page.expect(shows("aside", "rejectedreason"), true, "Critic's rejection");
    await page.expect(numbersBeside("rejectedreason"), [], "No retry yet");
    api.emit(id, completed("Critic"), { type: "retry.scheduled", attempt: 1, reason: "again" });
    api.update(id, { retries: 1 });
    await page.expect(numbersBeside("rejectedreason"), [1], "Retry count");
    await page.expect(SOURCE_COUNT, 0, "The retry starts with no sources");

    api.emit(id, started("Researcher"));
    await page.expect(`${STEPS}[0]`, "running", "Research is running again");
    api.emit(id, completed("Researcher"), found("thirdsource"), found("fourthsource", 0.7));
    api.emit(id, found("fifthsource", 0.6), { type: "confidence.updated", score: 0.77 });
    api.emit(id, {
      type: "critic.verdict",
      verdict: { score: 0.77, passed: true, reasons: ["acceptedreason"] },
    });
    await page.expect(SOURCE_COUNT, 3, "Sources after the retry");
    await page.expect(CONFIDENCE, 77, "Final confidence");
    await page.expect(shows("aside", "acceptedreason"), true, "Critic's approval");
    await page.expect(shows("aside", "rejectedreason"), false, "The old verdict is replaced");
    await proof?.capture("progress", "Live progress after a retry: agents, sources and verdict.");

    api.emit(id, started("Synthesizer"), { type: "report.chunk", token: reportText(1, 5) });
    api.emit(id, { type: "report.chunk", token: `\n\n${reportText(6, 5)}` });
    api.emit(id, completed("Synthesizer"), started("Deliverer"));
    await page.expect(STEPS, ["done", "done", "done", "done", "running"], "Delivering");
    const delivery = { runId: id, at: new Date().toISOString() };
    api.emit(id, {
      type: "delivery.sent",
      delivery: { ...delivery, id: "d1", channel: "telegram", status: "sent", target: "senttoken" },
    });
    api.emit(id, {
      type: "delivery.sent",
      delivery: {
        ...delivery,
        id: "d2",
        channel: "discord",
        status: "failed",
        detail: "failtoken",
      },
    });
    await page.expect(statusIcon("senttoken"), "sent", "Sent delivery");
    await page.expect(statusIcon("failtoken"), "failed", "Failed delivery");
    await page.expect(SELECTED_TAB, TABS.activity, "Activity stays selected while running");

    api.emit(id, completed("Deliverer"), { type: "run.completed" });
    await page.expect(SELECTED_TAB, TABS.report, "The report opens when the run finishes");
    await page.expect(REPORT_MARKERS, markers(1, 10), "The complete report");
    await page.expect(CAN_SAVE_REPORT, true, "The report is final");
    await page.expect(
      STEPS,
      AGENTS.map(() => "done"),
      "All agents finished",
    );
    assert.equal(await page.run(`window.sameDocument === true`), true);
    await proof?.capture("report", "The finished run opens its report, with delivery results.");

    await page.click(tab(TABS.evidence));
    for (const token of ["thirdsource", "fourthsource", "fifthsource"]) {
      const link = `!!document.querySelector('main a[href="https://${token}.example/article"]')`;
      await page.expect(link, true, "Each current source is listed");
    }
    await page.expect(shows("main", "firstsource"), false, "Sources before the retry are gone");
    await proof?.keep("The live run was followed from home to its finished report.");
  });
});

test("a tab the user picked stays selected when the run finishes", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    for (const picked of [TABS.evidence, TABS.reasoning, TABS.activity]) {
      const id = `run_picked_${picked}`;
      api.add({ id, topic: `picked${picked}` }, finishedEvents("kept", 0.8, 1));
      await page.open(`/runs/${id}`);
      await page.expect(STEPS + ".length", AGENTS.length, "Redesigned run page");
      await page.expect(SOURCE_COUNT, 1, "Progress has loaded");
      await page.expect(SELECTED_TAB, TABS.activity, "Activity opens first");
      await page.expect(runState("running"), true, "The run is in progress");
      if (picked === TABS.activity) await page.click(tab(TABS.evidence));
      await page.click(tab(picked));
      await page.expect(SELECTED_TAB, picked, "The picked tab is selected");

      api.emit(id, { type: "run.completed" });
      await page.expect(runState("completed"), true, "The page shows the run as finished");
      await page.expect(SELECTED_TAB, picked, "The picked tab is still selected");
      const content = picked === TABS.reasoning ? VISIBLE_CHARTS : shows("main", "keptsource");
      await page.expect(content, true, "Its content is visible");
    }
  });
});

test("a finished run opens on its report", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    api.add({ id: "run_done", topic: "donetopic", status: "completed", confidence: 0.8 }, [
      ...finishedEvents("done", 0.8, 40),
      { type: "run.completed" },
    ]);
    api.add({ id: "run_failed", topic: "brokentopic", status: "failed", confidence: 0.4 }, [
      started("Researcher"),
      { type: "run.failed", error: "providererrortoken" },
    ]);
    const alerts = `[...document.querySelectorAll("main [role=alert]")].map((alert) => alert.innerText.includes("providererrortoken"))`;

    await page.open("/runs/run_done");
    await page.expect(STEPS + ".length", AGENTS.length, "Redesigned run page");
    await page.expect(runState("completed"), true, "Shown as completed");
    await page.expect(SELECTED_TAB, TABS.report, "Report is selected");
    await page.expect(REPORT_MARKERS, markers(40, 4), "Its report");
    await page.expect(CAN_SAVE_REPORT, true, "The report can be saved");
    await page.expect(alerts, [], "No failure is shown");

    await page.open("/runs/run_failed");
    await page.expect(runState("failed"), true, "Shown as failed");
    await page.expect(SELECTED_TAB, TABS.report, "Report is selected");
    await page.expect(alerts, [true], "Its own failure is shown");
    await page.expect(REPORT_MARKERS, [], "No report is invented");
    await page.expect(CAN_SAVE_REPORT, false, "There is nothing to save");
  });
});

// Reads the colours Chrome actually applies, blending any transparency over what is behind it.
const APPEARANCE = `(() => {
  const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (color) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const over = (top, base) => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3]));
  const background = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor));
    return layers.reverse().reduce((base, layer) => over(layer, base), [255, 255, 255]);
  };
  const luminance = (color) => color
    .map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const light = (el) => luminance(background(el)) > 0.8;
  const visible = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 0;
  const main = document.querySelector(".ax main");
  const rail = document.querySelector(".ax nav").getBoundingClientRect();
  const cards = [...main.querySelectorAll(".card, .panel")].filter(visible);
  const unreadable = [...main.querySelectorAll("*")].filter((el) => {
    if (!visible(el) || el.closest("svg, :disabled, .idle")) return false;
    if (![...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim())) return false;
    const behind = background(el);
    const text = luminance(over(rgba(getComputedStyle(el).color), behind));
    const [high, low] = [text, luminance(behind)].sort((a, b) => b - a);
    return (high + 0.05) / (low + 0.05) < 3;
  });
  const detail = main.querySelector("aside")?.getBoundingClientRect();
  const content = main.querySelector("[role=tablist]")?.getBoundingClientRect();
  return {
    rail: rail.left === 0 && rail.width > 0 && rail.width < 120 && !!document.querySelector(".ax nav svg"),
    besideRail: main.getBoundingClientRect().left >= rail.right,
    lightCanvas: light(main),
    darkText: luminance(rgba(getComputedStyle(main).color).slice(0, 3)) < 0.1,
    cards: cards.length > 1 && cards.every(light),
    unreadable: unreadable.map((el) => el.outerHTML.slice(0, 160)),
    detailPanel: !!detail && !!content && detail.width > 0 && detail.left > content.left + 300,
  };
})()`;

test("every page uses the light redesigned layout", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    api.add({ id: "run_live", topic: "livetopic" }, [started("Researcher"), found("livesource")]);
    api.add({ id: "run_done", topic: "donetopic", status: "completed", confidence: 0.8 }, [
      ...finishedEvents("done", 0.8, 1),
      { type: "run.completed" },
    ]);
    const expected = {
      rail: true,
      besideRail: true,
      lightCanvas: true,
      darkText: true,
      cards: true,
      unreadable: [],
    };
    const visits = [
      { path: "/", loaded: `document.querySelectorAll(".ax .tile").length === 2`, run: false },
      { path: "/runs/run_live", loaded: `${SOURCE_COUNT} === 1`, run: true },
      { path: "/runs/run_done", loaded: CAN_SAVE_REPORT, run: true },
    ];
    for (const { path: pathname, loaded, run } of visits) {
      await page.open(pathname);
      await page.expect(`!!document.querySelector(".ax main")`, true, `${pathname} is redesigned`);
      await page.expect(loaded, true, `${pathname} has loaded its data`);
      await page.expect(APPEARANCE, { ...expected, detailPanel: run }, `${pathname} appearance`);
    }
  });
});

test("the sidebar opens reports, personas and settings", TEST_OPTIONS, async () => {
  await withApp(async (page, api) => {
    api.add({ id: "run_one", topic: "onetopic", status: "completed" });
    api.add({ id: "run_two", topic: "twotopic", status: "failed", persona: "founder" });
    const link = (path: string) => `document.querySelector('.ax nav a[href="${path}"]:not(.logo)')`;
    const current = `document.querySelector(".ax nav a[aria-current=page]")?.getAttribute("href")`;
    const tiles = `document.querySelectorAll(".ax .tile").length`;

    await page.open("/");
    await page.click(link("/reports"));
    await page.expect("location.pathname", "/reports", "Reports opens");
    await page.expect(current, "/reports", "Reports is marked");
    await page.expect(tiles, 2, "Every run is listed");
    await page.click(`document.querySelector(".ax .search")`);
    await page.type("onet");
    await page.expect(tiles, 1, "Search narrows the list");

    await page.click(link("/personas"));
    await page.expect(current, "/personas", "Personas is marked");
    await page.expect(`document.querySelectorAll(".ax .cards .card").length`, 3, "Three personas");
    await page.click(`document.querySelectorAll(".ax .cards .btn")[2]`);
    await page.expect("location.pathname", "/", "Home opens");
    await page.expect(
      `[...document.querySelectorAll(".ax .choice")].findIndex((c) => c.getAttribute("aria-pressed") === "true")`,
      2,
      "The chosen persona is selected",
    );

    await page.click(link("/settings"));
    await page.expect(current, "/settings", "Settings is marked");
    await page.expect(`document.querySelectorAll(".ax .connection").length`, 5, "Connections");
    await page.click(link("/"));
    await page.expect("location.pathname", "/", "Home again");
  });
});
