# Make a Magic Editor X site ready for AI agents

AI agents and crawlers read pages differently from people: they prefer Markdown over HTML, want a short index of what a site has, and use structured data to understand a page. Magic Editor X gives your front end everything for that in one request (the [digest](../../README.md#agent-ready-digest-mexdigest), `?mex=digest`). The parts that live on your public site (URLs, headers, `llms.txt`, robots rules) belong in the front end, not in Strapi, because only the front end knows its routes and domain.

Editorial agents that write content (drafts, suggestions) do not go through your site at all: they connect to Strapi's MCP server. See [AI agents and MCP](../../README.md#ai-agents-and-mcp).

| Goal                                    | Where           | What to use                                             |
| --------------------------------------- | --------------- | ------------------------------------------------------- |
| Markdown version of each page           | front end route | `?mex=digest` → `markdown`, `stats.approxTokens`        |
| Agents ask for Markdown on the HTML URL | front end route | `Accept: text/markdown` negotiation, `Vary: Accept`     |
| Index of the site for LLMs              | `/llms.txt`     | list of entries + Markdown URLs                         |
| Structured data                         | page `<head>`   | `structuredData.article`, `structuredData.faqPage`      |
| Deep links to sections                  | rendered HTML   | `headingIds: true` + `outline[].anchor`                 |
| Which bots may crawl                    | `robots.txt`    | your own rules (the plugin does not change them)        |
| Agents that edit content                | Strapi `/mcp`   | `mex_read_field`, `mex_suggest_edits`, `mex_edit_field` |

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

Render the HTML with `headingIds: true` (`renderHtml(value, { headingIds: true })`, or the `?mex=html` output). Each heading then has the `id` that `outline[].anchor` names (`mex-h-<blockId>`), which stays the same when the heading text changes or the page is translated. Agents that cite a section can link to `/articles/my-post#mex-h-h1`. `outline[].slug` is the GitHub-style id that Markdown pipelines produce, if you render the Markdown yourself.

## 6. Decide which bots may crawl

Allowing or blocking AI crawlers is a decision for your `robots.txt` and your CDN, not for the CMS. Magic Editor X does not add or change any crawler rule, and the digest is only available to callers your API token permissions allow.

## Checklist

- [ ] Server-side fetch with a read-only API token; nothing forwarded from the visitor's request.
- [ ] `.md` route or `Accept: text/markdown` negotiation with `Vary: Accept`.
- [ ] `<link rel="alternate" type="text/markdown">` on HTML pages.
- [ ] `/llms.txt` generated from the published entries.
- [ ] JSON-LD merged from `structuredData`, `<` escaped.
- [ ] `headingIds: true` in the HTML renderer.
- [ ] `robots.txt` reflects your crawler policy.
