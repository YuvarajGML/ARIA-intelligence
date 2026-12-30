import assert from "node:assert/strict";
import test from "node:test";
import { clusterEchoSources } from "./echoCluster.ts";

test("echo clustering collapses repeated primary-source rewrites", () => {
  const result = clusterEchoSources([
    {
      id: "a",
      url: "https://alpha.example/article",
      title: "Acme reports Q3 filing results",
      snippet: "According to Acme Corp's Q3 filing, revenue rose in 2026",
      score: 0.8,
    },
    {
      id: "b",
      url: "https://beta.example/article",
      title: "Acme filing reveals third-quarter growth",
      snippet: "According to Acme Corp's Q3 filing, revenue rose sharply in 2026",
      score: 0.7,
    },
    {
      id: "c",
      url: "https://gamma.example/article",
      title: "Acme Q3 filing summary",
      snippet: "According to Acme Corp's Q3 filing, revenue growth reached 2026",
      score: 0.75,
    },
  ]);

  assert.equal(new Set(result.map((item) => item.clusterId)).size, 1);
  assert.equal(result[0].clusterSize, 3);
  assert.equal(
    result.reduce((total, item) => total + item.independentWeight, 0),
    1,
  );
});
