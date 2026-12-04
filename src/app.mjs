import { createProxy } from "./proxy.mjs";
import { createFreeDNS, pageStats } from "./freedns.mjs";
import { genSubdomain, pickDomain } from "./random.mjs";

const $ = (id) => document.getElementById(id);
const say = (text) => { $("status").textContent = text; };
const nf = new Intl.NumberFormat();
const TTL = 6 * 3600000;
const META_KEY = "LG_META2";
const CRED_KEY = "LG_CRED";
const PAGE_PREFIX = "LG_Q";

const BLOCK_ANYWHERE = ["fuck", "fuk", "fck", "shit", "bitch", "cunt", "nigger", "nigga", "faggot", "whore", "slut", "pussy", "bastard", "asshole", "dildo", "wanker", "twat", "bollock", "jackass", "dumbass", "badass", "drug"];
const BLOCK_WORDS = ["ass", "arse", "damn", "hell", "dick", "dicks", "cock", "cocks", "cum", "piss", "crap", "tits", "fag", "fags", "prick", "douche", "wank"];

let proxy = null;
let dns = null;
let meta = null;
let current = 1;
let rows = [];
let viewToken = 0;
let relogin = null;

try {
  localStorage.removeItem("LG_REGISTRY");
  localStorage.removeItem("LG_META");
  for (const k of Object.keys(localStorage)) if (/^LG_P\d/.test(k)) localStorage.removeItem(k);
} catch {}

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

function clearPages() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PAGE_PREFIX) || k === META_KEY) localStorage.removeItem(k);
  } catch {}
  meta = null;
}

function readCred() {
  const v = store.get(CRED_KEY);
  if (!v || !v.u || !v.p) return null;
  try { return { u: v.u, p: decodeURIComponent(escape(atob(v.p))) }; } catch { return null; }
}

function saveCred(u, p) {
  store.set(CRED_KEY, { u, p: btoa(unescape(encodeURIComponent(p))) });
}

function allowed(domain) {
  const d = domain.toLowerCase();
  if (BLOCK_ANYWHERE.some((w) => d.includes(w))) return false;
  return !d.split(/[.\-_0-9]+/).some((p) => BLOCK_WORDS.includes(p));
}

async function withAuth(fn) {
  try { return await fn(); }
  catch (e) {
    if (!e || e.status !== 401) throw e;
    const cred = readCred();
    if (!cred) throw e;
    relogin ||= (async () => {
      say("Signing back in…");
      await dns.login(cred.u, cred.p);
    })().finally(() => { relogin = null; });
    await relogin;
    return fn();
  }
}

async function getPage(n) {
  const cached = store.get(PAGE_PREFIX + n);
  if (cached && cached.rows && cached.rows.length && Date.now() - cached.ts < TTL) return cached;
  const res = await withAuth(() => dns.registryPage(n));
  const page = {
    ts: Date.now(),
    pages: res.pages,
    total: res.total,
    stats: pageStats(res.rows),
    maxHosts: pageStats(res.rows).maxHosts,
    rows: res.rows.filter((r) => r.status !== "private").map((r) => ({ domain: r.domain, hosts: r.hosts, status: r.status, owner: r.owner, ageText: r.ageText, href: r.href })),
  };
  store.set(PAGE_PREFIX + n, page);
  return page;
}

async function ensureMeta() {
  if (meta) return meta;
  const cached = store.get(META_KEY);
  if (cached && Date.now() - cached.ts < TTL && cached.start && (cached.start > 1 || cached.pages <= 1)) return (meta = cached);
  say("Loading registry…");
  const first = await getPage(1);
  const pages = first.pages || 1;
  let start = pages;
  const last = pages === 1 ? first : await getPage(pages);
  if (last.maxHosts === 0) {
    let lo = 1;
    let hi = pages;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      say(`Finding least used page (${mid})…`);
      const p = await getPage(mid);
      if (p.maxHosts > 0) lo = mid;
      else hi = mid;
    }
    start = lo;
  }
  meta = { ts: Date.now(), pages, total: first.total, start };
  store.set(META_KEY, meta);
  return meta;
}

