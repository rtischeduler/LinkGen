# LinkGen

FreeDNS (https://freedns.afraid.org) client and crawler, built on the proxy from rtischeduler/DeepAI.

## index.html

- Cache-busting loader: every module in `src/` is fetched with `cache: "no-store"` and a fresh `?v=` stamp, its relative imports are rewritten to blob URLs, then `src/app.mjs` is started. Pushed changes show up on the next reload.
- Proxy: frogiesarcade.win relays first (default `/tvv4up/`, then nyc, sv, stockholm, tokyo, montreal, singapore, telaviv by ping), the old wisp list only as fallback. Each relay is checked against FreeDNS before use, and connect/SSL errors switch relays and retry.
- Sign in (no sign up). "Keep me signed in" stores the login in `localStorage` and signs back in automatically when the FreeDNS session expires.
- Public subdomains only, at least one host in use, cuss words and "drug" filtered out. Least used first by default.
- Pagination loads one FreeDNS registry page only when you open that page (100 domains each). Pages are cached for 6 hours. "Reload page" refetches the current page, "Refresh all" clears the cache.

## Modules

- `src/app.mjs`: page logic.
- `src/proxy.mjs`: Singuloxy loader, frogiesarcade.win relays, fallback, rotation and retry.
- `src/wisps.mjs`, `src/health.mjs`: fallback wisp list and probing, from rtischeduler/DeepAI.
- `src/freedns.mjs`: cookie jar, login, registry page parser.

## Pulling the site

Run the **pull-freedns** workflow from the Actions tab. It crawls from `start_url` (default `https://freedns.afraid.org/`), stays on `freedns.afraid.org` plus any `extra_hosts`, and commits the results to `out_dir` (default `FreeDNS`).
