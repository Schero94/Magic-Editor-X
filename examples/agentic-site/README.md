# MAW reference front end

A small, framework-independent web server that shows how a public site uses the Magic Agentic Web (MAW 1.0) helpers of `magic-editor-x/agentic`. It is deployment-ready but not deployed anywhere: every article is synthetic, every URL uses `example.test`, and it never calls an external service.

## What it serves

| Route                                           | Answer                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/`                                             | Index of the articles.                                                                                                     |
| `/articles/<slug>`                              | HTML with `rel="canonical"`/`rel="alternate"` links and JSON-LD; Markdown or MAW JSON instead when `Accept` asks for them. |
| `/articles/<slug>.md`                           | Markdown (`text/markdown`).                                                                                                |
| `/articles/<slug>.agent.json`                   | The MAW document (`?mex=agent` / digest key `agentic`).                                                                    |
| `/llms.txt`, `/sitemap.xml`                     | Discovery files built with `buildLlmsTxt` and `buildSitemap`.                                                              |
| `/news-sitemap.xml`                             | 2.29: Google News sitemap (`buildNewsSitemap`) of the articles first published in the last 48 hours.                       |
| `/.well-known/mex-agentic.json`                 | The experimental site manifest (`buildManifest`). Not a registered well-known URI; leave it out if you do not want it.     |
| `/feeds/offers.json`, `/feeds/sponsored.json`   | 2.24: what Strapi's `/api/magic-editor-x/agentic/feeds/offers` and `/feeds/sponsored` return for these fixtures.           |
| `/go/offer/<id>`, `/go/sponsored/<campaignId>`  | 2.24: click routes: count the click through `onEvent`, then redirect (302) to a known offer or active campaign only.       |
| `/search.json?q=&limit=`, `/sections.json`      | 2.28 (with the `webmcp` option): the public search and section list that the WebMCP site tools call.                       |
| `/sections/<id>`                                | 2.28: the articles of a section.                                                                                           |
| `/assets/webmcp.mjs`, `/assets/webmcp-page.mjs` | 2.28: `magic-editor-x/webmcp` and the page script that registers the WebMCP tools.                                         |

Every article answer sends `Vary: Accept` and a `Link` header. The paywalled article (`container-logistics`) is `private, no-cache` and varies by `Authorization` and `Cookie` as well.

## Fixtures

[`fixtures/articles.json`](fixtures/articles.json) holds three synthetic articles:

- `harbour-history`: a free article with a heading, an ordered list, a quote, an image and a toggle (FAQ).
- `harbour-tours`: a comparison table (presentation `comparison`), a chart table (presentation `chart`), a booking button (action `book`) and a download.
- `container-logistics`: a paywalled article. Its body is the teaser Strapi sends to a reader without access, so the demo cannot leak the rest: it is not in the file.
- `harbour-pass` (2.24): a fare calculator button (action `use_tool`), a booking button (`book`), an active sponsored block and one whose campaign has ended (it never renders).

Each article has a `section`; `sections` lists them (2.28).

`offers` holds one offer (`harbour-pass`, the same shape as `paywall.offers`) for the offer feed and the click route.

## Run it

From the repository root:

```bash
npm ci
node --conditions=source examples/agentic-site/server.mjs   # from the sources
# or: npm run build && node examples/agentic-site/server.mjs
```

Then:

```bash
curl -H 'Accept: text/markdown' http://127.0.0.1:4321/articles/harbour-tours
curl -H 'Accept: application/vnd.mex-agentic+json' http://127.0.0.1:4321/articles/harbour-tours
curl -I http://127.0.0.1:4321/articles/container-logistics
```

## WebMCP (2.28)

`server.mjs` passes the source of `magic-editor-x/webmcp` as the `webmcp` option. Every page then loads `/assets/webmcp-page.mjs`, which registers `search-articles` and `list-sections`, and on an article page also `read-article`, `list-links`, `show-link` (and `list-offers` when the document has offers) from the MAW document embedded as `<script type="application/json" id="mex-agentic">`. The results are in `data-webmcp`, `data-webmcp-site` and `data-webmcp-article` on `<html>`. To try it, open the demo in Chrome with `chrome://flags/#enable-webmcp-testing` on, or run `npm run test:webmcp-browser` (headless Chromium). Guide: [WebMCP (in-browser agents)](../../docs/guides/agentic-web.md#webmcp-in-browser-agents).

`PORT` changes the port and `PUBLIC_URL` the origin written into canonical URLs and actions (default `https://www.example.test`). The server listens on `127.0.0.1` only.

## Connect it to Strapi

`site.mjs` simulates Strapi in `digestOf(entry)` with `renderDigest(body, { agentic: ... })`. On a real site:

1. Turn on `agentic.enabled` and set `agentic.publicUrl` in `config/plugins.js` (see [docs/guides/agentic-web.md](../../docs/guides/agentic-web.md)).
2. Replace `digestOf` with a fetch of `GET /api/articles?filters[slug][$eq]=<slug>&mex=digest` using a read-only API token that is **not** in `paywall.apiTokens`, and read `entry.body` (the digest, with the MAW document in `entry.body.agentic`).
3. Render the HTML body with `?mex=html` or `renderHtml(...)` on the raw value.

In production, post click events to `POST /api/magic-editor-x/agentic/events` instead of the in-memory counter in `server.mjs`, and proxy `/.well-known/mex-agentic.json` to `GET /api/magic-editor-x/agentic/manifest` (see [docs/guides/agentic-web.md](../../docs/guides/agentic-web.md#feeds-manifest-and-analytics)).

## Deploy it

It is a plain Node 20+ HTTP server with no dependencies besides `magic-editor-x`. Run it behind your TLS proxy or port `site.mjs`'s `handle` into a Next.js, Nuxt or edge route. Nothing is deployed by this repository.

## Tests

`tests/agentic-site.test.mjs` runs the same handler (`npm test`): content negotiation, headers, discovery files, the paywalled article and schema validation of every MAW document.
