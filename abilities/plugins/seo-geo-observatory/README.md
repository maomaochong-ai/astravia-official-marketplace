# SEO & GEO Observatory

Multi-brand, multi-site SEO & GEO observatory plugin for Astravia Desktop.

## Architecture

- **Domain Model**: `Brand -> Site` hierarchy where `Site` is the first-class operational unit (with optional local codebase `repoBinding`), and `Brand` aggregates shared GEO context (aliases, competitors, prompt clusters, AI visibility probes).
- **Deterministic Layer vs Sampled Layer**:
  - Deterministic `SEO Health` and `GEO Readiness` scores are computed purely from HTTP responses, headers, `robots.txt`, 20 Search/AI crawlers, `sitemap.xml`, HTML structure, JSON-LD, and `llms.txt` v2.1.
  - Non-deterministic GEO visibility probes use Astravia's `ctx.ai.complete` + `ModelPicker`, archive full raw answers, and HTTP-200 verify every cited URL.
- **Host integrations** (adapted to Astravia Plugin API `^2.22.0`)
  - **Background tasks**: scheduling is used when the host exposes `ctx.schedule.register`. Settings in the Background tasks tab are still stored, but on hosts without plugin scheduling (including the local SDK 0.3.x toolchain) the workspace shows an honest notice and runs audit/refresh sweeps manually. Notifications use the local `ctx.ui.notify({ message, variant, durationMs })` contract without system/deep-link handles.
  - **OAuth**: host-managed `ctx.connections` is used when available. When absent, the Connections view reports it as unsupported instead of failing silently; Google Search Console remains usable via service account, OAuth access token, or local `gcloud` ADC.
  - **Projects & folders**: sidebar projects/spaces and directory grants are listed when the host exposes `projects`/`spaces` and fs grants; otherwise the plugin falls back to workspace roots and typed paths.
  - **Abilities catalog**: discoverability search uses `ctx.abilities.list({ query })` when the host exposes it; otherwise it falls back to local entity inspection.
  - **Storage**: `ctx.storage.commit` / `readSnapshot` are used; cross-window `onDidChange` is subscribed only when present.
  - **Network**: uses the local request contract (`url`, `method`, `headers`, `responseType`, `timeoutMs`) with manual byte-cap truncation and redirect tracing; host-level `redirect`/`encoding`/`maxBytes` options are not assumed.
  - **User-installed CLIs**: Lighthouse, `gcloud`, and `curl` are optional tools the user installs manually; the plugin only probes versions and runs them through `ctx.command.run` declared in `plugin.json#commands`. There is no `providers.cli` and nothing is installed automatically — missing tools are reported honestly as not installed with an install-manually hint.

- **Native Platform Adapters** (stored encrypted in `ctx.secrets`):
  - **Google**: Search Console API (host OAuth connection, Service Account RS256 JWT via WebCrypto, OAuth Access Token, or local `gcloud` ADC), URL Inspection API, Sitemaps API, PageSpeed Insights v5, and CrUX API.
  - **Bing & IndexNow**: Bing Webmaster JSON API (`GetQueryStats`, `GetPageStats`, `GetCrawlStats`, `GetUrlInfo`, `GetUrlSubmissionQuota`, `SubmitUrlBatch`) and IndexNow key verification + batch submission.
  - **Baidu**: Normal Push (`data.zz.baidu.com/urls`) via `curl` (`text/plain`) with dynamic `remain` tracking, plus official Search Resource Console & Baidu Index deep links and timestamped snapshot recording.
  - **Cloudflare**: Zone auto-discovery, GraphQL Analytics (`httpRequestsAdaptiveGroups`) real Search & AI crawler radar, and `/ai-audit/robots` managed robots inspection.

## Development

```bash
cd abilities/plugins/seo-geo-observatory
npm install
npm run check
npm test
npm run build
npm run install:astravia
```
