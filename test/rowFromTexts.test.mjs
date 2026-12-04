import test from "node:test";
import assert from "node:assert/strict";
import { rowFromTexts } from "../src/freedns.mjs";

test("parses a normal registry row", () => {
  const r = rowFromTexts(["example.com (1,234 hosts in use)", "public", "bob", "12 days ago"], "example.com", "/subdomain/?x=1");
  assert.equal(r.domain, "example.com");
  assert.equal(r.hosts, 1234);
  assert.equal(r.status, "public");
  assert.equal(r.owner, "bob");
  assert.equal(r.ageDays, 12);
  assert.equal(r.href, "https://freedns.afraid.org/subdomain/?x=1");
});

test("tolerates status inside a longer cell and age in other units", () => {
  const r = rowFromTexts(["foo.net (0 hosts in use)", "Public domain", "3 years ago"], "foo.net");
  assert.equal(r.status, "public");
  assert.equal(r.hosts, 0);
  assert.equal(r.ageText, "3 years ago");
});

test("ignores non-domain rows", () => {
  assert.equal(rowFromTexts(["Home", "Login", "Help"]), null);
});

import { pageStats } from "../src/freedns.mjs";
test("pageStats ignores private rows when finding max hosts", () => {
  const st = pageStats([{ status: "private", hosts: 50 }, { status: "public", hosts: 0 }, { status: "", hosts: 3 }]);
  assert.deepEqual(st, { all: 3, priv: 1, zero: 1, maxHosts: 3 });
});
