# Magic Agentic Web (MAW 1.0): make content understandable, presentable and actionable for AI agents

**Write once. Render anywhere. No integration required.**

Magic Editor X can describe every field as a **Magic Agentic Web (MAW) 1.0** document: one provider-independent, semantic representation of the content after access control, with prices, offers, actions, sponsorship disclosures and a text fallback for every part.

Read this first:

- **MAW is experimental.** It is a Magic Editor X specification, not an adopted internet standard. No AI provider (OpenAI, Anthropic, Google, DeepSeek, Perplexity or others) is known to read MAW today. AI providers alone decide what they retrieve, how they rank it, whether they render anything and which policies apply.
- **Your public HTML stays the source of truth.** Assistants that browse the web read ordinary pages. Every fact that matters (text, images, prices, availability, paywall notices, action links, sponsorship labels) must be visible in the server-rendered HTML. MAW, Markdown, plain text and JSON-LD are additional copies of the same facts, never different or hidden ones.
- **Nothing is required from the end user or from you towards AI providers.** No MCP server, browser extension, plugin or registration. Optional provider integrations can come later; the core works through the open web.

## Priorities

| Priority | Layer                     | Where                                     | What Magic Editor X gives you                                 |
| -------- | ------------------------- | ----------------------------------------- | ------------------------------------------------------------- |
| 1        | Public semantic HTML      | your page                                 | `?mex=html`, `renderHtml`, React and Vue components           |
| 2        | Standard structured data  | `<script type="application/ld+json">`     | `structuredData` of the digest and of MAW, `jsonLdScript`     |
| 3        | Human-readable Markdown   | `.md` URL or `Accept: text/markdown`      | `?mex=markdown`, `digest.markdown`, `negotiateRepresentation` |
| 4        | Plain text                | any text consumer                         | `?mex=text`, `fallback.text`, the `text` of every block       |
| 5        | Experimental agentic JSON | `?format=agent` URL, `Accept` negotiation | `?mex=agent`, `renderAgentic`, `buildManifest`                |
| 6        | Provider integrations     | later, optional                           | not part of 1.0                                               |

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

| Helper                                                    | Purpose                                                                                                                                                    |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `negotiateRepresentation(accept)`                         | `html`, `markdown` or `agent` from the `Accept` header (q weights; wildcards only ever select HTML).                                                       |
| `alternateLinks({ canonicalUrl, markdownUrl, agentUrl })` | `<link rel="canonical">`/`rel="alternate"` elements and the equivalent HTTP `Link` header (RFC 8288).                                                      |
| `jsonLdScript(nodes)`, `serializeJsonLd`                  | A JSON-LD script element with `<`, `>`, `&`, U+2028 and U+2029 escaped.                                                                                    |
| `buildLlmsTxt({ title, summary, sections })`              | An [llms.txt](https://llmstxt.org/) index with escaped Markdown and checked URLs.                                                                          |
| `buildSitemap(entries)`                                   | A sitemap with `hreflang` alternates.                                                                                                                      |
| `agenticHeaders({ representation, gated })`               | `Content-Type`, `Vary` (`Accept`; plus `Authorization, Cookie` when gated), `Cache-Control` (`private, no-cache` when gated) and `X-Content-Type-Options`. |
| `buildManifest({ site, ... })`                            | The experimental site manifest for `/.well-known/mex-agentic.json` (see below).                                                                            |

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

### Crawler policy

`robots.txt`, your CDN and your firewall decide which crawlers may fetch what. Magic Editor X never changes them. Never grant content or access because of a `User-Agent` string: it is trivial to fake.

## Security

- **Authorization before serialization.** MAW is built from the value after the paywall; callers without access get the locked document of the teaser (preview blocks, the offer, the continue link) and nothing after the break. Admin routes, the Content Manager and MCP are unchanged.
- **Treat content as untrusted.** Texts come from the shared content policy (inline HTML parsed by the strict inline parser, then reduced to text); no HTML from content is in MAW.
- **URLs:** absolute `https:` only (`http:` for local hosts with `allowHttpLocalhost`), no credentials, no control characters or backslashes, at most 2048 characters, optional host allowlist. Relative links are resolved with `agentic.publicUrl` or left out. There is no redirect endpoint (no open redirect) and the layer never fetches a URL (no SSRF surface).
- **No hidden instructions.** MAW, the manifest and the helpers never contain prompts, instructions to AI systems, hidden text or executable code; presentation values are hints.
- **Escaping:** `jsonLdScript` escapes `<`, `>`, `&`, U+2028/U+2029; `buildLlmsTxt` escapes Markdown; `alternateLinks` escapes attributes and refuses header injection; `buildSitemap` escapes XML.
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

## Migration

Nothing changes until you set `agentic.enabled: true`. All existing formats stay byte-identical (`tests/golden-outputs.test.mjs` proves it for HTML, text, Markdown, digest, Strapi Blocks and the server's resolved output). Turning it on adds `?mex=agent`, the digest's `agentic` key and GraphQL `<field>Agent`; nothing else changes.
