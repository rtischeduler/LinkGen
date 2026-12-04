import test from "node:test";
import assert from "node:assert/strict";
import { genSubdomain, pickDomain, isValidLabel, EDU_TERMS } from "../src/random.mjs";

test("generated subdomains are valid DNS labels in every style", () => {
  for (const style of ["one", "two", "num"]) for (let i = 0; i < 300; i++) assert.ok(isValidLabel(genSubdomain(Math.random, style)), style);
  assert.ok(EDU_TERMS.every((t) => /^[a-z]+$/.test(t)));
});

test("two-word names use two different terms", () => {
  for (let i = 0; i < 200; i++) { const [a, b] = genSubdomain(Math.random, "two").split("-"); assert.notEqual(a, b); }
});

test("pickDomain respects range and skips private", () => {
  const rows = [
    { domain: "a.com", hosts: 1, status: "public" }, { domain: "b.com", hosts: 5, status: "public" },
    { domain: "c.com", hosts: 2, status: "private" }, { domain: "d.com", hosts: 50, status: "" },
  ];
  for (let i = 0; i < 100; i++) assert.equal(pickDomain(rows, { min: 1, max: 5 }).domain === "c.com", false);
  for (let i = 0; i < 100; i++) assert.ok(["a.com", "b.com"].includes(pickDomain(rows, { min: 1, max: 5 }).domain));
  assert.equal(pickDomain(rows, { min: 100, max: 200 }), null);
});
