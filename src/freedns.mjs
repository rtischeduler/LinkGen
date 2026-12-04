const SITE = "https://freedns.afraid.org";
const LOGIN_PAGE = SITE + "/zc.php?step=2";
const REGISTRY = SITE + "/domain/registry/";
const UA = (globalThis.navigator && navigator.userAgent) || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const JAR_KEY = "LG_COOKIES";

export class FreeDNSError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "FreeDNSError";
    this.status = status;
  }
}

export function createCookieJar(key = JAR_KEY) {
  const load = () => {
    try { return new Map(Object.entries(JSON.parse(localStorage.getItem(key)) || {})); } catch { return new Map(); }
  };
  const jar = load();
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
        if (/max-age=0|expires=thu, 01[- ]jan[- ]1970/i.test(line) || value === "" || value === "deleted") jar.delete(name);
        else jar.set(name, value);
      }
      save();
    },
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
    has: (name) => jar.has(name),
    size: () => jar.size,
    clear() { jar.clear(); save(); },
  };
}

const parse = (html) => new DOMParser().parseFromString(html, "text/html");
const clean = (s) => String(s || "").replace(/\s+/g, " ").trim();

export function isLoginPage(html) {
  return /<input[^>]+type=["']?password/i.test(html);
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

export function createFreeDNS({ fetch: send, log = () => {}, cookies = createCookieJar() } = {}) {
  async function request(url, init = {}, hops = 6) {
    let current = url;
    let options = init;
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

  return { cookies, request, login, logout, registryPage };
}
