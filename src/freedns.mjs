const SITE = "https://freedns.afraid.org";
const LOGIN_PAGE = SITE + "/zc.php?step=2";
const REGISTRY = SITE + "/domain/registry/";
const UA = (globalThis.navigator && navigator.userAgent) || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const JAR_KEY = "LG_COOKIES";

export class FreeDNSError extends Error {
  constructor(message, status = 0, trail = []) {
    super(message);
    this.name = "FreeDNSError";
    this.status = status;
    this.trail = trail;
  }
}

export function createCookieJar(key = JAR_KEY) {
  const load = () => {
    try { return new Map(Object.entries(JSON.parse(localStorage.getItem(key)) || {})); } catch { return new Map(); }
  };
  const jar = load();
  const dropped = [];
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(jar))); } catch {}
  };
  const split = (headers) => {
    if (typeof headers.getSetCookie === "function") {
      const list = headers.getSetCookie();
      if (list.length) return list;
    }
    const raw = headers.get("set-cookie");
    return raw ? raw.split(/,(?=\s*[A-Za-z0-9_.\-]+=)/) : [];
  };
  return {
    absorb(headers) {
      for (const line of split(headers)) {
        const pair = line.split(";")[0];
        const eq = pair.indexOf("=");
        if (eq < 1) continue;
        const name = pair.slice(0, eq).trim();
        const value = pair.slice(eq + 1).trim();
        if (/max-age=0|expires=thu, 01[- ]jan[- ]1970/i.test(line) || value === "" || value === "deleted") { jar.delete(name); dropped.push(name); }
        else jar.set(name, value);
      }
      save();
    },
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
    has: (name) => jar.has(name),
    size: () => jar.size,
    names: () => [...jar.keys()],
    dropped: () => [...dropped],
    clear() { jar.clear(); save(); },
  };
}

const parse = (html) => new DOMParser().parseFromString(html, "text/html");
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

export function isLoginPage(html) {
  // A signed-in page always has a Logout link, so a password field next to one is not a login page.
  return /<input[^>]+type=["']?password/i.test(html) && !/logout/i.test(html);
}

// Always talk to FreeDNS over https on its own host, whatever scheme the registry link used.
export function toSite(url, site = SITE) {
  try {
    const u = new URL(url, site + "/");
    if (/(^|\.)freedns\.afraid\.org$/i.test(u.hostname)) return site + u.pathname + u.search;
    return u.href;
  } catch { return url; }
}

const HOSTS_RE = /\(\s*([\d,]+)\s+hosts?\s+in\s+use\s*\)/i;
const AGO_RE = /\d[\d,]*\s+(?:second|minute|hour|day|week|month|year)s?\s+ago/i;

// Pure row builder (testable without a DOM). texts = trimmed text of each cell,
// linkText/href = the domain anchor if there is one. Returns null if this is not a domain row.
export function rowFromTexts(texts, linkText = "", href = "", base = REGISTRY) {
  const all = texts.join(" | ");
  const hostsMatch = all.match(HOSTS_RE);
  if (!hostsMatch) return null;
  const first = texts[0] || "";
  const domain = clean(linkText || first.replace(HOSTS_RE, "")).toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(domain)) return null;
  const rest = texts.slice(1);
  const statusIndex = rest.findIndex((t) => /\b(public|private)\b/i.test(t));
  const status = statusIndex >= 0 ? rest[statusIndex].match(/\b(public|private)\b/i)[1].toLowerCase() : "";
  const ageText = (all.match(AGO_RE) || [""])[0];
  const ageDays = /day/i.test(ageText) ? Number(ageText.match(/[\d,]+/)[0].replace(/,/g, "")) : 0;
  const ownerCell = statusIndex >= 0 ? rest[statusIndex + 1] : "";
  const owner = ownerCell && !AGO_RE.test(ownerCell) ? ownerCell : "";
  let url = "";
  try { url = href ? new URL(href, base).href : ""; } catch {}
  return { domain, hosts: Number(hostsMatch[1].replace(/,/g, "")), status, owner, ageDays, ageText, href: url };
}

