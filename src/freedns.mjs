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

export function parseRegistry(html) {
  const doc = parse(html);
  const rows = [];
  for (const tr of doc.querySelectorAll("tr")) {
    const cells = [...tr.children].filter((c) => /^(TD|TH)$/.test(c.tagName));
    if (cells.length < 4) continue;
    const first = clean(cells[0].textContent);
    const hostsMatch = first.match(/\(([\d,]+)\s+hosts?\s+in\s+use\)/i);
    if (!hostsMatch) continue;
    const link = cells[0].querySelector("a");
    const domain = clean(link ? link.textContent : first.replace(hostsMatch[0], "")).toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z0-9-]+$/i.test(domain)) continue;
    const texts = cells.slice(1).map((c) => clean(c.textContent));
    const status = (texts.find((t) => /^(public|private)$/i.test(t)) || "").toLowerCase();
    const ageText = texts.find((t) => /days? ago/i.test(t)) || "";
    const ageDays = Number((ageText.match(/([\d,]+)\s+days?/i) || [])[1]?.replace(/,/g, "") || 0);
    const statusIndex = texts.findIndex((t) => /^(public|private)$/i.test(t));
    const owner = statusIndex >= 0 && texts[statusIndex + 1] && !/days? ago/i.test(texts[statusIndex + 1]) ? texts[statusIndex + 1] : "";
    rows.push({
      domain,
      hosts: Number(hostsMatch[1].replace(/,/g, "")),
      status,
      owner,
      ageDays,
      ageText,
      href: link ? new URL(link.getAttribute("href"), REGISTRY).href : "",
    });
  }
  const text = clean(doc.body ? doc.body.textContent : "");
  const total = Number((text.match(/of\s+([\d,]+)\s+total/i) || [])[1]?.replace(/,/g, "") || 0);
  const pages = Number((text.match(/of\s+([\d,]+)\s*\)/i) || text.match(/Page\s*\/?\s*of\s+([\d,]+)/i) || [])[1]?.replace(/,/g, "") || 0);
  let pageTemplate = "";
  for (const a of doc.querySelectorAll("a[href]")) {
    const abs = new URL(a.getAttribute("href"), REGISTRY).href;
    if (!/\/domain\/registry\//i.test(abs)) continue;
    if (/page-\d+\.html/i.test(abs)) {
      pageTemplate = abs.replace(/page-\d+\.html/i, "page-{page}.html");
      break;
    }
    if (/[?&]page=\d+/.test(abs)) {
      pageTemplate = abs.replace(/([?&]page=)\d+/, "$1{page}");
      break;
    }
  }
  return { rows, total, pages, pageTemplate };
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

  async function signedIn() {
    if (!cookies.size()) return false;
    const page = await request(SITE + "/menu/");
    return page.status === 200 && !isLoginPage(page.html) && /logout/i.test(page.html);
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
      throw new FreeDNSError(reason ? reason[1] : "Login failed", result.status);
    }
    return true;
  }

  async function logout() {
    try { await request(SITE + "/logout/"); } catch {}
    cookies.clear();
  }

  async function registryPage(page = 1, template = "") {
    const url = page === 1 ? REGISTRY : (template || REGISTRY + "page-{page}.html").replace("{page}", String(page));
    const result = await request(url);
    if (result.status !== 200) throw new FreeDNSError("Registry page " + page + " returned " + result.status, result.status);
    if (isLoginPage(result.html)) throw new FreeDNSError("Session expired", 401);
    return parseRegistry(result.html);
  }

  return { cookies, request, signedIn, login, logout, registryPage };
}
