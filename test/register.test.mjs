import test from "node:test";
import assert from "node:assert/strict";
import { fillSubdomainForm, interpretSave, domainIdFromHref, SERVICES } from "../src/freedns.mjs";

const desc = { fields: [
  { name: "type", kind: "select", type: "text", value: "", options: [{ value: "A", text: "A", selected: true }, { value: "CNAME", text: "CNAME" }] },
  { name: "subdomain", kind: "input", type: "text", value: "" },
  { name: "domain_id", kind: "select", type: "text", value: "", options: [{ value: "1", text: "other.com (public)", selected: true }, { value: "42", text: "mine.net (public)" }] },
  { name: "address", kind: "input", type: "text", value: "" },
  { name: "captcha_code", kind: "input", type: "text", value: "" },
  { name: "wildcard", kind: "input", type: "checkbox", value: "1", checked: false },
  { name: "csrf", kind: "input", type: "hidden", value: "tok" },
  { name: "send", kind: "input", type: "submit", value: "Save!" },
] };

test("fills the add-subdomain form", () => {
  const { body, missing } = fillSubdomainForm(desc, { type: "A", subdomain: "algebra-lab", address: "76.76.21.21", domain: "mine.net", captcha: "abc12" });
  const p = new URLSearchParams(body);
  assert.deepEqual(missing, []);
  assert.equal(p.get("subdomain"), "algebra-lab");
  assert.equal(p.get("address"), "76.76.21.21");
  assert.equal(p.get("domain_id"), "42");
  assert.equal(p.get("captcha_code"), "abc12");
  assert.equal(p.get("type"), "A");
  assert.equal(p.get("csrf"), "tok");
  assert.equal(p.has("wildcard"), false);
  assert.equal(p.get("send"), "Save!");
});

test("reports fields the form lacks", () => {
  assert.deepEqual(fillSubdomainForm({ fields: [] }, { subdomain: "x" }).missing.sort(), ["address", "captcha", "subdomain"]);
});

test("interprets save responses", () => {
  assert.equal(interpretSave("<p>The security code was incorrect</p><input name=captcha_code>").retry, true);
  assert.match(interpretSave("<p>That subdomain already exists.</p>").message, /already exists/);
  assert.equal(interpretSave("<h1>Subdomains</h1><table><tr><td>algebra.mine.net</td></tr></table>").ok, true);
});

test("services and id parsing", () => {
  assert.deepEqual(SERVICES.map((s) => `${s.name}:${s.ip}`), ["Vercel:76.76.21.21", "Render:216.24.57.1"]);
  assert.equal(domainIdFromHref("https://freedns.afraid.org/subdomain/edit.php?edit_domain_id=987"), "987");
});
