# LinkGen

Crawler for https://freedns.afraid.org, ported from rtischeduler/DeepAI.

Run the **pull-freedns** workflow from the Actions tab. It crawls from `start_url` (default `https://freedns.afraid.org/`), stays on `freedns.afraid.org` plus any `extra_hosts`, and commits the results to `out_dir` (default `FreeDNS`):

- `files/` — saved text responses (html, js, css, json), by host and path
- `index.tsv` — every URL visited with status, type and where it was found
- `urls.txt` — every URL discovered
- `endpoints.tsv` — API-like path strings found in pages and scripts
