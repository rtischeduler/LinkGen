import { pickWisp, provisionalWisp, markWispBad } from "./wisps.mjs";

const DIST = "dist/sandstone.mjs";
const BASES = [
  "https://cdn.jsdelivr.net/gh/lotsacookie/Singuloxy@main/",
  "https://fastly.jsdelivr.net/gh/lotsacookie/Singuloxy@main/",
];
const CHECK_URL = "https://freedns.afraid.org/images/exclaim.gif";
const NET_ERR = /error code (6|7|18|28|35|52|55|56)\b|could not connect|ssl connect|timed out|websocket|wisp|connection/i;

const withTimeout = (p, ms, label) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(label + " timed out")), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

export async function loadSandstone(log = () => {}) {
  try { return await Promise.any(BASES.map((b) => withTimeout(import(b + DIST), 12000, "proxy script"))); }
  catch { log("[proxy] CDN import failed, trying GitHub raw"); }
  const r = await withTimeout(fetch("https://raw.githubusercontent.com/lotsacookie/Singuloxy/main/" + DIST), 12000, "GitHub raw");
  const code = await r.text();
  return import(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
}

export const isNetError = (e) => NET_ERR.test(String((e && e.message) || e));

export async function createProxy({ log = () => {}, say = () => {}, checkUrl = CHECK_URL } = {}) {
  say("Loading proxy…");
  const sandstone = await loadSandstone(log);
  provisionalWisp(sandstone.network);
  for (let i = 0; i < 300 && !sandstone.libcurl.ready; i++) await new Promise((r) => setTimeout(r, 100));
  if (!sandstone.libcurl.ready) throw new Error("libcurl did not load");

  const state = { wisp: "", tried: [] };
  let rotating = null;

  const verify = async () => {
    const t0 = performance.now();
    const r = await withTimeout(sandstone.libcurl.fetch(checkUrl, { method: "GET", redirect: "manual" }), 10000, "proxy check");
    await withTimeout(r.arrayBuffer(), 8000, "proxy check");
    return Math.round(performance.now() - t0);
  };

  const connect = async () => {
    for (let i = 0; i < 6; i++) {
      const wisp = await pickWisp(sandstone.network, say, { exclude: state.tried, budgetMs: 12000 });
      say("Checking proxy…");
      try {
        const ms = await verify();
        state.wisp = String(wisp);
        log("[proxy] wisp", state.wisp, ms + "ms");
        say("Proxy ready");
        return state.wisp;
      } catch (e) {
        log("[proxy] wisp failed check", String(wisp), (e && e.message) || e);
        markWispBad(wisp);
        state.tried.push(String(wisp));
      }
    }
    throw new Error("No working proxy found. Reload to try again.");
  };

  const rotate = () => {
    if (rotating) return rotating;
    rotating = (async () => {
      log("[proxy] switching wisp from", state.wisp);
      if (state.wisp) {
        markWispBad(state.wisp);
        state.tried.push(state.wisp);
      }
      if (state.tried.length > 10) state.tried.splice(0, state.tried.length - 10);
      say("Switching proxy…");
      return connect();
    })().finally(() => { rotating = null; });
    return rotating;
  };

  await connect();

  const send = async (url, init = {}, tries = 4) => {
    let last;
    for (let i = 0; i < tries; i++) {
      if (rotating) {
        try { await rotating; } catch {}
      }
      const used = state.wisp;
      try {
        return await withTimeout(sandstone.libcurl.fetch(url, init), 45000, "Request");
      } catch (e) {
        last = e;
        log("[proxy] request failed", url, (e && e.message) || e);
        if (!isNetError(e)) throw e;
        if (used === state.wisp) {
          try { await rotate(); } catch (re) { last = re; }
        }
      }
    }
    throw last;
  };

  return {
    fetch: send,
    rotate,
    get wisp() { return state.wisp; },
    sandstone,
  };
}