// Counts used to find the last page that still has usable (non-private, in-use) domains.
export function pageStats(rows) {
  const usable = rows.filter((r) => r.status !== "private");
  return {
    all: rows.length,
    priv: rows.length - usable.length,
    zero: usable.filter((r) => r.hosts === 0).length,
    maxHosts: usable.reduce((m, r) => Math.max(m, r.hosts), 0),
  };
}

export function parseRegistry(html) {
  const doc = parse(html);
  const rows = [];
  let seen = 0;
  let sample = "";
  for (const tr of doc.querySelectorAll("tr")) {
    if (tr.querySelector("tr")) continue; // layout row wrapping another table
    const cells = [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName));
    if (cells.length < 3) continue;
    const texts = cells.map((c) => clean(c.textContent));
    if (!HOSTS_RE.test(texts.join(" | "))) continue;
    seen++;
    if (!sample) sample = texts.join(" | ").slice(0, 300);
    const link = cells[0].querySelector("a") || tr.querySelector("a");
    const row = rowFromTexts(texts, link ? link.textContent : "", link ? link.getAttribute("href") : "");
    if (row) rows.push(row);
  }
  const text = clean(doc.body ? doc.body.textContent : "");
  const total = Number((text.match(/of\s+([\d,]+)\s+total/i) || [])[1]?.replace(/,/g, "") || 0);
  const pages = Number((text.match(/Page\s*of\s+([\d,]+)/i) || text.match(/\(\s*\d+\s+of\s+([\d,]+)\s*\)/i) || [])[1]?.replace(/,/g, "") || 0);
  return { rows, total, pages, seen, sample };
}


export const SERVICES = [
  { id: "vercel", name: "Vercel", ip: "76.76.21.21" },
  { id: "render", name: "Render", ip: "216.24.57.1" },
];

