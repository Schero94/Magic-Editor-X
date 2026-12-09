# Magic Agentic Web (MAW 1.0): make content understandable, presentable and actionable for AI agents

**Write once. Render anywhere. No integration required.**

Magic Editor X can describe every field as a **Magic Agentic Web (MAW) 1.0** document: one provider-independent, semantic representation of the content after access control, with prices, offers, actions, sponsorship disclosures and a text fallback for every part.

Read this first:

- **MAW is experimental.** It is a Magic Editor X specification, not an adopted internet standard. No AI provider (OpenAI, Anthropic, Google, DeepSeek, Perplexity or others) is known to read MAW today. AI providers alone decide what they retrieve, how they rank it, whether they render anything and which policies apply.
- **Your public HTML stays the source of truth.** Assistants that browse the web read ordinary pages. Every fact that matters (text, images, prices, availability, paywall notices, action links, sponsorship labels) must be visible in the server-rendered HTML. MAW, Markdown, plain text and JSON-LD are additional copies of the same facts, never different or hidden ones.
- **Nothing is required from the end user or from you towards AI providers.** No MCP server, browser extension, plugin or registration. Optional provider integrations can come later; the core works through the open web.

## How agents find your content

Magic Editor X does not index or crawl anything. There is no Magic Editor X search index, vector database or registry, and no AI provider is notified when you publish. The only notification it can send is [IndexNow](#indexnow-optional) (2.25, off by default), which tells participating search engines that a page changed. Agents find your content the same way people do, through the open web:

1. **Search finds the page.** Web-enabled assistants (ChatGPT search, Claude web search, Perplexity, Gemini and others) look up a search index, run by a search engine or by the provider's own crawler, and get your page's URL back. Whether and how quickly that happens depends on ordinary search engine indexing: the page must be public, linked, allowed in `robots.txt` and listed in your sitemap. No crawler, no search result, no agent visit.
2. **The agent reads the page it found.** This is where Magic Editor X helps: server-rendered HTML with the full facts, Schema.org JSON-LD, the paywall teaser and its offer, and, on request, Markdown, plain text or the MAW document of the same content (`Accept` negotiation, `Link` headers, `rel="alternate"` links).
3. **Optional site-wide hints.** `sitemap.xml` helps search engines index pages sooner. `llms.txt` is read by some tools and ignored by others. `/.well-known/mex-agentic.json` and the feeds are an experimental Magic Editor X convention that no assistant is known to look for.

4. **In the reader's browser (optional, 2.28).** An agent built into the browser, such as Chrome's or ChatGPT Desktop's, works in the tab the reader already has open. With [WebMCP](#webmcp-in-browser-agents) the page offers it a few tools (read the article, list offers and links, search the site) instead of making it scrape the page.

In short: search engines decide whether an agent finds a page; Magic Editor X decides how well the agent understands it once it is there. To check step 1, search for the page in a normal search engine and look at its crawl reports (for example Google Search Console or Bing Webmaster Tools). Setup for steps 2 and 3: [Discovery on your public site](#discovery-on-your-public-site).

### Checklist

None of these steps makes an assistant cite you; together they remove the usual reasons it cannot. Real assistants have not been tested against this setup yet (see [Provider compatibility](#provider-compatibility)).

1. **Public, server-rendered HTML.** `curl -s https://www.example.com/articles/my-post | grep 'A sentence from the article'` must find the text without JavaScript. A page that renders its content only in the browser is empty for most crawlers.
2. **`robots.txt` lets search agents in.** `buildRobotsTxt({ search: 'allow', training: 'disallow' })` keeps AI search and user-requested fetches allowed and opts out of training crawlers; see [robots.txt](#robotstxt-search-agents-and-training-crawlers).
3. **A sitemap with `lastmod`.** `buildSitemap(entries.map((e) => ({ url, lastModified: e.updatedAt })))`, listed in `robots.txt` (`sitemaps` option) and submitted in Google Search Console and Bing Webmaster Tools. A news site adds a [Google News sitemap](#google-news-sitemap) of the last 48 hours (2.29).
4. **IndexNow, if you want it.** `agentic.indexNow` notifies Bing, Yandex and the other IndexNow engines on publish, for content types the Public role can read; Google is not among them. See [IndexNow](#indexnow-optional).
5. **One canonical URL.** `alternateLinks({ canonicalUrl })` on the page; `api.noindex: true` when your Content API is reachable from the internet, so the API copy is not indexed instead of the page. See [API representations](#api-representations-noindex-and-the-canonical-page).
6. **Article JSON-LD with headline, image, author and dates.** `jsonLdScript(digest.agentic.structuredData)`: the server fills `headline`, `datePublished`, `dateModified` and the publisher from the entry ([Read it](#read-it)); add authors and the lead image with the identity input, `renderAgentic(value, { document: { authors: [{ name, url }], image: [url16x9, url4x3, url1x1] } })`, or in your own JSON-LD. See [Structured data](#structured-data) for what Google recommends.
7. **Heading anchors.** `?mex=html&mexHeadingIds=true`, so an assistant can link a section (`/articles/my-post#mex-h-<blockId>`); see [Section links](#section-links-heading-anchors).
8. **Measure.** Turn on `agentic.analytics` and count crawler page views from your front end with `reportCrawlerVisit` ([Counting crawler visits](#counting-crawler-visits-on-a-server-rendered-site)). Counts are indicative: a `User-Agent` can be faked.

## Priorities

| Priority | Layer                     | Where                                     | What Magic Editor X gives you                                 |
| -------- | ------------------------- | ----------------------------------------- | ------------------------------------------------------------- |
| 1        | Public semantic HTML      | your page                                 | `?mex=html`, `renderHtml`, React and Vue components           |
| 2        | Standard structured data  | `<script type="application/ld+json">`     | `structuredData` of the digest and of MAW, `jsonLdScript`     |
| 3        | Human-readable Markdown   | `.md` URL or `Accept: text/markdown`      | `?mex=markdown`, `digest.markdown`, `negotiateRepresentation` |
| 4        | Plain text                | any text consumer                         | `?mex=text`, `fallback.text`, the `text` of every block       |
| 5        | Experimental agentic JSON | `?format=agent` URL, `Accept` negotiation | `?mex=agent`, `renderAgentic`, `buildManifest`                |
| 6        | In-browser agent tools    | the reader's open page (WebMCP draft)     | `magic-editor-x/webmcp`, React/Vue `webmcp` prop (2.28)       |
| 7        | Provider integrations     | later, optional                           | not part of 1.0                                               |

## Turn it on

```js
// config/plugins.js
module.exports = ({ env }) => ({
  'magic-editor-x': {
    config: {
      links: { urlPattern: '/{locale}/articles/{slug}' },
      agentic: {
        enabled: true,
        publicUrl: env('PUBLIC_SITE_URL'), // https://www.example.com
        publisher: { name: 'Example Publishing', url: 'https://www.example.com' },
        schemaType: 'NewsArticle',
        // Optional: only these hosts may appear in action links (checkout, booking, downloads).
        actionHosts: ['www.example.com', 'buy.stripe.com'],
      },
    },
  },
});
```

| Key                          | Default                 | Meaning                                                                                                                                                      |
| ---------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `agentic.enabled`            | `false`                 | `?mex=agent`, the digest's `agentic` key and GraphQL `<field>Agent`. Off: every response is byte-identical to earlier versions.                              |
| `agentic.publicUrl`          | `''`                    | Public site URL. Canonical URLs (from `links.urlPattern`, else `paywall.continueUrl`) and site-relative links become absolute; without it they are left out. |
| `agentic.allowHttpLocalhost` | `false`                 | Allow `http://localhost`, `127.0.0.1` and `[::1]` (development only). Everything else must be `https:`.                                                      |
| `agentic.actionHosts`        | `[]`                    | Host allowlist for action links (`example.com`, `*.example.com`). Empty: any https host. The public site's own host is always allowed.                       |
| `agentic.publisher`          | `{ name: '', url: '' }` | Publisher in MAW and in the article's structured data.                                                                                                       |
| `agentic.schemaType`         | `'Article'`             | schema.org type of the article node: `Article`, `NewsArticle`, `BlogPosting`, `WebPage`, `TechArticle`, `Report`.                                            |

Per field (Content-Type Builder option): `agentic: 'off'` leaves a field out (`?mex=agent` answers `null` for it); `agenticActions: false` keeps all action links out of that field's MAW output (their text stays).

In the Content-Type Builder (2.27) both are checkboxes in Advanced settings > **Agent output**: "Include this field in the output for AI agents" and "Offer links as actions" (both on unless turned off). To check the result before publishing, open More tools > **Agent preview** in the field: it shows HTML, Markdown, text and the MAW JSON of the current content as an anonymous reader without access gets them (links to other entries are not resolved there).

## Read it

```http
GET /api/articles?filters[slug][$eq]=harbour-history&mex=agent
Authorization: Bearer <read-only API token>
```

- REST: `?mex=agent` replaces each Magic Editor X value with its MAW document (`null` for empty values and fields that opted out). `?mex=digest` gets the same document as `agentic`. While `agentic.enabled` is off, `?mex=agent` is an invalid value (400), as before.
- GraphQL: `<field>Agent: JSON` (only while enabled, and only when no attribute has that name).
- In code: `renderAgentic(value, options)` from `magic-editor-x/render` or `magic-editor-x/agentic`; `renderDigest(value, { agentic: true })` adds the key.

The server fills the document identity from the entry it holds: `id` (documentId), `locale`, `canonicalUrl` (`links.urlPattern`, else `paywall.continueUrl`, + `agentic.publicUrl`), `title` (the first plain `title`, `name`, `label` or `headline` attribute), `description` (`description`, `summary`, `excerpt` or `teaser`), `datePublished` (`firstPublishedAt` or `publishedAt`), `dateModified` (`updatedAt`) and the publisher. Only `string` and `text` attributes are read; a Magic Editor X field is never used as a title or description.

## The document

Synthetic example (shortened):

```json
{
  "schemaVersion": "1.0",
  "type": "document",
  "spec": {
    "name": "Magic Agentic Web",
    "url": "https://schero94.github.io/Magic-Editor-X/maw/1.0/",
    "status": "experimental"
  },
  "id": "k9d2w4xq8m1n0p3r5t7v9b1c",
  "canonicalUrl": "https://www.example.com/en/articles/harbour-history",
  "contentType": "article",
  "locale": "en",
  "title": "Why the harbour moved",
  "publisher": { "name": "Example Publishing", "url": "https://www.example.com" },
  "authors": [],
  "datePublished": "2026-11-02T09:00:00.000Z",
  "dateModified": "2026-11-20T15:30:00.000Z",
  "access": { "status": "open", "isAccessibleForFree": true },
  "presentation": { "preferred": "article", "alternatives": ["text"] },
  "blocks": [
    {
      "id": "h1",
      "type": "heading",
      "level": 2,
      "anchor": "mex-h-h1",
      "presentation": { "preferred": "heading", "alternatives": ["text"] },
      "text": "Three sites"
    },
    {
      "id": "tb",
      "type": "table",
      "header": ["Site", "Depth", "Cost"],
      "rows": [["North bay", "9 m", "EUR 4.2 million"]],
      "presentation": { "preferred": "comparison", "alternatives": ["table", "text"] },
      "text": "Site | Depth | Cost\nNorth bay | 9 m | EUR 4.2 million"
    }
  ],
  "outline": [{ "level": 2, "text": "Three sites", "anchor": "mex-h-h1" }],
  "links": [],
  "media": [],
  "offers": [],
  "actions": [],
  "sponsorships": [],
  "structuredData": [
    { "@context": "https://schema.org", "@type": "NewsArticle", "headline": "Why the harbour moved" }
  ],
  "fallback": { "text": "Three sites\n\n…", "markdown": "## Three sites\n\n…" },
  "stats": { "blocks": 2, "words": 412, "readingMinutes": 2, "approxTokens": 690 }
}
```

| Key                         | Meaning                                                                                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `schemaVersion`, `spec`     | Always `"1.0"` and the specification's name, URL and status (`experimental`).                                                                                                                                                                          |
| `type`                      | `document`, or `premiumContent` when the value has a paywall (locked or unlocked).                                                                                                                                                                     |
| identity                    | `id`, `canonicalUrl`, `contentType`, `locale`, `title`, `description`, `publisher`, `authors`, `datePublished`, `dateModified` (`null` when unknown).                                                                                                  |
| `access`                    | `status`: `open` (no paywall), `locked` (the caller got the teaser), `unlocked` (the caller may read everything); `isAccessibleForFree`; `type` when locked (`payment_required`, `subscription_required`, `registration_required`, `access_required`). |
| `preview`                   | Locked only: the preview's text, blocks and words.                                                                                                                                                                                                     |
| `presentation`              | Hint for the whole document: `article`, or `premium_content_card` when locked.                                                                                                                                                                         |
| `blocks`                    | Semantic blocks (see "Block mapping"), at most 1000; more sets `truncated: true` (the full text is still in `fallback.markdown`).                                                                                                                      |
| `outline`, `links`, `media` | As in the digest; only absolute URLs that pass the URL rules.                                                                                                                                                                                          |
| `offers`, `actions`         | Offers and the actions a reader can take. Every action is `GET`, `requiresUserInteraction: true`, and has a real, configured URL.                                                                                                                      |
| `sponsorships`              | One entry per active sponsored block with the advertiser and the disclosure (2.23, [sponsored-content.md](sponsored-content.md)). A sponsored link is never the primary action (`fallback.actionUrl`).                                                 |
| `structuredData`            | Complete schema.org nodes that describe only visible content (the article node only when the title is known).                                                                                                                                          |
| `fallback`                  | `markdown` and `text` (the same strings as `?mex=markdown` and `?mex=text`), plus `actionLabel`/`actionUrl` of the primary action.                                                                                                                     |

JSON Schema (2020-12): `magic-editor-x/schema/maw` (`schema/maw-1.0.schema.json`), TypeScript types: `magic-editor-x/agentic` (`types/agentic.d.ts`). `validateAgentic(document)` checks a document, manifest or feed against the schema.

## Block mapping

Every built-in block has a mapping (`shared/agentic/mapping.mjs`); every semantic block has `id`, `type`, `presentation` and `text`.

| Block                                                                              | MAW `type`         | Data                                                                                                                                          | Preferred presentation (editor can choose)                   | Text fallback              |
| ---------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------- |
| Heading                                                                            | `heading`          | `level`, `anchor`                                                                                                                             | `heading`                                                    | heading text               |
| Paragraph                                                                          | `paragraph`        |                                                                                                                                               | `text`                                                       | text (links: `links`)      |
| List, checklist                                                                    | `list`             | `style`, `items` (`text`, `checked`, nested `items`)                                                                                          | `list` (`timeline`, `comparison`)                            | `- item` / `1. item` lines |
| Quote                                                                              | `quote`            | `attribution`                                                                                                                                 | `quote`                                                      | `"text" (attribution)`     |
| Code                                                                               | `code`             | `language`, `code` (20,000 characters)                                                                                                        | `code`                                                       | the code                   |
| Table                                                                              | `table`            | `caption`, `header`, `rows`, `headerColumn`                                                                                                   | `table` (`comparison`, `chart`, `pricing_table`, `timeline`) | `a \| b` rows              |
| Image, simple image                                                                | `image`            | `url`, `alt` or `decorative`, `caption`, size                                                                                                 | `media`                                                      | caption or alt             |
| Gallery                                                                            | `gallery`          | `images`, `caption`                                                                                                                           | `gallery` (`card`)                                           | captions                   |
| Video, audio                                                                       | `video`, `audio`   | `url`, `title`, `caption`, `poster`                                                                                                           | `media`                                                      | `title: url`               |
| Embed                                                                              | `embed`            | `service`, `url`, `caption`                                                                                                                   | `media`                                                      | `caption: url`             |
| Link preview                                                                       | `link`             | `url`, `title`, `description`, `siteName`                                                                                                     | `card` (`action_link`)                                       | title, description, URL    |
| Attachment                                                                         | `download`         | `url`, `name`, `format`, `size`, `actions` (`download`)                                                                                       | `action_link` (`card`)                                       | `name: url`                |
| Button                                                                             | `action`           | `label`, `actions` (type from the editor, default `learn_more`)                                                                               | `action_link` (`card`)                                       | `label: url`               |
| Toggle with a question                                                             | `faq`              | `question`, `answer`                                                                                                                          | `faq`                                                        | question and answer        |
| Other toggle                                                                       | `details`          | `title`                                                                                                                                       | `text`                                                       | title and content          |
| Warning, alert                                                                     | `note`             | `tone`, `title`                                                                                                                               | `note`                                                       | `title: message`           |
| Math                                                                               | `math`             | `tex`                                                                                                                                         | `math`                                                       | TeX source                 |
| Personality                                                                        | `person`           | `name`, `description`, `url`, `image`                                                                                                         | `card` (`text`)                                              | name, description, URL     |
| Sponsored content (2.23)                                                           | `sponsoredContent` | `sponsorship` (`paid`, `advertiser`, `disclosure`, ...), `headline`, `url`, `offer`, `topics`, `actions` (`visit_website`, `sponsored: true`) | `sponsored_card` (`card`)                                    | disclosure line first      |
| Columns                                                                            | `group`            |                                                                                                                                               | `text`                                                       | columns in reading order   |
| Custom blocks                                                                      | `custom`           | `blockType` (+ fields of a registered mapping)                                                                                                | `text`                                                       | the block's text output    |
| Raw HTML, table of contents, delimiter, synced reference, component, paywall break | left out           |                                                                                                                                               |                                                              |                            |

Booking, calculators and other tools are buttons with an action type (`book`, `use_tool`, `contact`, `buy`, ...): an assistant gets a described link, never executable code. Charts and comparisons are tables with the presentation `chart` or `comparison`, so their data stays readable as a table and as text.

Editors set the hint in the block menu (2.27, while `agentic.enabled` is on): **Show to AI agents as** on tables (table, comparison, chart, pricing table, timeline), lists and checklists (list, timeline, comparison), galleries (gallery, card), link previews (card, link), attachments (link, card), personalities (card, text) and buttons (link, card); buttons also get **Action for AI agents** (`learn_more`, `visit_website`, `buy`, `book`, `download`, `contact`, ...). The first value is the default and stores nothing (`tunes.agenticTune`).

**Presentation values are descriptive hints.** They never instruct an assistant, never force a recommendation and never try to change ranking. The receiving system decides; unknown or unsupported values degrade to the text form.

### Custom blocks

```js
import { registerAgenticMapping } from 'magic-editor-x/agentic';

registerAgenticMapping('recipe', (block) => ({
  title: block.data.name,
  text: `${block.data.name}: ${block.data.servings} servings`,
}));
```

The result is checked: `text` is required, only `title`, `description`, `url`, `name`, `caption` and scalar values are kept, and `url` must pass the URL rules. Register the mapping in the server code that renders (for `?mex=agent`: `src/index.js` `register()` of your Strapi app) and in front ends that call `renderAgentic` themselves.

## Discovery on your public site

Strapi is your API, not your public site. The helpers below run in your front end. They use only plain strings and the standard Fetch API, so they fit Next.js, Nuxt, Astro, edge functions and any Node server. They never fetch, redirect or change `robots.txt`.

| Helper                                                     | Purpose                                                                                                                                                    |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `negotiateRepresentation(accept)`                          | `html`, `markdown` or `agent` from the `Accept` header (q weights; wildcards only ever select HTML).                                                       |
| `alternateLinks({ canonicalUrl, markdownUrl, agentUrl })`  | `<link rel="canonical">`/`rel="alternate"` elements and the equivalent HTTP `Link` header (RFC 8288).                                                      |
| `jsonLdScript(nodes)`, `serializeJsonLd`                   | A JSON-LD script element with `<`, `>`, `&`, U+2028 and U+2029 escaped.                                                                                    |
| `buildLlmsTxt({ title, summary, sections })`               | An [llms.txt](https://llmstxt.org/) index with escaped Markdown and checked URLs.                                                                          |
| `buildSitemap(entries)`                                    | A sitemap with `hreflang` alternates.                                                                                                                      |
| `buildNewsSitemap(entries, { publication })`               | 2.29: a [Google News sitemap](#google-news-sitemap) of the articles first published in the last 48 hours, at most 1,000 per sitemap.                       |
| `agenticHeaders({ representation, gated })`                | `Content-Type`, `Vary` (`Accept`; plus `Authorization, Cookie` when gated), `Cache-Control` (`private, no-cache` when gated) and `X-Content-Type-Options`. |
| `buildManifest({ site, ... })`                             | The experimental site manifest for `/.well-known/mex-agentic.json` (see below).                                                                            |
| `buildRobotsTxt({ search, training, disallow, sitemaps })` | 2.25: a `robots.txt` that separates AI search agents from AI training crawlers (see [robots.txt](#robotstxt-search-agents-and-training-crawlers)).         |
| `reportCrawlerVisit({ userAgent, strapiUrl, token })`      | 2.25: counts a page view by a known crawler in Strapi's analytics (see [Counting crawler visits](#counting-crawler-visits-on-a-server-rendered-site)).     |

### Framework-independent server

```js
import http from 'node:http';
import {
  negotiateRepresentation,
  agenticHeaders,
  alternateLinks,
  jsonLdScript,
} from 'magic-editor-x/agentic';

const STRAPI = process.env.STRAPI_URL;
const TOKEN = process.env.STRAPI_READ_TOKEN; // read-only token, not in paywall.apiTokens

/** Loads one article with the digest (and its MAW document) of its body. */
async function load(slug) {
  const params = new URLSearchParams({ 'filters[slug][$eq]': slug, mex: 'digest' });
  const response = await fetch(`${STRAPI}/api/articles?${params}`, {
    headers: { authorization: `Bearer ${TOKEN}` },
  });
  return response.ok ? ((await response.json()).data[0] ?? null) : null;
}

http
  .createServer(async (req, res) => {
    const match = /^\/articles\/([a-z0-9-]{1,100})(\.md|\.agent\.json)?$/.exec(
      new URL(req.url, 'http://x').pathname
    );
    if (!match) return res.writeHead(404).end();
    const entry = await load(match[1]);
    if (!entry) return res.writeHead(404).end();
    const digest = entry.body;
    const doc = digest.agentic;
    const gated = doc.access.status !== 'open';
    const wanted =
      match[2] === '.md' ? 'markdown' : match[2] ? 'agent' : negotiateRepresentation(req.headers.accept);
    const page = `/articles/${match[1]}`;
    const links = alternateLinks({
      canonicalUrl: page,
      markdownUrl: `${page}.md`,
      agentUrl: `${page}.agent.json`,
    });
    const headers = agenticHeaders({
      representation: wanted,
      gated,
      approxTokens: digest.stats.approxTokens,
      link: links.header,
    });
    if (wanted === 'markdown') return res.writeHead(200, headers).end(digest.markdown);
    if (wanted === 'agent') return res.writeHead(200, headers).end(JSON.stringify(doc));
    // renderHtml(...) or ?mex=html for the body; the head gets the links and JSON-LD.
    res
      .writeHead(200, headers)
      .end(`<!doctype html><html><head>${links.html}${jsonLdScript(doc.structuredData)}</head>...`);
  })
  .listen(3000, '127.0.0.1');
```

A complete, tested version with fixtures (free and paywalled articles, a comparison, a chart table, a booking link) is in [`examples/agentic-site`](../../examples/agentic-site/README.md).

### Next.js (App Router)

Next.js documents content negotiation through a rewrite on the `Accept` header to a route handler. The page and the route handler share one loader:

```js
// next.config.js
module.exports = {
  async rewrites() {
    return [
      {
        source: '/articles/:slug',
        destination: '/agent/md/:slug',
        has: [{ type: 'header', key: 'accept', value: '(.*)text/markdown(.*)' }],
      },
      {
        source: '/articles/:slug',
        destination: '/agent/json/:slug',
        has: [{ type: 'header', key: 'accept', value: '(.*)application/vnd\\.mex-agentic\\+json(.*)' }],
      },
    ];
  },
};
```

```js
// app/agent/[format]/[slug]/route.js
import { agenticHeaders } from 'magic-editor-x/agentic';
import { loadArticle } from '@/lib/strapi'; // fetch with ?mex=digest as above, cache: 'no-store' for gated pages

export async function GET(_request, { params }) {
  const { format, slug } = await params;
  const entry = await loadArticle(slug);
  if (!entry) return new Response('Not found\n', { status: 404 });
  const digest = entry.body;
  const gated = digest.agentic.access.status !== 'open';
  const representation = format === 'md' ? 'markdown' : 'agent';
  const body = representation === 'markdown' ? digest.markdown : JSON.stringify(digest.agentic);
  return new Response(body, {
    headers: agenticHeaders({ representation, gated, approxTokens: digest.stats.approxTokens }),
  });
}
```

In the page (`app/articles/[slug]/page.jsx`), render the HTML on the server and add the links and JSON-LD from `alternateLinks(...).links` and `jsonLdScript(entry.body.agentic.structuredData)`. Send `Vary: Accept` on the HTML response too (for example from `next.config.js` `headers()`), so caches keep the representations apart.

### Nuxt (Nitro server routes)

```js
// server/routes/articles/[slug].agent.json.get.js
import { agenticHeaders } from 'magic-editor-x/agentic';

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug');
  const { strapiUrl, strapiPublicToken } = useRuntimeConfig(event);
  const { data } = await $fetch(`${strapiUrl}/api/articles`, {
    query: { 'filters[slug][$eq]': slug, mex: 'agent' },
    headers: { authorization: `Bearer ${strapiPublicToken}` },
  });
  const doc = data[0]?.body;
  if (!doc) throw createError({ statusCode: 404 });
  setResponseHeaders(event, agenticHeaders({ representation: 'agent', gated: doc.access.status !== 'open' }));
  return doc;
});
```

In pages, add `useHead({ link: alternateLinks(...).links, script: [{ type: 'application/ld+json', innerHTML: serializeJsonLd(doc.structuredData) }] })`.

### llms.txt, sitemap, manifest

```js
import { buildLlmsTxt, buildSitemap, buildManifest } from 'magic-editor-x/agentic';

const llms = buildLlmsTxt({
  title: 'Example Publishing',
  summary: 'Reports about European harbours.',
  baseUrl: 'https://www.example.com',
  sections: [
    {
      title: 'Articles',
      links: entries.map((e) => ({ title: e.title, url: `/articles/${e.slug}.md`, description: e.summary })),
    },
  ],
});
const sitemap = buildSitemap(
  entries.map((e) => ({ url: `/articles/${e.slug}`, lastModified: e.updatedAt })),
  { baseUrl: 'https://www.example.com' }
);
const manifest = buildManifest({
  site: { url: 'https://www.example.com', name: 'Example Publishing' },
  publisher: { name: 'Example Publishing' },
  markdown: '{path}.md',
  agent: '{path}.agent.json',
  llmsTxt: '/llms.txt',
  sitemap: '/sitemap.xml',
});
```

`/.well-known/mex-agentic.json` is an **experimental Magic Editor X convention**, not a registered well-known URI. Assistants are not known to look for it, and the same is true for custom `rel="alternate"` JSON links; `llms.txt` and Markdown alternates are followed by some tools and ignored by others. Use them as cheap additions, never instead of good HTML.

### Google News sitemap

2.29: `buildNewsSitemap` writes a [news sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap) the way Google describes it (page last updated 2025-12-10, checked 2026-12-09). Use it next to your normal sitemap, not instead of it.

```js
import { buildNewsSitemap, newsSitemapPageCount } from 'magic-editor-x/agentic';

// articles: GET /api/articles?filters[publishedAt][$gte]=<two days ago>&sort=publishedAt:desc (per locale)
const entries = articles.map((a) => ({
  url: `/${a.locale}/articles/${a.slug}`,
  title: a.title, // as on the page: no author, publication name or date
  datePublished: a.firstPublishedAt || a.publishedAt, // first publication, not the time of the sitemap
  language: a.locale, // optional; default publication.language
}));
const options = {
  publication: { name: 'The Example Times', language: 'en' }, // the name as on news.google.com
  baseUrl: 'https://www.example.com',
};
const xml = buildNewsSitemap(entries, options); // /news-sitemap.xml
const pages = newsSitemapPageCount(entries, options); // > 1 only above 1,000 articles in 48 hours
```

| Google's rule                                                                                                                       | What `buildNewsSitemap` does                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Only articles created in the last two days; remove older URLs (an empty sitemap is fine).                                           | Lists articles whose `datePublished` is at most 48 hours before `now` (default the current time; up to ten minutes ahead counts, for clock skew). Older and scheduled articles are left out; the sitemap may be empty. |
| One `news:news` per `url`, at most 1,000 per sitemap; split larger sitemaps.                                                        | One entry per URL (the newest wins), newest first, 1,000 per page: `page: 2`, `3`, ... and `newsSitemapPageCount`. List every page in `robots.txt` (`buildRobotsTxt({ sitemaps })`) or Search Console.                 |
| Required: `news:publication` with `news:name` (exactly as on news.google.com, without anything in parentheses) and `news:language`. | `publication.name` is required (a `TypeError` otherwise) and written without parenthesised parts.                                                                                                                      |
| `news:language`: ISO 639 (two or three letters); `zh-cn` and `zh-tw` for Chinese.                                                   | Takes ISO 639 codes and locales (`de-DE` gives `de`); `zh-Hans`, `zh-CN`, `zh-SG` give `zh-cn`, `zh-Hant`, `zh-TW`, `zh-HK`, `zh-MO` give `zh-tw`; a bare `zh` and unknown values skip the article.                    |
| `news:publication_date`: W3C format, a date or a date and time with a time zone; the original first publication.                    | Accepts exactly those forms (and `Date` objects); a time without a time zone or an impossible date skips the article. Pass `firstPublishedAt` where you have it.                                                       |
| `news:title`: the title as on the site, without author, publication or date.                                                        | Plain text, spaces collapsed, at most 300 characters; nothing is added to it.                                                                                                                                          |
| General sitemap rules: UTF-8, absolute URLs, entity-escaped values.                                                                 | UTF-8 declaration, URLs checked by the [URL rules](#security) (absolute `https`, relative ones with `baseUrl`), all values XML-escaped, characters XML does not allow removed.                                         |

In Strapi 5 `publishedAt` is the time of the latest publish, so an old article published again would count as new. `firstPublishedAt` keeps the first one; it exists only with Strapi's experimental flag (`config/features.js`: `future: { experimental_firstPublishedAt: true }`, checked in Strapi 5.64.0), and the server's identity already prefers it.

Update the same file as you publish (Google: do not create a new sitemap for each update) and submit it once in Search Console. Neither the sitemap nor Article markup is required or sufficient for Google News features (Google: "there's no markup requirement to be eligible for Google News features like Top stories"); they help Google find the articles and understand them.

### Section links (heading anchors)

2.25: `?mex=html&mexHeadingIds=true` (GraphQL: `bodyRendered(format: HTML, headingIds: true)`; in code: `renderHtml(value, { headingIds: true })`) gives every heading `id="mex-h-<blockId>"`, the anchor the table of contents block and the digest outline (`outline[].anchor`) use. The id is the block id, so it stays the same when the heading text changes, the block moves or the page is translated, and an assistant can link a section (`/articles/my-post#mex-h-h1`). Without the parameter nothing changes: ids are written only when the value has a table of contents. `mexHeadingIds=false` turns them off also then; other formats ignore the parameter; any other value answers 400.

### API representations: noindex and the canonical page

Your site's page is the page that should be found, linked and cited; `?mex=html` and the other Content API outputs are copies of its content for your front end. When your Content API is reachable from the internet, a search engine that finds such a URL may index it next to (or instead of) your page.

- 2.25: `api.noindex: true` adds `X-Robots-Tag: noindex` to every successful `?mex=` response (html, markdown, text, json, blocks, digest, agent). The stored JSON without `?mex` and every error response stay as they were. It is **off by default**, so existing responses do not change; turn it on for a public Content API.
- Do not block `/api/` in `robots.txt` for this: a crawler that may not fetch a URL never sees its `X-Robots-Tag`, and Google documents that such a URL "can still appear in search results" ([Block Search indexing with noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing), checked 2026-12-09).
- On the page, name the canonical URL with `alternateLinks({ canonicalUrl, markdownUrl, agentUrl })`: the `<link rel="canonical">` element and the `Link` header. Send the same `Link` header (`alternateLinks(...).header`) from your own Markdown and MAW URLs, so they point back at the page.

### robots.txt: search agents and training crawlers

`robots.txt`, your CDN and your firewall decide which crawlers may fetch what. Magic Editor X never changes them, and robots.txt is a request that crawlers follow voluntarily, not access control. Never grant content or access because of a `User-Agent` string: it is trivial to fake.

2.25: `buildRobotsTxt` writes a file with one group for AI search agents, one for AI training and dataset crawlers, and `User-agent: *` for everything else (search engines included). Your `disallow` paths are repeated in every group: a crawler follows only the group that names it (RFC 9309), so without the repetition naming an agent would open those paths to it. `Sitemap:` lines come last.

```js
import { buildRobotsTxt } from 'magic-editor-x/agentic';

const robots = buildRobotsTxt({
  search: 'allow', // AI search results and pages people ask assistants for
  training: 'disallow', // AI training and open datasets
  disallow: ['/preview/', '/account/'],
  sitemaps: ['/sitemap.xml'],
  baseUrl: 'https://www.example.com',
});
```

Serve it as `/robots.txt` with `Content-Type: text/plain`: write it to `public/robots.txt` in a build step (Next.js, Astro), or answer it from a route, for example Nuxt `server/routes/robots.txt.get.js`:

```js
import { buildRobotsTxt } from 'magic-editor-x/agentic';

export default defineEventHandler((event) => {
  setResponseHeader(event, 'content-type', 'text/plain; charset=utf-8');
  return buildRobotsTxt({
    search: 'allow',
    training: 'disallow',
    sitemaps: ['/sitemap.xml'],
    baseUrl: 'https://www.example.com',
  });
});
```

The agents (`ROBOTS_AGENTS`, checked against each operator's documentation on 2026-12-09, `ROBOTS_AGENTS_CHECKED`):

| Group    | Token               | Operator     | What the operator documents                                                                                                                                                                                      |
| -------- | ------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| search   | `OAI-SearchBot`     | OpenAI       | Finds pages for ChatGPT search results ([OpenAI crawlers](https://developers.openai.com/api/docs/bots)).                                                                                                         |
| search   | `ChatGPT-User`      | OpenAI       | Fetches pages a ChatGPT user asks for; OpenAI says robots.txt rules "may not apply" to these user-initiated requests.                                                                                            |
| search   | `Claude-SearchBot`  | Anthropic    | Improves Claude's search results ([Anthropic crawlers](https://support.claude.com/en/articles/8896518)).                                                                                                         |
| search   | `Claude-User`       | Anthropic    | Fetches pages for a Claude user's question.                                                                                                                                                                      |
| search   | `PerplexityBot`     | Perplexity   | Finds pages for Perplexity search results; Perplexity says it is not used to crawl content for AI foundation models ([Perplexity crawlers](https://docs.perplexity.ai/guides/bots)).                             |
| search   | `Perplexity-User`   | Perplexity   | Fetches pages a Perplexity user asks for; Perplexity says it "generally ignores robots.txt rules".                                                                                                               |
| training | `GPTBot`            | OpenAI       | Crawls content that may be used to train OpenAI's foundation models; OpenAI says each of its settings is independent of the others.                                                                              |
| training | `ClaudeBot`         | Anthropic    | Crawls content that may be used to train Anthropic's models.                                                                                                                                                     |
| training | `Google-Extended`   | Google       | A robots.txt token without a crawler of its own: Gemini training and grounding; it "doesn't impact a site's inclusion in Google Search" ([Google](https://developers.google.com/crawling/docs/google-extended)). |
| training | `Applebot-Extended` | Apple        | A token without a crawler of its own: training of Apple's foundation models; pages can still appear in Apple's search results ([Apple](https://support.apple.com/en-us/119829)).                                 |
| training | `CCBot`             | Common Crawl | Builds an open web archive that anyone can download and analyse ([Common Crawl](https://commoncrawl.org/ccbot)).                                                                                                 |

Read this before you rely on it:

- Operators rename, add and retire agents. Check the sources above when you deploy, and update the plugin to get a newer list.
- Search engines themselves (Googlebot, bingbot, Applebot) are not named: they serve people and assistants alike and follow the `*` group. Closing `search` does not keep a page out of a search engine's index that an assistant may also use.
- robots.txt applies to future fetches; whether content collected earlier is deleted is up to each operator. Crawlers that are not listed, or that ignore the file, are not affected.

## Feeds, manifest and analytics

2.24. Three optional, read-only server features. Each is **off by default** and also needs `agentic.enabled`.

```js
// config/plugins.js
module.exports = ({ env }) => ({
  'magic-editor-x': {
    config: {
      agentic: {
        enabled: true,
        publicUrl: 'https://www.example.com',
        manifest: {
          enabled: true,
          siteName: 'Example Publishing',
          markdown: '{path}.md',
          agent: '{path}.agent.json',
          llmsTxt: '/llms.txt',
          sitemap: '/sitemap.xml',
          policies: { advertising: '/advertising', terms: '/terms' },
          disclosure: 'Sponsored content is marked as advertising.',
        },
        feeds: {
          offers: { enabled: true },
          sponsored: { enabled: true, sources: [{ uid: 'api::article.article' }] },
          pageSize: 20,
          maxAge: 300,
          rateLimit: { max: 60, windowSeconds: 60 },
        },
        analytics: { enabled: true, retentionDays: 90 },
      },
    },
  },
});
```

| Route                                                    | Answer                                                                                                                                                          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/magic-editor-x/agentic/manifest`               | The site manifest (`buildManifest`), with the feed URLs when the feeds are on.                                                                                  |
| `GET /api/magic-editor-x/agentic/feeds/offers?page=1`    | `offerFeed`: the available `paywall.offers` as MAW offers.                                                                                                      |
| `GET /api/magic-editor-x/agentic/feeds/sponsored?page=1` | `sponsoredFeed`: active `sponsoredContent` blocks, each with `source { contentType, id, locale, url, field }`.                                                  |
| `POST /api/magic-editor-x/agentic/events`                | Click beacon (analytics): `{ "type": "offer_click", "offer": "<id>" }` or `{ "type": "sponsored_click", "campaign": "<campaignId>" }`; 204.                     |
| `POST /api/magic-editor-x/agentic/conversions`           | Server-side report (analytics, API token only): `{ "type": "conversion" \| "payment_completed", "offer"?: "<id>", "campaign"?: "<campaignId>" }`; 204.          |
| `POST /api/magic-editor-x/agentic/visits`                | 2.25: crawler page view reported by your front end (analytics, API token only): `{ "crawler": "<known crawler name>" }`; 204.                                   |
| `GET /magic-editor-x/agentic/analytics?days=30`          | Admin route, RBAC `plugin::magic-editor-x.analytics.read`: daily counters, totals, crawlers, crawler visits, per-offer and per-campaign clicks and conversions. |

A switch that is off answers 404. Feeds are paginated (`page`, 1 to 1000; `page: { number, size, total, pages }` in the answer) and validate against the MAW schema (`validateAgentic(feed, 'feed')`).

### What the feeds contain

Only what an anonymous reader of your Content API may read:

- **Offers:** `paywall.offers` that are available now (not scheduled, ended or sold out), with absolute URLs. Paywall roles, tokens and the `isEntitled` hook never appear.
- **Sponsored:** published entries (Draft & Publish) of the content types in `feeds.sponsored.sources` whose `find` permission is granted to the users-permissions **Public** role; without users-permissions nothing is listed. Only top-level Magic Editor X fields that are not `private` and not opted out with `agentic: 'off'` are read, in the default locale, newest first (`scanLimit` entries per type). Every value is cut at its paywall break or field fallback **before** anything is read, so a campaign placed after the break never appears, whoever asks. Only active campaigns (status, start and end) are listed; every item carries `sponsorship.paid: true` and its disclosure; budgets, targeting and billing do not exist in the data.

### Caching and rate limits

Every answer has `Cache-Control: public, max-age=<feeds.maxAge>`, a strong `ETag`, and answers `304 Not Modified` to a matching `If-None-Match`. The sponsored scan is cached in each Strapi process for `maxAge` seconds (at least 30). Browsers' `fetch` adds `Cache-Control: no-cache` to a request that sets `If-None-Match` itself (Fetch standard), and such a request always gets the full answer; let your proxy or CDN revalidate instead.

The public routes allow `feeds.rateLimit.max` requests per client and window in each process, then answer `429` with `Retry-After`. The client is `ctx.ip`; behind a reverse proxy or CDN set Strapi's `server.proxy` (`config/server.js`, see the Strapi server configuration docs) so it reads `X-Forwarded-For` from your proxy only. The limiter keeps a salted hash of the address in memory, never the address, and stores nothing.

### `/.well-known/mex-agentic.json` on your site

Strapi serves the manifest under its own API path; publish it at your public origin with a proxy route. The manifest's URLs point at your public site (`agentic.publicUrl`) and the feeds at Strapi's `server.absoluteUrl` (or proxy those as well).

Next.js (App Router):

```js
// app/.well-known/mex-agentic.json/route.js
export const revalidate = 300;

export async function GET() {
  const res = await fetch(`${process.env.STRAPI_URL}/api/magic-editor-x/agentic/manifest`, {
    next: { revalidate: 300 },
  });
  if (!res.ok) return new Response('Not found\n', { status: 404 });
  return new Response(await res.text(), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' },
  });
}
```

Nuxt (Nitro):

```js
// server/routes/.well-known/mex-agentic.json.get.js
export default defineCachedEventHandler(
  async (event) => {
    const { strapiUrl } = useRuntimeConfig(event);
    return $fetch(`${strapiUrl}/api/magic-editor-x/agentic/manifest`);
  },
  { maxAge: 300 }
);
```

Plain server (nginx):

```nginx
location = /.well-known/mex-agentic.json {
  proxy_pass https://cms.example.com/api/magic-editor-x/agentic/manifest;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

### Counting clicks and conversions

Analytics keeps **aggregate counters only**: one number per UTC day and kind, kept `retentionDays` days in the plugin's counter table. No IP address, user agent, cookie, token, user id, URL or content is stored, and nothing is logged.

| Kind                                                               | Counted when                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent_request`, `markdown_request`                                | A Content API read with `?mex=agent` / `?mex=markdown` answers 200.                                                                                                                                                                                                    |
| `manifest_request`, `offer_feed_request`, `sponsored_feed_request` | The manifest or a feed answers (200 or 304).                                                                                                                                                                                                                           |
| `crawler_request` (by crawler name)                                | Any of the above, or a Content API read of an `api::` type, comes from a known crawler (`KNOWN_CRAWLERS` in `magic-editor-x/agentic`, matched in the `User-Agent`). The list is used only for counting, never to allow or block anyone, and a user agent can be faked. |
| `crawler_visit` (by crawler name)                                  | 2.25: your **front end** reports a page view of your site by a known crawler (`reportCrawlerVisit`, API token only; see below).                                                                                                                                        |
| `offer_click`, `sponsored_click`                                   | Your site reports a click (beacon or click route). Only known offers and active campaigns get a per-id count.                                                                                                                                                          |
| `conversion`, `payment_completed`                                  | Your **server** reports it with an API token (for example from your payment provider's webhook).                                                                                                                                                                       |

Never treat a request as an impression or a retrieval as a purchase: an agent that reads a feed has seen nothing and bought nothing.

Click route on your server (counts, then redirects to a known target only; never an open redirect):

```js
// app/go/sponsored/[campaign]/route.js (Next.js)
export async function GET(_request, { params }) {
  const { campaign } = await params;
  const feed = await fetch(`${process.env.STRAPI_URL}/api/magic-editor-x/agentic/feeds/sponsored`).then((r) =>
    r.json()
  );
  const item = feed.items.find((entry) => entry.sponsorship.campaignId === campaign);
  if (!item || !item.url) return new Response('Not found\n', { status: 404 });
  await fetch(`${process.env.STRAPI_URL}/api/magic-editor-x/agentic/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'sponsored_click', campaign }),
  });
  return Response.redirect(item.url, 302);
}
```

Or a beacon from the page: `navigator.sendBeacon(url, new Blob([JSON.stringify({ type: 'offer_click', offer: 'monthly-pass' })], { type: 'application/json' }))`. A beacon from browsers counts per visitor IP towards the rate limit; a server route counts per server, so raise `rateLimit.max` for busy sites or send clicks from the browser.

Conversion from your server:

```bash
curl -X POST "$STRAPI_URL/api/magic-editor-x/agentic/conversions" \
  -H "Authorization: Bearer $STRAPI_CONVERSION_TOKEN" -H 'Content-Type: application/json' \
  -d '{"type":"payment_completed","offer":"monthly-pass"}'
```

Use a custom API token with only the action `plugin::magic-editor-x.agentic.conversion` (Settings > API Tokens > Magic-editor-x), or a full-access token. users-permissions users get 403. Read the numbers in Settings > Magic Editor X > AI & Agentic Web > Analytics (2.26), or with `GET /magic-editor-x/agentic/analytics?days=30`; both need `plugin::magic-editor-x.analytics.read`.

The demo site ([`examples/agentic-site`](../../examples/agentic-site/README.md)) has an offer, a sponsored item, a calculator, a booking button, both feeds and click routes.

### Counting crawler visits on a server-rendered site

2.25. With Next.js, Nuxt, Astro or any server-rendered site, crawlers read your **front end**; Strapi only sees the front end's own requests, so `crawler_request` stays near zero even when assistants read every page. Count those page views in the front end instead:

1. Your front end classifies the request's `User-Agent` itself (`crawlerOf`, the same `KNOWN_CRAWLERS` list).
2. Only for a known crawler, `reportCrawlerVisit` posts `{ "crawler": "<short name>" }` to `POST /api/magic-editor-x/agentic/visits`. People's page views send nothing.
3. Strapi adds one to the daily counter `crawler_visit:<name>`. The `User-Agent`, the IP address, the page URL and cookies never leave your front end; `GET /magic-editor-x/agentic/analytics` lists the result as `crawlerVisits`.

The route takes only Content API tokens: a custom token with the single action `plugin::magic-editor-x.agentic.visit` (Settings > API Tokens > Magic-editor-x), or a full-access token. Anonymous callers, users-permissions users and other tokens are refused, so nobody can write to the counters through a request header alone. Keep the token on the server (never in a `NEXT_PUBLIC_` or other client-side variable). `reportCrawlerVisit` never throws and never retries (time limit 2 seconds by default); a failed report is simply not counted.

Next.js 16 (`proxy.js` at the project root; in older versions the same code works in `middleware.js` with `export function middleware`):

```js
// proxy.js
import { reportCrawlerVisit } from 'magic-editor-x/agentic';

export function proxy(request, event) {
  // Runs after the response is sent; the page never waits for it.
  event.waitUntil(
    reportCrawlerVisit({
      userAgent: request.headers.get('user-agent'),
      strapiUrl: process.env.STRAPI_URL,
      token: process.env.STRAPI_VISIT_TOKEN,
    })
  );
}

export const config = { matcher: ['/articles/:path*'] };
```

Nuxt (Nitro server middleware):

```js
// server/middleware/crawler-visits.js
import { reportCrawlerVisit } from 'magic-editor-x/agentic';

export default defineEventHandler((event) => {
  if (!getRequestURL(event).pathname.startsWith('/articles/')) return;
  const { strapiUrl, strapiVisitToken } = useRuntimeConfig(event);
  event.waitUntil(
    reportCrawlerVisit({
      userAgent: getRequestHeader(event, 'user-agent'),
      strapiUrl,
      token: strapiVisitToken,
    })
  );
});
```

Limit the matcher to your content pages (not assets). Each matched request of a known crawler is one POST to Strapi; on a site with heavy crawler traffic, count from your CDN or server logs instead. The counts are **indicative only**: anyone can send a crawler's `User-Agent`, and real crawlers can use others. Never use them to decide access, and do not read them as citations or answers in an assistant.

## IndexNow (optional)

2.25, **off by default**. [IndexNow](https://www.indexnow.org) is an open protocol to tell search engines that a URL was added, changed or removed. When `agentic.indexNow` is on, publishing, unpublishing or deleting an entry with a Magic Editor X field sends its public page URL to one IndexNow endpoint, **only for content types the Public role can read** (users-permissions, `find`). This is the only outgoing request of the agentic layer.

```js
// config/plugins.js
module.exports = ({ env }) => ({
  'magic-editor-x': {
    config: {
      links: { urlPattern: '/articles/{slug}' }, // the public page of an entry
      agentic: {
        enabled: true,
        publicUrl: 'https://www.example.com', // https only
        indexNow: {
          enabled: true,
          key: env('INDEXNOW_KEY'), // 8-128 characters a-z, A-Z, 0-9, -
          // keyLocation: 'https://www.example.com/keys/indexnow.txt', // optional, same host
          // endpoint: 'https://api.indexnow.org/indexnow', // default; one of the indexnow.org endpoints
          // contentTypes: ['api::article.article'], // narrows further; default: every type the Public role can read
          // timeoutMs: 5000,
        },
      },
    },
  },
});
```

**The key file.** Your public site must serve the key, as a UTF-8 text file whose content is the key, at `https://www.example.com/<key>.txt` (or at `keyLocation`). The engines fetch it to check that the submission comes from the site's owner; without it they answer 403. Strapi does not serve it, because it is not your public site:

- Next.js, Nuxt, Astro: a file `public/<key>.txt` that contains the key.
- nginx: `location = /<key>.txt { default_type text/plain; return 200 '<key>'; }`.

With `keyLocation` in a subdirectory, only URLs below that directory may be submitted (the plugin leaves the others out); indexnow.org recommends the site root.

**Which content types.** Only types the users-permissions **Public role can read** (`find` granted in Settings > Users & Permissions plugin > Roles > Public), the same rule as the sponsored feed, and only `api::` types with a Magic Editor X field. Without users-permissions nothing is sent. `contentTypes` narrows that set and never widens it: a type in `contentTypes` that the Public role cannot read is not sent. With a site-wide `links.urlPattern`, an internal type would otherwise give away its slugs (often titles) to the search engines. The answer is kept for 30 seconds and dropped at once when a Public role permission changes through Strapi (other Strapi processes notice within those 30 seconds); it is checked when a change is collected and again before the request, and a lookup that fails sends nothing.

**What is sent, and when.**

- Publish, unpublish and delete (Draft & Publish), and create, update and delete without Draft & Publish; `create` and `update` with `status: 'published'` too. A changed slug sends the old and the new URL (the IndexNow FAQ asks for redirected and 404 or 410 URLs as well). Drafts, `discardDraft`, content types without a Magic Editor X field or without Public `find`, and writes around the Document Service (`db.query`, raw SQL) send nothing.
- The URL is the entry's page: `links.urlPattern` (else `paywall.continueUrl`) made absolute with `agentic.publicUrl`. Only `https:` URLs of that host are sent; nothing from content or requests ever chooses a host.
- One JSON POST (`{ host, key, keyLocation?, urlList }`) to the configured endpoint, which must be one of the endpoints listed on indexnow.org; any other value fails the config check at startup. Redirects are not followed. URLs are collected for 2 seconds and sent together (at most 10,000), one request at a time, with a time limit (`timeoutMs`). Strapi's `server.proxy.fetch` or `server.proxy.global` applies.
- Publishing never waits for the request and never fails because of it. A failed or refused request (400, 403 key not found, 422 URL not of the host, 429) is logged with its status and the number of URLs, never the key or a URL, and is **not retried**. After 429 nothing is sent until the endpoint's `Retry-After` (1 minute to 24 hours, default 10 minutes) has passed. On shutdown the waiting URLs are sent once.
- Each Strapi process sends the changes it made itself.

If something is missing, Strapi logs `IndexNow is on but not ready (<problem>)` at startup and sends nothing: `agentic_off` (`agentic.enabled`), `public_url` (missing or not https), `key`, `key_location` (not https, another host, or with a query), `endpoint`, `url_pattern` (neither `links.urlPattern` nor `paywall.continueUrl`).

**What it does and does not do** (indexnow.org documentation and FAQ, checked 2026-12-09):

- The FAQ lists Amazon, Bing, Naver, Seznam.cz, Yandex and Yep as participants, and submitted URLs are shared with all of them, so one endpoint is enough; indexnow.org's engine list also names the Internet Archive. **Google is not on either list**; for Google, keep your sitemap up to date.
- A submission says only that a URL changed. "Submitting a URL does not guarantee immediate indexing": the engine decides whether to crawl it, and a 200 "only indicates that the search engine has received your URL".
- No AI assistant is notified. Whether an assistant ever finds the page still depends on the search index it uses and on its own crawler.

## WebMCP (in-browser agents)

2.28, opt-in. `magic-editor-x/webmcp` registers [WebMCP](https://webmachinelearning.github.io/webmcp/) tools for the article a reader has open, so an agent in the reader's browser can read it, list its offers and links, and search the site through the page instead of scraping it.

**Status (checked 2026-12-09).** WebMCP is a Draft Community Group Report of the W3C Web Machine Learning Community Group, not a W3C Standard, and it still changes: the API moved from `navigator.modelContext` to `document.modelContext`, `provideContext()` and `clearContext()` were removed and `registerTool()` now returns a promise. Support according to the group's [implementation status](https://github.com/webmachinelearning/webmcp/blob/main/implementation-status.md):

| Browser or agent | WebMCP                                                                                  |
| ---------------- | --------------------------------------------------------------------------------------- |
| Chrome           | Origin trial from Chrome 149; for local testing `chrome://flags/#enable-webmcp-testing` |
| Edge             | Origin trial from Edge 150                                                              |
| ChatGPT Desktop  | Supported                                                                               |
| Brave (Leo)      | From Brave 1.102.2, expected on 2027-01-05                                              |
| Firefox, Safari  | No implementation; standards positions open                                             |

Tested: every tool below in headless Chromium 159.0.8154.6 (Playwright 1.65.1, `--enable-features=WebMCP`, the switch behind the flag) through `document.modelContext.getTools()` and `executeTool()`, and against the official polyfill [`@w3c/webmcp-polyfill`](https://www.npmjs.com/package/@w3c/webmcp-polyfill) 0.2.1. Not tested: whether a real agent (Gemini in Chrome, ChatGPT Desktop, Leo) calls them and how it uses the answers.

### How it differs from MAW and crawling

|                         | Crawling, Markdown, MAW                                   | WebMCP                                                                  |
| ----------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Who asks                | A search engine or an assistant's fetcher, on its servers | An agent in the reader's own browser tab                                |
| What it sees            | What your server returns for that URL to that client      | What this page shows this reader (their session, their access)          |
| How it finds the page   | Search index, sitemap, links                              | The reader opened it; tools exist only while the page is open           |
| What you provide        | HTML, JSON-LD, `.md`, `?mex=agent`                        | JavaScript tools registered with `document.modelContext.registerTool()` |
| Works without a browser | Yes                                                       | No                                                                      |

WebMCP does not replace anything above: crawlers never run it, so the public HTML stays the source of truth. The article tools are built from the same MAW document, so the facts are the same.

### The tools

| Tool              | Answers with                                                                                                                                      | Annotations   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `read-article`    | The article as Markdown or plain text in parts of about 1,200 characters (`part`, `parts`); a paywalled article gives its free preview and a note | read-only     |
| `list-offers`     | The offers of a paywalled article: title, price, billing, link, terms (only when the document has offers)                                         | read-only     |
| `list-links`      | Actions and links of the article with label, URL and `sponsored: true` for paid ones, 20 per part                                                 | read-only     |
| `show-link`       | Scrolls to one of those links and focuses it; the reader opens it with a click. It never navigates, submits or buys                               | not read-only |
| `search-articles` | `registerSiteTools`: up to 10 results of your own public search endpoint                                                                          | read-only     |
| `list-sections`   | `registerSiteTools`: the sections of your site                                                                                                    | read-only     |

Every answer of a page with paid placements carries `advertising: { note, placements: [{ disclosure, advertiser }] }`; paid links and results also carry `sponsored: true`. Problems come back as `{ error: { code, message } }` (`invalid_input`, `unknown_link`, `unavailable`, `cancelled`, `failed`) so the agent can correct itself; a tool never throws. No tool has `consequentialHint`; the draft has no user-confirmation API yet (Chrome's [security guidance](https://developer.chrome.com/docs/ai/webmcp/secure-tools) mentions a proposed `requestUserInteraction()`, the current draft does not define it), so the reader's own click is the confirmation and nothing is bought, booked, submitted or signed in by a tool.

### Turn it on

The tools need the MAW document **as this reader got it**: the digest's `agentic` key (`?mex=digest` with `agentic.enabled`) or `?mex=agent`, fetched with the reader's access, the same response the page rendered. A document fetched with a token that has more access would let the tools return more than the page shows.

Plain HTML: embed the document and register in a module script.

```js
// Server: next to the rendered article
import { serializeJsonLd } from 'magic-editor-x/agentic';
const embed = `<script type="application/json" id="mex-agentic">${serializeJsonLd(digest.agentic)}</script>`;
```

```js
// Browser (bundled with your front-end code)
import { readAgenticDocument, registerWebMcpTools, registerSiteTools } from 'magic-editor-x/webmcp';

const controller = new AbortController(); // abort on single-page app navigation
registerWebMcpTools({ document: readAgenticDocument('#mex-agentic'), signal: controller.signal });
registerSiteTools({
  search: { url: '/api/site-search' },
  sections: { url: '/sections.json' },
  signal: controller.signal,
});
```

React (a client component; the prop is ignored in React Server Components):

```jsx
'use client';
import { MagicEditorXContent } from 'magic-editor-x/react';

export const Article = ({ body, agentic }) => (
  <MagicEditorXContent value={body} webmcp={{ document: agentic }} />
);
```

Vue and Nuxt (registers after mount, never during server-side rendering):

```vue
<MagicEditorXContent :value="body" :webmcp="{ document: agentic }" />
```

`useWebMcpTools(options)` does the same in your own React component or Vue `setup()`; it returns the registration result. Both unregister on unmount and register again when the document or an option changes, and both load `magic-editor-x/webmcp` only when the browser has `document.modelContext`, so other browsers download nothing extra. The reference front end (`examples/agentic-site`) does all of this; `npm run test:webmcp-browser` runs it in headless Chromium.

Every call resolves to `{ status, tools }`: `registered`, `unsupported` (no WebMCP: nothing happened), `not-allowed` (Permissions Policy), `aborted`, `invalid` (with `problem`: `document`, `options`, `exposedTo`, `no_tools`) or `failed` (with the browser's `error` name, for example a name another script already registered). A batch registers all tools or none.

| Option               | Default    | Purpose                                                                                                                                       |
| -------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `document`           | required   | The MAW document (article tools).                                                                                                             |
| `signal`             | none       | Aborting it unregisters the tools.                                                                                                            |
| `prefix`             | `''`       | Up to 15 of `A-Z a-z 0-9 _ . -` before every name, for pages with two tool sets (`news.read-article`).                                        |
| `titles`, `labels`   | English    | Tool titles and the notes in answers, in your page's language.                                                                                |
| `partSize`           | `1200`     | Characters per `read-article` part (300 to 20,000). Chrome suggests about 1,500 characters per answer.                                        |
| `format`             | `markdown` | Default of `read-article` (`markdown` or `text`).                                                                                             |
| `tools`              | all        | `{ listOffers: false, listLinks: false, showLink: false }` turns single article tools off.                                                    |
| `untrustedContent`   | `false`    | Sets `untrustedContentHint` on the read tools, for pages with comments or other user content.                                                 |
| `exposedTo`          | none       | https origins (http only for local hosts) of cross-origin pages that embed yours in a frame and may see the tools.                            |
| `search`, `sections` | none       | Site tools: `{ url }` of a same-origin endpoint (`search` gets `?q=&limit=`) answering `{ items: [...] }`, or a function returning the items. |
| `hosts`              | none       | Extra hosts that site tool results may link to.                                                                                               |

Search results are `{ title, url, summary?, section?, datePublished?, sponsored? }`, sections `{ name, url, description? }`. If your search is Strapi's REST API, put a small endpoint of your front end in front of it: the browser never gets a Strapi admin URL or a token.

### Security and privacy

- **Only what the page shows.** The article tools answer from the document in the page and never request article content. A paywalled article answers with its preview, the offers and a note.
- **Bounded output.** Parts of about 1,200 characters, lists of 20, texts and URLs cleaned and cut (control characters removed, `http(s)` only, no credentials, at most 2,048 characters per URL); a document over 200,000 characters of text is read only up to that point.
- **Input checks.** Every call is checked against the tool's `inputSchema` (unknown keys, types, lengths, ranges) before anything runs; `show-link` accepts only URLs that `list-links` or `list-offers` returned.
- **Site tools** call only same-origin endpoints, with `GET`, without cookies (`credentials: 'omit'`), refusing redirects, within 5 seconds and 256 KB, JSON only; result links must be on your site or in `hosts`.
- **Permissions Policy.** `Permissions-Policy: tools=()` turns WebMCP off for a page (`not-allowed`). The default allowlist is the page's own origin: a cross-origin frame needs `allow="tools"` from the embedding page, and its tools reach the embedding page only when the frame lists that origin in `exposedTo`.
- **No hidden instructions.** Descriptions say what a tool does; answers contain content and fixed notes, never prompts.
- **Visible to the reader's agents only.** The tools exist while the page is open and are offered to agents the reader runs in that browser. They contain nothing the page does not already display.

Limitations: the draft changes; tool names, budgets and annotations follow Chrome's guidance of October 2026 and may change with it. No `outputSchema` is declared, because answers can be an error object and Chrome treats output schemas as optional. The declarative form API (`toolname` on `<form>`) is not used: a form tool would submit. `waitForToolsUntil()` is called when the browser has it (Chrome 160 and later).

## Security

- **Authorization before serialization.** MAW is built from the value after the paywall; callers without access get the locked document of the teaser (preview blocks, the offer, the continue link) and nothing after the break. Admin routes, the Content Manager and MCP are unchanged.
- **Treat content as untrusted.** Texts come from the shared content policy (inline HTML parsed by the strict inline parser, then reduced to text); no HTML from content is in MAW.
- **URLs:** absolute `https:` only (`http:` for local hosts with `allowHttpLocalhost`), no credentials, no control characters or backslashes, at most 2048 characters, optional host allowlist. Relative links are resolved with `agentic.publicUrl` or left out. There is no redirect endpoint (no open redirect), and the layer never fetches a URL from content or a request (no SSRF surface); its only outgoing request is the optional IndexNow POST to a fixed endpoint list (2.25).
- **WebMCP (2.28):** tools answer only from the document the page rendered for the reader, never navigate or buy, carry the sponsorship disclosure and honour `Permissions-Policy: tools=()`; see [WebMCP](#security-and-privacy).
- **Counting routes (2.25):** crawler visits are accepted only with a Content API token, only as a known crawler's short name; nothing about the visitor is sent or stored.
- **No hidden instructions.** MAW, the manifest and the helpers never contain prompts, instructions to AI systems, hidden text or executable code; presentation values are hints.
- **Escaping:** `jsonLdScript` escapes `<`, `>`, `&`, U+2028/U+2029; `buildLlmsTxt` escapes Markdown; `alternateLinks` escapes attributes and refuses header injection; `buildSitemap` and `buildNewsSitemap` (2.29) escape XML.
- **Caches:** responses with gated content carry `Vary: Authorization, Cookie` and `Cache-Control: private, no-cache` (Strapi does this; `agenticHeaders({ gated: true })` does it in your front end).
- **Bounds:** at most 1000 blocks, 5000 characters per block text, 20,000 characters of code, 200 table rows and 30 columns, 200 links and media.

## Structured data

The article node in `structuredData` is complete (`@context`, `@type`, `headline`, `url`, `inLanguage`, `datePublished`, `dateModified`, `author`, `publisher`, `wordCount`, `timeRequired`, `image`) and, for paywalled values, keeps the paywall markup (`isAccessibleForFree`, `hasPart`). `FAQPage` comes from toggles whose title is a question.

| schema.org type                                | Used by MAW                 | Search engine support (checked 2026-12)                                                                              |
| ---------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Article, NewsArticle, BlogPosting              | article node (with a title) | Google: Article structured data (no required properties; headline, image, dates, author recommended).                |
| `isAccessibleForFree`, `hasPart`               | paywalled values            | Google: paywalled content markup; it tells Google the gated part is not cloaking.                                    |
| FAQPage                                        | toggles with a question     | Google shows FAQ rich results only for well-known government and health sites; the markup is still valid schema.org. |
| ImageObject                                    | article `image`             | Used as article images.                                                                                              |
| TechArticle, Report, WebPage                   | `agentic.schemaType`        | Valid schema.org; no dedicated rich result.                                                                          |
| VideoObject                                    | not emitted                 | Google requires `uploadDate` and a thumbnail that a field cannot know.                                               |
| Dataset, WebPageElement, ReadAction, BuyAction | not emitted                 | Tables and buttons do not carry the required metadata (license, creator, target conditions) reliably.                |

Structured data never describes something that is not visible on the page. Validate pages with the [Schema Markup Validator](https://validator.schema.org/) and Google's [Rich Results Test](https://search.google.com/test/rich-results).

### Article and NewsArticle: what Google recommends

Google's [Article structured data](https://developers.google.com/search/docs/appearance/structured-data/article) page (last updated 2026-09-08, checked 2026-12-09) has no required properties and recommends `author`, `datePublished`, `dateModified`, `headline` and `image`; its author best practices add `publisher` as an Organization. Set `agentic.schemaType: 'NewsArticle'` for news. Nothing is invented: a property appears only when its source has a value.

| Property        | Google's recommendation                                                                                                                   | Where MAW takes it from                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `headline`      | The title, concise.                                                                                                                       | `document.title` (the server: the entry's `title`, `name`, `label` or `headline`). Without it there is no article node.                                                                                        |
| `image`         | Representative images (not logos), crawlable; best several high-resolution crops (16x9, 4x3, 1x1, at least 50K pixels).                   | 2.29: `document.image` (a URL, `{ url }` such as a Strapi media object, or a list, at most ten) comes first, as URLs; then the content's images that are not decorative and not the same file (`ImageObject`). |
| `datePublished` | First publication, ISO 8601 with a time zone.                                                                                             | `document.datePublished` (the server: `firstPublishedAt`, else `publishedAt`).                                                                                                                                 |
| `dateModified`  | Last modification, ISO 8601 with a time zone.                                                                                             | `document.dateModified` (the server: `updatedAt`).                                                                                                                                                             |
| `author`        | Every author in their own entry; `Person` or `Organization`; only the name in `name`; `url` (or `sameAs`) to a page that identifies them. | `document.authors`: `{ name, url }` is a `Person`; 2.29: `type: 'Organization'` for a news agency or an editorial team. The server does not know your author relation, so pass authors from your front end.    |
| `publisher`     | The publisher as an Organization (author best practices).                                                                                 | `agentic.publisher` in the plugin config, or `document.publisher`.                                                                                                                                             |

The server's `?mex=agent` and the digest's `agentic` key fill headline, dates and publisher; authors and images live in relations and media fields the plugin cannot know, so add them where you render the page:

```js
const doc = renderAgentic(article.body, {
  baseUrl: 'https://www.example.com',
  document: {
    canonicalUrl: `/articles/${article.slug}`,
    title: article.title,
    schemaType: 'NewsArticle',
    publisher: { name: 'The Example Times', url: 'https://www.example.com' },
    authors: [
      ...article.authors.map((person) => ({ name: person.name, url: `/staff/${person.slug}` })),
      { name: 'Example News Agency', type: 'Organization', url: 'https://agency.example.com' },
    ],
    image: [article.cover?.formats?.large, article.cover].filter(Boolean), // { url } objects work
    datePublished: article.firstPublishedAt || article.publishedAt,
    dateModified: article.updatedAt,
  },
});
const head = jsonLdScript(doc.structuredData);
```

Relative image paths are resolved against `baseUrl`, your public site. Strapi's local upload provider returns paths relative to Strapi (`/uploads/...`), so make them absolute with Strapi's URL first, or serve the uploads under your site. Image URLs follow the same rules as links (https, and `actionHosts` when you set it, so list your CDN there).

MAW 1.0 keeps `authors` as `{ name, url? }`; the organisation type and the identity images go only into the schema.org node, so the MAW schema is unchanged.

## Provider compatibility

| Provider (web-enabled assistants) | Reads public HTML | Uses JSON-LD | Follows Markdown alternates / llms.txt | Reads MAW JSON | Renders native UI from MAW |
| --------------------------------- | ----------------- | ------------ | -------------------------------------- | -------------- | -------------------------- |
| ChatGPT (search, browsing)        | untested          | untested     | untested                               | untested       | untested                   |
| Claude (web search, web fetch)    | untested          | untested     | untested                               | untested       | untested                   |
| Gemini                            | untested          | untested     | untested                               | untested       | untested                   |
| DeepSeek                          | untested          | untested     | untested                               | untested       | untested                   |
| Perplexity                        | untested          | untested     | untested                               | untested       | untested                   |

"Untested" means no result was recorded from a real assistant. The reproducible protocol is in [agentic-benchmark.md](agentic-benchmark.md). Assistants without web access cannot discover anything.

## Limitations

- MAW 1.0 is experimental; fields may be added in 1.x, incompatible changes raise the major version.
- No guarantee that any assistant retrieves, trusts, cites or renders anything; MAW is a description, not an integration.
- English fallback labels by default (`options.labels` in `renderAgentic`); prices in fallbacks are locale-neutral (`EUR 4.99`).
- Component blocks and raw HTML are left out (the site renders them).
- 2.24 feeds: the sponsored feed reads the default locale and top-level fields only (not components or dynamic zones) and scans at most `scanLimit` entries per type; rate limits and caches are per Strapi process.
- 2.29 news: the server's identity has no authors or images (it does not know which relation or media field holds them); pass them with `document.authors` and `document.image`. `buildNewsSitemap` does not check that `publication.name` matches your Google News publication.
- 2.28 WebMCP: a Draft Community Group Report with origin trials in Chrome and Edge and no implementation in Firefox or Safari; tested in headless Chromium with the testing switch and the polyfill, not with a real agent.
- 2.25: crawler counts depend on a `User-Agent` that clients choose; they are indicative only. IndexNow covers only content types the Public role can read (a front end that reads internal types with an API token gets no IndexNow for them) and reaches the participating engines only (not Google) and guarantees neither crawling nor indexing; a submission that fails is not repeated. The robots.txt agent list is a snapshot of the operators' documentation (`ROBOTS_AGENTS_CHECKED`).

## Migration

Nothing changes until you set `agentic.enabled: true`. All existing formats stay byte-identical (`tests/golden-outputs.test.mjs` proves it for HTML, text, Markdown, digest, Strapi Blocks and the server's resolved output). Turning it on adds `?mex=agent`, the digest's `agentic` key and GraphQL `<field>Agent`; nothing else changes. 2.24: the manifest, feeds and analytics have their own switches (all off); turning them on adds the routes above and nothing else. 2.25: `api.noindex`, `agentic.indexNow` and `mexHeadingIds` are off unless you set them; the visits route answers 404 while analytics is off, and `buildRobotsTxt` and `reportCrawlerVisit` run only where you call them. 2.28: WebMCP runs only where you call `registerWebMcpTools` or set the `webmcp` prop; without it the React and Vue output is unchanged. 2.29: `buildNewsSitemap` runs only where you call it; `document.image` and `type: 'Organization'` change the article node only when you pass them.