const registryFor = (k) => ($("order").value === "least" ? meta.start - k + 1 : k);

function visible() {
  const q = $("search").value.trim().toLowerCase();
  const maxText = $("maxHosts").value.trim();
  const max = maxText === "" ? Infinity : Number(maxText);
  const least = $("order").value === "least";
  return rows
    .filter((r) => r.status !== "private" && r.hosts > 0 && allowed(r.domain) && (!q || r.domain.includes(q)) && (!(max >= 0) || r.hosts <= max))
    .sort((a, b) => (least ? a.hosts - b.hosts : b.hosts - a.hosts) || b.domain.length - a.domain.length || a.domain.localeCompare(b.domain));
}

function renderRows(message = "") {
  const list = message ? [] : visible();
  const body = $("rows");
  body.textContent = "";
  if (!list.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 7;
    td.className = "empty";
    td.textContent = message || "No public subdomains on this page match.";
    tr.append(td);
    body.append(tr);
  }
  const frag = document.createDocumentFragment();
  list.forEach((r, i) => {
    const tr = document.createElement("tr");
    const add = (text, cls = "") => {
      const td = document.createElement("td");
      if (cls) td.className = cls;
      if (text instanceof Node) td.append(text);
      else td.textContent = text;
      tr.append(td);
    };
    add(String(i + 1), "num");
    const a = document.createElement("a");
    a.textContent = r.domain;
    a.href = r.href || "https://freedns.afraid.org/domain/registry/";
    a.target = "_blank";
    a.rel = "noopener";
    add(a, "domain");
    add(String(r.domain.length), "num");
    add(nf.format(r.hosts), "num");
    add(r.owner);
    add(r.ageText.replace(/\s*\(.*\)/, ""));
    const b = document.createElement("button");
    b.className = "copy";
    b.textContent = "Copy";
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(r.domain); b.textContent = "Copied"; } catch { b.textContent = "Failed"; }
      setTimeout(() => { b.textContent = "Copy"; }, 1200);
    };
    add(b);
    frag.append(tr);
  });
  body.append(frag);
  if (meta && !message) {
    $("count").textContent = `${nf.format(list.length)} public subdomains on page ${current} of ${meta.start}`;
    $("loaded").textContent = `Registry page ${registryFor(current)} of ${meta.pages}` + (meta.total ? ` · ${nf.format(meta.total)} domains total` : "");
  }
}

function pageButton(n, label, on = false, disabled = false) {
  const b = document.createElement("button");
  b.textContent = label;
  if (on) b.className = "on";
  b.disabled = disabled;
  b.onclick = () => { scrollTo({ top: 0 }); showPage(n); };
  return b;
}

