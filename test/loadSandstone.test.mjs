import test from "node:test";
import assert from "node:assert/strict";
import { loadSandstone } from "../src/proxy.mjs";

test("imports sandstone once, sequentially, and memoizes", async () => {
  const calls = [];
  const importer = async (u) => { calls.push(u); return { id: calls.length }; };
  const [a, b] = await Promise.all([loadSandstone(() => {}, importer, ["a/", "b/"]), loadSandstone(() => {}, importer, ["a/", "b/"])]);
  assert.equal(calls.length, 1);
  assert.equal(a, b);
});
