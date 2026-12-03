import { pickWisp, markWispBad, probeWisp } from "./wisps.mjs";

const DIST = "dist/sandstone.mjs";
const BASES = [
  "https://cdn.jsdelivr.net/gh/lotsacookie/Singuloxy@main/",
  "https://fastly.jsdelivr.net/gh/lotsacookie/Singuloxy@main/",
];
const CHECK_URL = "https://freedns.afraid.org/images/exclaim.gif";
const NET_ERR = /error code (6|7|18|28|35|52|55|56)\b|could not connect|ssl connect|timed out|websocket|wisp|connection/i;

export const RELAY_HOST = "frogiesarcade.win";
export const RELAYS = {
  default: "/tvv4up/",
  nyc: "/c0vsgo/",
  sv: "/0t425w/",
  stockholm: "/9dyy9e/",
  tokyo: "/fjmrut/",
  montreal: "/v1bmez/",
  singapore: "/tt198v/",
  telaviv: "/29pdos/",
};
export const REGION = "default";
export const relayUrl = (region) => `wss://${RELAY_HOST}${RELAYS[region] || RELAYS.default}`;

const withTimeout = (p, ms, label) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(label + " timed out")), ms);
  p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

let sandstoneLoading = null;

// Sandstone starts loading libcurl (wasm) as soon as it is imported, so it must be
// imported exactly once. Racing several CDNs with Promise.any left the losers running:
// a second libcurl loaded and never got set_websocket, hence "libcurl not set".
export function loadSandstone(log = () => {}, importer = (u) => import(u), bases = BASES) {
  if (!sandstoneLoading) {
    sandstoneLoading = (async () => {
      for (const b of bases) {
        try { return await withTimeout(importer(b + DIST), 12000, "proxy script"); }
        catch (e) { log("[proxy] CDN import failed:", b, (e && e.message) || e); }
      }
      log("[proxy] trying GitHub raw");
      const r = await withTimeout(fetch("https://raw.githubusercontent.com/lotsacookie/Singuloxy/main/" + DIST), 12000, "GitHub raw");
      const code = await r.text();
      return importer(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
    })().catch((e) => { sandstoneLoading = null; throw e; });
  }
  return sandstoneLoading;
}

export const isNetError = (e) => NET_ERR.test(String((e && e.message) || e));

export async function createProxy({ log = () => {}, say = () => {}, checkUrl = CHECK_URL, region = REGION } = {}) {
  try { localStorage.removeItem("DA_LAST"); } catch {}
  say("Loading proxy…");
  const sandstone = await loadSandstone(log);
  const network = sandstone.network;
  const use = (url) => {
    network.set_websocket(url);
    try { network.set_wisp_pool([url]); } catch {}
    return url;
  };
  use(relayUrl(region));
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

  const accept = async (url, label) => {
    use(url);
    say(`Checking ${label}…`);
    try {
      const ms = await verify();
      state.wisp = url;
      log("[proxy] using", label, url, ms + "ms");
      say("Proxy ready");
      return true;
    } catch (e) {
      log("[proxy] failed check", label, url, (e && e.message) || e);
      state.tried.push(url);
      return false;
    }
  };

  const relayOrder = async () => {
    const regions = [region, ...Object.keys(RELAYS).filter((r) => r !== region)];
    const urls = regions.map(relayUrl).filter((u, i, a) => a.indexOf(u) === i && !state.tried.includes(u));
    if (!urls.length) return [];
    say(`Testing ${RELAY_HOST} relays…`);
    const pings = await Promise.all(urls.map((u) => probeWisp(u, 3000)));
    const rank = urls.map((u, i) => ({ u, ping: pings[i], i }));
    const alive = rank.filter((x) => x.ping !== null).sort((a, b) => (a.i === 0 ? -1 : b.i === 0 ? 1 : a.ping - b.ping));
    const silent = rank.filter((x) => x.ping === null);
    return [...alive, ...silent].map((x) => x.u);
  };

  const connect = async () => {
    for (const url of await relayOrder()) {
      const name = Object.keys(RELAYS).find((k) => relayUrl(k) === url) || "relay";
      if (await accept(url, `${RELAY_HOST} ${name}`)) return state.wisp;
    }
    log("[proxy]", RELAY_HOST, "relays failed, using fallback wisps");
    for (let i = 0; i < 6; i++) {
      const wisp = String(await pickWisp(network, say, { exclude: state.tried, budgetMs: 12000 }));
      if (await accept(wisp, "fallback wisp")) return state.wisp;
      markWispBad(wisp);
    }
    state.tried = [];
    throw new Error("No working proxy found. Reload to try again.");
  };

  const rotate = () => {
    if (rotating) return rotating;
    rotating = (async () => {
      log("[proxy] switching from", state.wisp);
      if (state.wisp) {
        if (!state.wisp.includes(RELAY_HOST)) markWispBad(state.wisp);
        state.tried.push(state.wisp);
      }
      if (state.tried.length > 16) state.tried.splice(0, state.tried.length - 16);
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
