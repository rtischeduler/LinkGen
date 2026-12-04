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

function handleError(e) {
  console.error(e);
  if (e && (e.status === 401 || e.status === 403)) {
    dns.cookies.clear();
    showLogin(e.status === 403 ? (e.message || "Sign in failed") : "Session expired, sign in again.");
    return;
  }
  say("Error: " + ((e && e.message) || e));
  $("rInfo").textContent = "Could not load the registry. Try Switch proxy, then Random domain again.";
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
  say("Signed in");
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
  say("Signing out…");
  store.del(CRED_KEY);
  store.del("LG_LAST_PAGE");
  await dns.logout();
  clearPages();
  pool = null;
  $("rResult").hidden = true;
  showLogin();
};

$("switchProxy").onclick = async () => {
  if (!proxy) return;
  $("switchProxy").disabled = true;
  try {
    await proxy.rotate();
    say("Proxy switched");
    $("switchProxy").hidden = true;
  } catch (e) { say("Switch failed: " + ((e && e.message) || e)); }
  finally { $("switchProxy").disabled = false; }
};

let pool = null;
let picked = null;
let scanning = null;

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