function renderPager() {
  const pager = $("pager");
  pager.textContent = "";
  if (!meta || meta.start <= 1) return;
  const pages = meta.start;
  const p = current;
  pager.append(pageButton(1, "«", false, p === 1), pageButton(Math.max(1, p - 1), "‹", false, p === 1));
  const shown = [...new Set([1, pages, p - 2, p - 1, p, p + 1, p + 2].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  let prev = 0;
  for (const n of shown) {
    if (n - prev > 1) {
      const s = document.createElement("span");
      s.className = "gap";
      s.textContent = "…";
      pager.append(s);
    }
    pager.append(pageButton(n, String(n), n === p));
    prev = n;
  }
  pager.append(pageButton(Math.min(pages, p + 1), "›", false, p === pages), pageButton(pages, "»", false, p === pages));
  const jump = document.createElement("input");
  jump.type = "search";
  jump.inputMode = "numeric";
  jump.placeholder = "Go to";
  jump.className = "jump";
  jump.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const n = Math.round(Number(jump.value));
    if (n >= 1 && n <= pages) showPage(n);
  };
  pager.append(jump);
}

async function showPage(k) {
  const token = ++viewToken;
  $("bar").style.width = "30%";
  try {
    await ensureMeta();
    if (token !== viewToken) return;
    current = Math.min(Math.max(1, k), meta.start);
    renderPager();
    renderRows("Loading page…");
    say(`Loading page ${current}…`);
    const page = await getPage(registryFor(current));
    if (token !== viewToken) return;
    rows = page.rows;
    const empty = !visible().length;
    const st = page.stats || {};
    renderRows(empty && !$("search").value.trim() ? `Registry page ${registryFor(current)}: ${st.all || 0} domains read, ${st.priv || 0} private, ${st.zero || 0} with 0 hosts in use, ${rows.length} public kept. Nothing usable here; try Most used first or another page.` : "");
    if (empty) console.warn("[linkgen] empty page", registryFor(current), st);
    renderPager();
    $("bar").style.width = "100%";
    say("Signed in");
    store.set("LG_LAST_PAGE", { k: current, order: $("order").value });
  } catch (e) {
    if (token !== viewToken) return;
    $("bar").style.width = "0";
    handleError(e);
  }
}

function handleError(e) {
  console.error(e);
  if (e && (e.status === 401 || e.status === 403)) {
    dns.cookies.clear();
    showLogin(e.status === 403 ? (e.message || "Sign in failed") : "Session expired, sign in again.");
    return;
  }
  say("Error: " + ((e && e.message) || e));
  renderRows("Could not load this page. Try Reload page or Switch proxy.");
  $("switchProxy").hidden = false;
}

function showLogin(message = "") {
  $("app").style.display = "none";
  $("login").hidden = false;
  $("logoutBtn").hidden = true;
  $("loginError").textContent = message;
  $("loginBtn").disabled = !dns;
  const cred = readCred();
  if (cred && !$("user").value) $("user").value = cred.u;
  if (dns) say("Not signed in");
}

function showApp() {
  $("login").hidden = true;
  $("app").style.display = "block";
  $("logoutBtn").hidden = false;
  const last = store.get("LG_LAST_PAGE");
  if (last && last.order) $("order").value = last.order;
  showPage(last && last.k ? last.k : 1);
}

$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!dns) return;
  $("loginBtn").disabled = true;
  $("loginError").textContent = "";
  say("Signing in…");
  const u = $("user").value.trim();
  const p = $("pass").value;
  try {
    await dns.login(u, p);
    if ($("keep").checked) saveCred(u, p);
    else store.del(CRED_KEY);
    $("pass").value = "";
    showApp();
  } catch (err) {
    console.error(err);
    $("loginError").textContent = (err && err.message) || String(err);
    say("Not signed in");
    $("switchProxy").hidden = false;
  } finally {
    $("loginBtn").disabled = false;
  }
});

$("logoutBtn").onclick = async () => {
  viewToken++;
  say("Signing out…");
  store.del(CRED_KEY);
  store.del("LG_LAST_PAGE");
  await dns.logout();
  clearPages();
  pool = null;
  $("rResult").hidden = true;
  rows = [];
  showLogin();
};

$("reload").onclick = () => {
  store.del(PAGE_PREFIX + registryFor(current));
  showPage(current);
};

$("refreshAll").onclick = () => {
  clearPages();
  showPage(1);
};

$("switchProxy").onclick = async () => {
  if (!proxy) return;
  $("switchProxy").disabled = true;
  try {
    await proxy.rotate();
    say("Proxy switched");
    $("switchProxy").hidden = true;
    if ($("app").style.display === "block") showPage(current);
  } catch (e) { say("Switch failed: " + ((e && e.message) || e)); }
  finally { $("switchProxy").disabled = false; }
};

for (const id of ["search", "maxHosts"]) $(id).addEventListener("input", () => renderRows());
$("order").addEventListener("change", () => showPage(1));

let pool = null;
let picked = null;
let scanning = null;

