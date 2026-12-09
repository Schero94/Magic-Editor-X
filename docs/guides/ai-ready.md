# Make a Magic Editor X site ready for AI agents

AI agents and crawlers read pages differently from people: they prefer Markdown over HTML, want a short index of what a site has, and use structured data to understand a page. Magic Editor X gives your front end everything for that in one request (the [digest](../../README.md#agent-ready-digest-mexdigest), `?mex=digest`). The parts that live on your public site (URLs, headers, `llms.txt`, robots rules) belong in the front end, not in Strapi, because only the front end knows its routes and domain.

For typed blocks with presentation hints, actions that need a user click and ready-made helpers for negotiation, `Link` headers, `llms.txt`, sitemaps and JSON-LD, turn on the optional [Magic Agentic Web (MAW 1.0)](agentic-web.md) layer (`agentic.enabled`). Everything on this page works without it.

Editorial agents that write content (drafts, suggestions) do not go through your site at all: they connect to Strapi's MCP server. See [AI agents and MCP](../../README.md#ai-agents-and-mcp).

| Goal                                    | Where           | What to use                                             |
| --------------------------------------- | --------------- | ------------------------------------------------------- |
| Markdown version of each page           | front end route | `?mex=digest` → `markdown`, `stats.approxTokens`        |
| Agents ask for Markdown on the HTML URL | front end route | `Accept: text/markdown` negotiation, `Vary: Accept`     |
| Index of the site for LLMs              | `/llms.txt`     | list of entries + Markdown URLs                         |
| Structured data                         | page `<head>`   | `structuredData.article`, `structuredData.faqPage`      |
| Deep links to sections                  | rendered HTML   | `?mex=html&mexHeadingIds=true` + `outline[].anchor`     |
| Which bots may crawl                    | `robots.txt`    | your own rules; `buildRobotsTxt` (2.25) writes them     |
| Agents that edit content                | Strapi `/mcp`   | `mex_read_field`, `mex_suggest_edits`, `mex_edit_field` |
| Paywalled articles                      | Strapi config   | `paywall.*`, teaser output, `isAccessibleForFree`       |

## 1. Read the digest on the server

Call Strapi from your server code with a **read-only** API token (Settings > API Tokens). Never forward the visitor's query string to Strapi, and never send the token to the browser.

```js
// lib/strapi.js (server only)
const STRAPI_URL = process.env.STRAPI_URL; // for example https://cms.example.com
const STRAPI_TOKEN = process.env.STRAPI_READ_TOKEN; // read-only API token

/**
 * Loads one published article by slug with the digest of its Magic Editor X field.
 * @param {string} slug - Article slug from the URL.
 * @returns {Promise<object|null>} The entry, or null.
 */
export async function articleDigest(slug) {
  const params = new URLSearchParams({ 'filters[slug][$eq]': slug, mex: 'digest' });
  const response = await fetch(`${STRAPI_URL}/api/articles?${params}`, {
    headers: { authorization: `Bearer ${STRAPI_TOKEN}` },
  });
  if (!response.ok) return null;
  const { data } = await response.json();
  return data[0] ?? null;
}
```

`body` (your field name) is now an object with `markdown`, `text`, `outline`, `stats`, `links`, `media`, `faq` and `structuredData`. Only published versions are returned unless you ask for drafts, and links to entries the token may not read keep only their text.

## 2. Serve Markdown to agents

Offer the same page in two forms: HTML for people and Markdown for agents. Two common conventions, both cheap to support:

- A Markdown URL next to every page (`/articles/my-post.md`), announced in the HTML with `<link rel="alternate" type="text/markdown" href="/articles/my-post.md">`.
- Content negotiation on the normal URL: when the request's `Accept` header prefers `text/markdown`, answer Markdown. Cloudflare's "Markdown for Agents" uses this convention and sends the size as `x-markdown-tokens`.

The handler below uses only the standard Fetch API (`Request`, `Response`), so it fits a Next.js route handler, an Astro endpoint, a Nuxt server route or any edge function. Adapt the routing to your framework.

```js
import { articleDigest } from './lib/strapi.js';

/**
 * True when the client prefers Markdown over HTML.
 * @param {Request} request - Incoming request.
 * @returns {boolean} Whether to answer Markdown.
 */
const wantsMarkdown = (request) => {
  const accept = (request.headers.get('accept') || '').toLowerCase();
  const markdown = accept.indexOf('text/markdown');
  const html = accept.indexOf('text/html');
  return markdown !== -1 && (html === -1 || markdown < html);
};

/**
 * Answers the Markdown version of an article.
 * @param {string} slug - Article slug.
 * @returns {Promise<Response>} Markdown or 404.
 */
export async function markdownResponse(slug) {
  const entry = await articleDigest(slug);
  if (!entry) return new Response('Not found\n', { status: 404, headers: { 'content-type': 'text/plain' } });
  const digest = entry.body;
  const markdown = `# ${entry.title}\n\n${digest.markdown}\n`;
  return new Response(markdown, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'x-markdown-tokens': String(digest.stats.approxTokens),
      vary: 'Accept',
      'cache-control': 'public, max-age=300',
    },
  });
}
```

In the route of the HTML page, answer Markdown first when the client asks for it:

```js
// for example in the GET handler of /articles/[slug]
if (wantsMarkdown(request)) return markdownResponse(slug);
// ...otherwise render the HTML page as before, with `vary: Accept` on the response
```

This simple check looks at the order in the header and ignores `q` weights; parse the header fully when your clients send weighted lists.

- Escape or strip anything you add around the digest yourself (the title above is plain text from your own field; if titles may contain Markdown characters, escape them).
- `approxTokens` is the Markdown length divided by 4: good enough for a size hint and for chunking, not an exact count for a specific model.
- Send `Vary: Accept` on the HTML answer too when the same URL can return Markdown, so caches keep the two apart.

## 3. Publish an `llms.txt`

[`llms.txt`](https://llmstxt.org/) is a Markdown index at the root of a site: a title, a one-line summary and lists of links with short descriptions. Generate it from Strapi at build time or on request:

```js
/**
 * Builds /llms.txt from the published articles.
 * @returns {Promise<Response>} The index.
 */
