# LinkGen

FreeDNS (https://freedns.afraid.org) client and crawler, built on the proxy from rtischeduler/DeepAI.

## index.html

- Loads Singuloxy (libcurl + wisp) through `src/proxy.mjs` and picks a working wisp server, same as DeepAI.
- Sign in with a FreeDNS account (login only, no sign up). The login form is read from `zc.php?step=2` and posted through the proxy; session cookies are kept in `localStorage`, so a reload stays signed in.
- Once signed in, every page of the domain registry (`/domain/registry/`) is pulled through the proxy and only **public** domains are listed.
- Default order is longest domain first, then fewest hosts in use, so lengthy and less used domains are at the top. Other orders: least used first, shortest, most used, newest, oldest, A to Z.
- Search, max hosts filter, per-page size and pagination. The full list is cached for 6 hours; "Reload list" pulls it again.
- "Switch proxy" appears if a request fails.

## Modules

- `src/proxy.mjs`, `src/wisps.mjs`, `src/health.mjs`: proxy layer copied from rtischeduler/DeepAI.
- `src/freedns.mjs`: cookie jar, login, session check, registry page parser.

## Pulling the site

Run the **pull-freedns** workflow from the Actions tab. It crawls from `start_url` (default `https://freedns.afraid.org/`), stays on `freedns.afraid.org` plus any `extra_hosts`, and commits the results to `out_dir` (default `FreeDNS`):

- `files/`: saved text responses (html, js, css, json), by host and path
- `index.tsv`: every URL visited with status, type and where it was found
- `urls.txt`: every URL discovered
- `endpoints.tsv`: API-like path strings found in pages and scripts