function setTab(name) {
  for (const t of ["Browse", "Random"]) {
    $("tab" + t).hidden = t !== name;
    $("btn" + t).classList.toggle("on", t === name);
  }
}
$("btnBrowse").onclick = () => setTab("Browse");
$("btnRandom").onclick = () => setTab("Random");

const rangeOf = () => {
  const num = (id, d) => { const t = $(id).value.trim(); return t === "" ? d : Math.max(0, Math.floor(Number(t)) || 0); };
  const min = num("rMin", 1);
  const max = num("rMax", Infinity);
  return { min, max: Math.max(min, max) };
};

async function scanAll() {
  if (scanning) return scanning;
  scanning = (async () => {
    await ensureMeta();
    const { min } = rangeOf();
    const last = min <= 0 ? meta.pages : meta.start;
    const all = [];
    let next = 1;
    let done = 0;
    let failed = 0;
    const worker = async () => {
      while (next <= last) {
        const n = next++;
        try { all.push(...(await getPage(n)).rows); } catch (e) { failed++; console.warn("[linkgen] scan page", n, e); }
        $("rBar").style.width = Math.round((++done / last) * 100) + "%";
        $("rInfo").textContent = `Scanning registry… ${done} of ${last} pages`;
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    pool = { ts: Date.now(), rows: all.filter((r) => allowed(r.domain)), failed };
    $("rInfo").textContent = `Scanned ${last} pages: ${nf.format(pool.rows.length)} domains` + (failed ? ` (${failed} pages failed)` : "");
    $("rBar").style.width = "100%";
  })().finally(() => { scanning = null; });
  return scanning;
}

function newName() {
  const style = $("rStyle").value;
  for (let i = 0; i < 20; i++) {
    const sub = genSubdomain(Math.random, style);
    if (allowed(sub)) return sub;
  }
  return genSubdomain(Math.random, "one");
}

function showPicked() {
  const box = $("rResult");
  if (!picked) { box.hidden = true; return; }
  box.hidden = false;
  $("rHost").textContent = `${picked.sub}.${picked.row.domain}`;
  $("rDetail").textContent = `${picked.row.domain}: ${nf.format(picked.row.hosts)} hosts in use` + (picked.row.owner ? ` · owner ${picked.row.owner}` : "") + (picked.row.ageText ? ` · ${picked.row.ageText}` : "");
}

async function pickRandom() {
  $("rPick").disabled = true;
  try {
    if (!pool || Date.now() - pool.ts > TTL) await scanAll();
    const row = pickDomain(pool.rows, rangeOf());
    if (!row) {
      picked = null;
      showPicked();
      $("rInfo").textContent = "No domain has hosts in use in that range. Widen the range.";
      return;
    }
    picked = { row, sub: newName() };
    showPicked();
  } catch (e) {
    handleError(e);
  } finally { $("rPick").disabled = false; }
}

$("rPick").onclick = pickRandom;
$("rAnother").onclick = pickRandom;
$("rScan").onclick = async () => { pool = null; $("rScan").disabled = true; try { await scanAll(); } catch (e) { handleError(e); } finally { $("rScan").disabled = false; } };
$("rName").onclick = () => { if (picked) { picked.sub = newName(); showPicked(); } };
$("rCopy").onclick = async () => {
  if (!picked) return;
  try { await navigator.clipboard.writeText($("rHost").textContent); $("rCopy").textContent = "Copied"; } catch { $("rCopy").textContent = "Failed"; }
  setTimeout(() => { $("rCopy").textContent = "Copy"; }, 1200);
};
$("rOpen").onclick = () => { if (picked) open(picked.row.href || "https://freedns.afraid.org/domain/registry/", "_blank", "noopener"); };

(async () => {
  showLogin();
  say("Loading proxy…");
  try {
    proxy = await createProxy({ say, log: console.log });
    dns = createFreeDNS({ fetch: proxy.fetch, log: console.log });
  } catch (e) {
    say("Proxy failed: " + ((e && e.message) || e));
    return;
  }
  if (dns.cookies.size() || readCred()) showApp();
  else showLogin();
})();