export async function llmsTxt() {
  const params = new URLSearchParams({
    'fields[0]': 'title',
    'fields[1]': 'slug',
    'fields[2]': 'summary',
    'pagination[pageSize]': '100',
  });
  const response = await fetch(`${process.env.STRAPI_URL}/api/articles?${params}`, {
    headers: { authorization: `Bearer ${process.env.STRAPI_READ_TOKEN}` },
  });
  const { data } = await response.json();
  const lines = data.map(
    (entry) => `- [${entry.title}](https://www.example.com/articles/${entry.slug}.md): ${entry.summary ?? ''}`
  );
  const body = `# Example Inc.\n\n> Articles about our product.\n\n## Articles\n\n${lines.join('\n')}\n`;
  return new Response(body, { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
}
```

Page through more than 100 entries with `pagination[page]`. This plugin's own documentation site publishes one at [schero94.github.io/Magic-Editor-X/llms.txt](https://schero94.github.io/Magic-Editor-X/llms.txt).

## 4. Add structured data

`structuredData.article` holds the properties the field knows (`wordCount`, `timeRequired`, `image`). Merge them into the Article or BlogPosting node you already build from the entry's own fields:

```js
const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BlogPosting',
  headline: entry.title,
  datePublished: entry.publishedAt,
  dateModified: entry.updatedAt,
  ...entry.body.structuredData.article,
};
const faq = entry.body.structuredData.faqPage; // a complete FAQPage node, or null
```

Write each node with `<script type="application/ld+json">` and escape `<` as `<` in the JSON string, so text from the content can never close the script element. Only add the FAQPage node when the questions and answers are visible on the page. Search engines decide themselves whether they show rich results for it; the markup is still useful to other readers of the page.

## 5. Link to sections

Render the HTML with `headingIds: true` (`renderHtml(value, { headingIds: true })`, `?mex=html&mexHeadingIds=true` since 2.25, or GraphQL `bodyRendered(format: HTML, headingIds: true)`). Plain `?mex=html` writes the ids only when the value has a table of contents. Each heading then has the `id` that `outline[].anchor` names (`mex-h-<blockId>`), which stays the same when the heading text changes or the page is translated. Agents that cite a section can link to `/articles/my-post#mex-h-h1`. `outline[].slug` is the GitHub-style id that Markdown pipelines produce, if you render the Markdown yourself.

## 6. Decide which bots may crawl

Allowing or blocking AI crawlers is a decision for your `robots.txt` and your CDN, not for the CMS. Magic Editor X does not add or change any crawler rule, and the digest is only available to callers your API token permissions allow. Since 2.25, `buildRobotsTxt` from `magic-editor-x/agentic` writes a `robots.txt` that keeps AI search agents allowed and opts out of training crawlers (or the other way round), with an agent list checked against the operators' documentation; see [robots.txt](agentic-web.md#robotstxt-search-agents-and-training-crawlers).

## 7. Paywalled content

2.20: with a **Paywall break** block in the field (or a field whose **Paywall and free preview** setting is "First blocks" or "First words"), Strapi itself decides who reads the full text. Callers without access get a teaser in every format: the free preview, then `…` and a link to the full article. The hidden part never leaves Strapi for them, so a front end bug, a crawler that ignores CSS or an agent that calls the API directly cannot leak it. Setup: [Paywall and crawler teasers](../../README.md#paywall-and-crawler-teasers).

What an agent or crawler without access gets from `?mex=markdown` (synthetic content):

```md
## Why the harbour moved

The old harbour silted up in the 1890s. The council looked at three sites.

…

[Continue reading](/en/articles/harbour-history)
```

and from `?mex=digest` (shortened):

```json
{
  "markdown": "## Why the harbour moved\n\nThe old harbour silted up in the 1890s. The council looked at three sites.\n\n…\n\n[Continue reading](/en/articles/harbour-history)",
  "stats": { "blocks": 2, "words": 18, "readingMinutes": 1 },
  "paywall": {
    "gated": true,
    "preview": { "blocks": 2, "words": 18 },
    "continueUrl": "/en/articles/harbour-history"
  },
  "structuredData": { "article": { "wordCount": 18, "timeRequired": "PT1M", "isAccessibleForFree": false } }
}
```

A reader with access gets the full output instead. The HTML wraps the gated part in `<div class="mex-paywalled">`, and the digest says where it is:

```json
{
  "paywall": { "gated": false },
  "structuredData": {
    "article": {
      "wordCount": 24,
      "isAccessibleForFree": false,
      "hasPart": [
        { "@type": "WebPageElement", "isAccessibleForFree": false, "cssSelector": ".mex-paywalled" }
      ]
    }
  }
}
```

`paywall` is `null` for values without a paywall, and then `isAccessibleForFree` is not set.

### Which token to use

- Fetch public pages with an API token whose type is **not** in `paywall.apiTokens` (for example a read-only token while `apiTokens` lists only `full-access`). Every visitor, crawler and agent then gets the teaser, and your page cannot leak the rest by accident.
- For a signed-in reader, send their own users-permissions JWT instead. Strapi checks their role against `paywall.roles` (and your `paywall.isEntitled` hook) and returns the full text only when they may read it.
- Never pass a token that reads everything to the browser, and never render the full text and hide it with CSS: that leaks it to every crawler and to view-source.

### Next.js (App Router)

```jsx
// app/articles/[slug]/page.jsx (Server Component)
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

const STRAPI_URL = process.env.STRAPI_URL;

/**
 * Loads an article with the digest of its body, as the signed-in reader or as the public.
 * @param {string} slug - Article slug.
 * @param {string|undefined} jwt - users-permissions JWT of the reader, if signed in.
 * @returns {Promise<object|null>} Entry or null.
 */
async function loadArticle(slug, jwt) {
  const params = new URLSearchParams({ 'filters[slug][$eq]': slug, mex: 'digest' });
  const response = await fetch(`${STRAPI_URL}/api/articles?${params}`, {
    headers: { authorization: `Bearer ${jwt || process.env.STRAPI_PUBLIC_TOKEN}` },
    cache: 'no-store', // the answer depends on the reader
  });
  if (!response.ok) return null;
  const { data } = await response.json();
  return data[0] ?? null;
}

/** Escapes JSON for a script element. */
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

export default async function ArticlePage({ params }) {
  const { slug } = await params;
  const jwt = (await cookies()).get('jwt')?.value; // httpOnly cookie your sign-in sets
  const entry = await loadArticle(slug, jwt);
  if (!entry) notFound();
  const html = await renderBody(entry.body); // see below
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: entry.title,
    datePublished: entry.publishedAt,
    ...entry.body.structuredData.article,
  };
  return (
    <article>
      <h1>{entry.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: html }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScript(jsonLd) }} />
    </article>
  );
}
```

`renderBody` is your own helper: either request `?mex=html` in the same way (the teaser HTML comes with the `mex-teaser` link block), or ask for the raw field (no `mex`) and call `renderHtml(entry.body)` from `magic-editor-x/render`, which renders a teaser value the same way. Style `.mex-teaser` and `.mex-paywalled` in your CSS; add your subscribe box after `.mex-teaser`.

### Nuxt (server route)

```js
// server/routes/articles/[slug].md.get.js: Markdown for agents, gated like the page
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug');
  const jwt = getCookie(event, 'jwt');
  const { strapiUrl, strapiPublicToken } = useRuntimeConfig(event);
  const { data } = await $fetch(`${strapiUrl}/api/articles`, {
    query: { 'filters[slug][$eq]': slug, mex: 'digest' },
    headers: { authorization: `Bearer ${jwt || strapiPublicToken}` },
  });
  const entry = data[0];
  if (!entry) throw createError({ statusCode: 404 });
  setResponseHeader(event, 'content-type', 'text/markdown; charset=utf-8');
  setResponseHeader(event, 'vary', 'Accept, Authorization, Cookie');
  setResponseHeader(event, 'cache-control', entry.body.paywall ? 'private, no-cache' : 'public, max-age=300');
  return `# ${entry.title}\n\n${entry.body.markdown}\n`;
});
```

In a page, `useFetch` a server route like this one (or `useRequestFetch` so the reader's cookie is forwarded during server rendering), render `?mex=html` or `<MagicEditorXContent :value="entry.body" />` from `magic-editor-x/vue`, and add the JSON-LD with `useHead`.

### Google and other search engines

- Google asks paywalled pages to mark the gated part with `isAccessibleForFree: false` and `hasPart` (a `WebPageElement` with a `cssSelector` that names a class, never nested sections). The digest gives you exactly that for full output; the teaser output only has `isAccessibleForFree: false` because there is no gated part on that page.
- **Cloaking:** showing Googlebot something different from what people see is against Google's spam policies. It is not cloaking when Google sees the same as anyone with access to the gated material. Two safe setups: serve Googlebot the same teaser everyone else gets (it indexes the preview), or verify Googlebot by reverse DNS on your server and treat it like a reader with access (Flexible Sampling: it indexes the whole article and shows people the teaser). A user agent string alone is no proof; never grant access on it.
- Pages whose full text must not appear in search snippets can add `data-nosnippet` to `.mex-paywalled` or a `max-snippet` robots meta tag.
- Shared caches: Strapi sends `Vary: Authorization, Cookie` and `Cache-Control: private, no-cache` on answers that contained gated content. Do the same in your front end (or key the cache on the reader's access level), so a CDN never serves a subscriber's page to the public.

## Checklist

- [ ] Server-side fetch with a read-only API token; nothing forwarded from the visitor's request.
- [ ] `.md` route or `Accept: text/markdown` negotiation with `Vary: Accept`.
- [ ] `<link rel="alternate" type="text/markdown">` on HTML pages.
- [ ] `/llms.txt` generated from the published entries.
- [ ] JSON-LD merged from `structuredData`, `<` escaped.
- [ ] `headingIds: true` in the HTML renderer (`?mex=html&mexHeadingIds=true`).
- [ ] `robots.txt` reflects your crawler policy.
- [ ] Paywalled articles: public pages fetched with a token that gets the teaser, readers' own JWTs for full text, `isAccessibleForFree` / `hasPart` in the JSON-LD, no CSS-only hiding.
