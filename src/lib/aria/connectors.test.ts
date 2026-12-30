import assert from "node:assert/strict";
import test from "node:test";
import { SearchConnectorError, serperSearch } from "./connectors.ts";

test("Serper retries a 400 once with a simplified query", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.SERPER_API_KEY;
  const submittedQueries: string[] = [];
  process.env.SERPER_API_KEY = "test-key";
  globalThis.fetch = (async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { q: string; num: number };
    submittedQueries.push(body.q);
    if (submittedQueries.length === 1) {
      return Response.json({ message: "Invalid query syntax" }, { status: 400 });
    }
    return Response.json({ organic: [] });
  }) as typeof fetch;

  try {
    const results = await serperSearch(
      'unique fallback test topic (site:example.com OR site:sample.org) "pricing"',
      7,
    );
    assert.deepEqual(results, []);
    assert.equal(submittedQueries.length, 2);
    assert.match(submittedQueries[0], /site:example\.com/);
    assert.doesNotMatch(submittedQueries[1], /site:|[()"]/);
    assert.match(submittedQueries[1], /unique fallback test topic pricing/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = originalKey;
  }
});

test("Serper exposes bounded upstream details when a simplified retry also fails", async () => {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.SERPER_API_KEY;
  process.env.SERPER_API_KEY = "test-key";
  globalThis.fetch = (async () =>
    Response.json({ message: "Invalid request payload" }, { status: 400 })) as typeof fetch;

  try {
    await assert.rejects(
      serperSearch("unique failed retry diagnostic (site:example.com OR site:sample.org)"),
      (error: unknown) =>
        error instanceof SearchConnectorError &&
        error.message.includes("status 400") &&
        error.message.includes("Invalid request payload"),
    );
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.SERPER_API_KEY;
    else process.env.SERPER_API_KEY = originalKey;
  }
});