export function domainIdFromHref(href) {
  const m = String(href || "").match(/(?:edit_domain_id|domain_id|domain|id)=(\d+)/i) || String(href || "").match(/\/(\d+)\/?(?:[?#].*)?$/);
  return m ? m[1] : "";
}

// Plain description of the add-subdomain <form> (DOM part, no logic).
export function describeSubdomainForm(html, base) {
  const doc = parse(html);
  const forms = [...doc.querySelectorAll("form")];
  const form = forms.find((f) => f.querySelector("[name=subdomain]")) || forms.find((f) => f.querySelector("select[name=type]"));
  if (!form) return null;
  const fields = [];
  for (const el of form.querySelectorAll("input[name], select[name], textarea[name]")) {
    const tag = el.tagName.toLowerCase();
    const f = { name: el.getAttribute("name"), kind: tag, type: (el.getAttribute("type") || "text").toLowerCase(), value: el.getAttribute("value") ?? "", checked: el.hasAttribute("checked") };
    if (tag === "select") f.options = [...el.querySelectorAll("option")].map((o) => ({ value: o.getAttribute("value") ?? clean(o.textContent), text: clean(o.textContent), selected: o.hasAttribute("selected") }));
    if (tag === "textarea") f.value = el.textContent;
    fields.push(f);
  }
  const img = form.querySelector('img[src*="securimage" i], img[src*="captcha" i]') || form.querySelector("img");
  let action = base;
  try { action = new URL(form.getAttribute("action") || base, base).href; } catch {}
  let captchaSrc = "";
  try { captchaSrc = img ? new URL(img.getAttribute("src"), base).href : ""; } catch {}
  return { action, method: (form.getAttribute("method") || "post").toLowerCase(), fields, captchaSrc };
}

// Pure: fill the described form. values = { type, subdomain, address, domain, captcha }.
export function fillSubdomainForm(desc, values) {
  const body = new URLSearchParams();
  const found = { subdomain: false, address: false, captcha: false };
  let submitDone = false;
  for (const f of desc.fields) {
    const n = f.name;
    if (f.kind === "select") {
      let opt;
      if (/^type$/i.test(n)) opt = f.options.find((o) => o.value.toUpperCase() === (values.type || "A")) || f.options.find((o) => o.text.toUpperCase().startsWith(values.type || "A"));
      else if (/domain/i.test(n)) opt = f.options.find((o) => o.text.toLowerCase().replace(/\s.*$/, "") === String(values.domain).toLowerCase());
      opt = opt || f.options.find((o) => o.selected) || f.options[0];
      if (opt) body.set(n, opt.value);
    } else if (f.type === "checkbox" || f.type === "radio") {
      if (f.checked) body.set(n, f.value || "on");
    } else if (f.type === "submit") {
      if (!submitDone) { body.set(n, f.value || "Save!"); submitDone = true; }
    } else if (f.type === "hidden") {
      body.set(n, f.value);
    } else if (/subdomain/i.test(n)) { body.set(n, values.subdomain); found.subdomain = true; }
    else if (/captcha|security|^code$/i.test(n)) { body.set(n, values.captcha); found.captcha = true; }
    else if (/^(address|destination|ip|data|value)$/i.test(n)) { body.set(n, values.address); found.address = true; }
    else body.set(n, f.value);
  }
  const missing = Object.entries(found).filter(([, ok]) => !ok).map(([k]) => k);
  return { body: body.toString(), missing };
}

// Pure: decide whether a save response worked.
export function interpretSave(html) {
  const text = clean(String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/&nbsp;/g, " "));
  const stillForm = /<input[^>]+name=["']?(captcha_code|subdomain)["' >]/i.test(html);
  if (/(security|captcha|verification)[^.]{0,60}(incorrect|wrong|invalid|did not match|failed)|(incorrect|wrong|invalid) (security |captcha |verification )?code/i.test(text)) {
    return { ok: false, retry: true, message: "Wrong captcha, try the new one." };
  }
  const bad = text.match(/[^.!]{0,70}(already (?:exists|taken|in use|registered)|is taken|not available|not allowed|invalid|cannot|must be|too (?:short|long)|error)[^.!]{0,70}/i);
  if (bad) return { ok: false, retry: false, message: clean(bad[0]) };
  if (stillForm) return { ok: false, retry: true, message: "FreeDNS did not accept the form." };
  return { ok: true, retry: false, message: "Registered." };
}

export function createFreeDNS({ fetch: send, log = () => {}, cookies = createCookieJar() } = {}) {
  async function request(url, init = {}, hops = 6) {
    const { binary = false, ...first } = init;
    let current = url;
    let options = first;
    for (let i = 0; i <= hops; i++) {
      const headers = {
        "User-Agent": UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": SITE + "/",
        ...(options.headers || {}),
      };
      const cookie = cookies.header();
      if (cookie) headers.Cookie = cookie;
      const response = await send(current, { ...options, headers, redirect: "manual" });
      cookies.absorb(response.headers);
      log("[freedns]", options.method || "GET", current, response.status);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        try { await response.body?.cancel(); } catch {}
        current = new URL(location, current).href;
        options = { method: "GET" };
        continue;
      }
      if (binary) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        return { status: response.status, url: current, bytes, type: response.headers.get("content-type") || "image/png" };
      }
      const html = await response.text();
      return { status: response.status, url: current, html };
    }
    throw new FreeDNSError("Too many redirects");
  }

  async function login(username, password) {
    cookies.clear();
    const page = await request(LOGIN_PAGE);
    const doc = parse(page.html);
    const form = [...doc.querySelectorAll("form")].find((f) => f.querySelector("input[type=password]"));
    const fields = new URLSearchParams();
    let action = LOGIN_PAGE;
    if (form) {
      action = new URL(form.getAttribute("action") || LOGIN_PAGE, LOGIN_PAGE).href;
      for (const input of form.querySelectorAll("input[name]")) {
        const type = (input.getAttribute("type") || "text").toLowerCase();
        const name = input.getAttribute("name");
        if (type === "password") fields.set(name, password);
        else if (type === "checkbox") fields.set(name, input.getAttribute("value") || "1");
        else if (type === "submit") fields.set(name, input.getAttribute("value") || "Login");
        else if (type === "hidden") fields.set(name, input.getAttribute("value") || "");
        else if (type === "text" || type === "email") fields.set(name, username);
      }
    }
    if (!fields.has("username")) fields.set("username", username);
    if (!fields.has("password")) fields.set("password", password);
    if (!fields.has("remember")) fields.set("remember", "1");
    if (!fields.has("submit")) fields.set("submit", "Login");
    if (!fields.has("action")) fields.set("action", "auth");
    const result = await request(action, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Origin": SITE, "Referer": LOGIN_PAGE },
      body: fields.toString(),
    });
    if (isLoginPage(result.html) || !/logout/i.test(result.html)) {
      const reason = clean(parse(result.html).body?.textContent || "").match(/(invalid[^.]{0,80}|incorrect[^.]{0,80}|captcha[^.]{0,80}|not activated[^.]{0,80})/i);
      cookies.clear();
      throw new FreeDNSError(reason ? reason[1] : "Login failed", result.status === 200 ? 403 : result.status);
    }
    return true;
  }

  async function logout() {
    try { await request(SITE + "/logout/"); } catch {}
    cookies.clear();
  }

  async function registryPage(page = 1) {
    const url = page === 1 ? REGISTRY : `${REGISTRY}page-${page}.html`;
    const result = await request(url);
    if (result.status !== 200) throw new FreeDNSError("Registry page " + page + " returned " + result.status, result.status);
    if (isLoginPage(result.html)) throw new FreeDNSError("Session expired", 401);
    const parsed = parseRegistry(result.html);
    if (!parsed.rows.length) {
      log("[freedns] page", page, "parsed to 0 rows; candidate rows:", parsed.seen, "sample:", parsed.sample, "html length:", result.html.length);
      throw new FreeDNSError(`Registry page ${page} had no readable domain rows (${parsed.seen} candidates, ${result.html.length} bytes)`, 502);
    }
    return parsed;
  }

  async function subdomainForm(href) {
    const id = domainIdFromHref(href);
    const urls = [...new Set([id && `${SITE}/subdomain/edit.php?edit_domain_id=${id}`, toSite(href)].filter(Boolean))];
    const trail = [`registry link: ${href}`, `cookies held: ${cookies.names().join(", ") || "none"}; dropped by server: ${cookies.dropped().join(", ") || "none"}`];
    let loginAt = "";
    for (const url of urls) {
      const page = await request(url);
      const text = clean(parse(page.html).body?.textContent || "").slice(0, 160);
      const login = isLoginPage(page.html);
      trail.push(`GET ${url} -> ${page.url} [${page.status}] ${page.html.length} bytes, sign-in page: ${login}, text: ${text}`);
      if (login) { loginAt = page.url; continue; }
      const desc = describeSubdomainForm(page.html, page.url);
      if (!desc) continue;
      let captcha = null;
      if (desc.captchaSrc) {
        const img = await request(toSite(desc.captchaSrc), { headers: { Referer: page.url, Accept: "image/*,*/*;q=0.8" }, binary: true });
        trail.push(`captcha ${desc.captchaSrc} [${img.status}] ${img.bytes ? img.bytes.length : 0} bytes`);
        if (img.status === 200 && img.bytes.length) captcha = { bytes: img.bytes, type: img.type };
      }
      return { url: page.url, desc, captcha };
    }
    trail.push(`cookies after: ${cookies.names().join(", ") || "none"}; dropped by server: ${cookies.dropped().join(", ") || "none"}`);
    log("[freedns] form lookup failed\n" + trail.join("\n"));
    if (loginAt) throw new FreeDNSError("FreeDNS asked for sign-in again at " + loginAt, 401, trail);
    throw new FreeDNSError("Could not find FreeDNS's add subdomain form for this domain", 0, trail);
  }

  async function saveSubdomain(form, values) {
    const { body, missing } = fillSubdomainForm(form.desc, values);
    if (missing.length) throw new FreeDNSError("FreeDNS form has no field for: " + missing.join(", "));
    const result = await request(form.desc.action, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Origin": SITE, "Referer": form.url },
      body,
    });
    if (isLoginPage(result.html)) throw new FreeDNSError("Session expired", 401);
    return interpretSave(result.html);
  }

  return { cookies, request, login, logout, registryPage, subdomainForm, saveSubdomain };
}
