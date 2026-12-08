/**
 * Discovery helpers of the agentic layer (MAW 1.0) for the public front end: content
 * negotiation, alternate links (HTML `<link>` elements and the HTTP `Link` header), JSON-LD
 * script elements, `llms.txt`, sitemaps, response headers and the site manifest.
 *
 * They use only the standard Fetch API types (strings in, strings and plain objects out), so
 * they fit Next.js route handlers, Nuxt/Nitro server routes, Astro endpoints, edge functions and
 * plain Node servers. Nothing here fetches, redirects or touches `robots.txt`: discovery
 * conventions (`llms.txt`, Markdown alternates, `/.well-known/mex-agentic.json`) are offered as
 * experimental, and the most important facts stay in the public HTML.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { escapeHtml } from '../render/nodes.mjs';
import { escapeMarkdown } from '../render/markdown.mjs';
import { cleanActionUrl, cleanBaseUrl } from './urls.mjs';
import { clipText } from './mapping.mjs';
import { MAW_VERSION, MAW_NAME, MAW_SPEC_URL, MAW_MEDIA_TYPE, WELL_KNOWN_PATH } from './constants.mjs';

/** Media types per representation. */
export const REPRESENTATION_TYPES = Object.freeze({
  html: 'text/html',
  markdown: 'text/markdown',
  agent: 'application/json',
});

/** Media ranges that select each representation in `Accept`. */
const ACCEPT_MAP = Object.freeze({
  'text/html': 'html',
  'application/xhtml+xml': 'html',
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  [MAW_MEDIA_TYPE]: 'agent',
  'application/json': 'agent',
});

/** Server preference when `Accept` ranks representations equally. */
const PREFERENCE = ['html', 'markdown', 'agent'];

/**
 * Parses an `Accept` header into `{ type, q }` entries (RFC 9110, section 12.5.1). Bounded: at
 * most 4096 characters and 64 entries are read; invalid entries are skipped.
 * @param {unknown} header - Header value.
 * @returns {Array<{ type: string, q: number }>} Entries.
 */
export const parseAccept = (header) => {
  if (typeof header !== 'string' || !header) return [];
  return header
    .slice(0, 4096)
    .split(',')
    .slice(0, 64)
    .map((part) => {
      const [range, ...params] = part.trim().split(';');
      const type = range.trim().toLowerCase();
      if (!/^(?:\*|[a-z0-9!#$&^_.+-]+)\/(?:\*|[a-z0-9!#$&^_.+-]+)$/.test(type)) return null;
      let q = 1;
      for (const param of params) {
        const match = /^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/i.exec(param);
        if (match) q = Number(match[1]);
      }
      return { type, q };
    })
    .filter(Boolean);
};

/**
 * Picks the representation of a page for a request's `Accept` header: `html` for browsers and
 * anything that accepts HTML at least as much as the others, `markdown` for `text/markdown`,
 * `agent` for the MAW media type or `application/json`. Weights (`q`) are respected; a missing or
 * unreadable header gives `html`.
 * @param {unknown} accept - `Accept` header.
 * @param {{ available?: Array<'html'|'markdown'|'agent'> }} [options] - Representations the route offers.
 * @returns {'html'|'markdown'|'agent'} Representation.
 */
export const negotiateRepresentation = (accept, options = {}) => {
  const available = (Array.isArray(options.available) ? options.available : PREFERENCE).filter((name) =>
    PREFERENCE.includes(name)
  );
  if (!available.length || !available.includes('html')) available.unshift('html');
  const entries = parseAccept(accept);
  if (!entries.length) return 'html';
  // q of the most specific matching range: exact type, then `text/*`, then `*/*`. Wildcards select
  // only HTML, so a browser's `*/*` never gets Markdown or JSON.
  const qFor = (name) => {
    let best = null;
    for (const entry of entries) {
      let level = -1;
      if (ACCEPT_MAP[entry.type] === name) level = 2;
      else if (name === 'html' && entry.type === 'text/*') level = 1;
      else if (name === 'html' && entry.type === '*/*') level = 0;
      if (level < 0) continue;
      if (!best || level > best.level || (level === best.level && entry.q > best.q))
        best = { level, q: entry.q };
    }
    return best ? best.q : 0;
  };
  let choice = 'html';
  let top = qFor('html');
  for (const name of PREFERENCE) {
    if (!available.includes(name)) continue;
    const q = qFor(name);
    if (q > top) {
      top = q;
      choice = name;
    }
  }
  return top > 0 ? choice : 'html';
};

/**
 * Absolute or site-relative URL for a link element or header, or ''.
 * @param {unknown} url - Candidate.
 * @param {string} baseUrl - Clean base URL ('' keeps site-relative paths relative).
 * @param {boolean} allowHttpLocalhost - Development switch.
 * @returns {string} URL.
 */
const linkTarget = (url, baseUrl, allowHttpLocalhost) => {
  if (typeof url !== 'string') return '';
  const text = url.trim();
  if (!baseUrl && /^\/(?!\/)[^\s<>"\\]{0,2047}$/.test(text)) return text;
  return cleanActionUrl(text, { baseUrl, allowHttpLocalhost });
};

/**
 * Alternate representations of one page as HTML `<link>` elements and an HTTP `Link` header
 * value (RFC 8288). Unknown or unsafe URLs are left out.
 * @param {{ canonicalUrl?: string, markdownUrl?: string, agentUrl?: string, title?: string, baseUrl?: string, allowHttpLocalhost?: boolean }} input - URLs (absolute https or site-relative `/path`).
 * @returns {{ links: Array<{ rel: string, type?: string, href: string, title?: string }>, html: string, header: string }} Links.
 */
export const alternateLinks = (input = {}) => {
  const allow = input.allowHttpLocalhost === true;
  const baseUrl = cleanBaseUrl(input.baseUrl, { allowHttpLocalhost: allow });
  const title = clipText(input.title || '', 200);
  const links = [];
  const canonical = linkTarget(input.canonicalUrl, baseUrl, allow);
  if (canonical) links.push({ rel: 'canonical', href: canonical });
  const markdown = linkTarget(input.markdownUrl, baseUrl, allow);
  if (markdown)
    links.push({ rel: 'alternate', type: 'text/markdown', href: markdown, ...(title ? { title } : {}) });
  const agent = linkTarget(input.agentUrl, baseUrl, allow);
  if (agent)
    links.push({
      rel: 'alternate',
      type: 'application/json',
      href: agent,
      title: `${MAW_NAME} ${MAW_VERSION}`,
    });
  const html = links
    .map(
      (link) =>
        `<link rel="${link.rel}"${link.type ? ` type="${escapeHtml(link.type)}"` : ''} href="${escapeHtml(link.href)}"${
          link.title ? ` title="${escapeHtml(link.title)}"` : ''
        }>`
    )
    .join('\n');
  const header = links
    .map(
      (link) =>
        `<${link.href}>; rel="${link.rel}"${link.type ? `; type="${link.type}"` : ''}${
          link.title ? `; title="${link.title.replace(/["\\]/g, '').replace(/[^\x20-\x7e]/g, '')}"` : ''
        }`
    )
    .join(', ');
  return { links, html, header };
};

/**
 * JSON for an inline `<script type="application/ld+json">`: `<`, `>`, `&` and the line
 * separators U+2028/U+2029 are escaped, so text from the content can never close the element.
 * @param {unknown} value - JSON-LD node or list.
 * @returns {string} Safe JSON text.
 */
export const serializeJsonLd = (value) =>
  JSON.stringify(value === undefined ? null : value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

/**
 * A complete `<script type="application/ld+json">` element (one per node list).
 * @param {unknown} value - JSON-LD node or list of nodes.
 * @returns {string} HTML, or '' for an empty list.
 */
export const jsonLdScript = (value) => {
  if (value === null || value === undefined || (Array.isArray(value) && !value.length)) return '';
  return `<script type="application/ld+json">${serializeJsonLd(value)}</script>`;
};

/**
 * Builds an `llms.txt` index (https://llmstxt.org/: a title, a one-line summary and link lists).
 * Titles and descriptions are escaped Markdown; links pass the URL rules.
 * @param {{ title: string, summary?: string, details?: string, sections?: Array<{ title: string, links: Array<{ title: string, url: string, description?: string }> }>, baseUrl?: string, allowHttpLocalhost?: boolean }} input - Index.
 * @returns {string} Markdown.
 */
export const buildLlmsTxt = (input = {}) => {
  const allow = input.allowHttpLocalhost === true;
  const baseUrl = cleanBaseUrl(input.baseUrl, { allowHttpLocalhost: allow });
  const oneLine = (text, max) => escapeMarkdown(clipText(String(text || '').replace(/\s+/g, ' '), max));
  const parts = [`# ${oneLine(input.title || 'Site', 200)}`];
  if (input.summary) parts.push(`> ${oneLine(input.summary, 500)}`);
  if (input.details) parts.push(escapeMarkdown(clipText(input.details, 4000)));
  for (const section of Array.isArray(input.sections) ? input.sections.slice(0, 50) : []) {
    const items = (Array.isArray(section.links) ? section.links : [])
      .slice(0, 10000)
      .map((link) => {
        const url = cleanActionUrl(link.url, { baseUrl, allowHttpLocalhost: allow });
        if (!url) return null;
        const description = link.description ? `: ${oneLine(link.description, 300)}` : '';
        return `- [${oneLine(link.title || url, 200)}](${url.replace(/[ ()<>]/g, encodeURIComponent)})${description}`;
      })
      .filter(Boolean);
    if (items.length) parts.push(`## ${oneLine(section.title || 'Pages', 200)}`, items.join('\n'));
  }
  return `${parts.join('\n\n')}\n`;
};

/** XML text escape. */
const xml = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * Builds a sitemap (https://www.sitemaps.org/protocol.html) with optional language alternates
 * (`xhtml:link rel="alternate" hreflang`). At most 50,000 URLs; invalid entries are skipped.
 * @param {Array<{ url: string, lastModified?: string|Date, alternates?: Array<{ hreflang: string, url: string }> }>} entries - Pages.
 * @param {{ baseUrl?: string, allowHttpLocalhost?: boolean }} [options] - URL rules.
 * @returns {string} XML.
 */
export const buildSitemap = (entries, options = {}) => {
  const allow = options.allowHttpLocalhost === true;
  const baseUrl = cleanBaseUrl(options.baseUrl, { allowHttpLocalhost: allow });
  const rules = { baseUrl, allowHttpLocalhost: allow };
  const rows = (Array.isArray(entries) ? entries : []).slice(0, 50000).map((entry) => {
    const loc = cleanActionUrl(entry && entry.url, rules);
    if (!loc) return '';
    const date = entry.lastModified instanceof Date ? entry.lastModified.toISOString() : entry.lastModified;
    const lastmod =
      typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) ? `<lastmod>${xml(date)}</lastmod>` : '';
    const alternates = (Array.isArray(entry.alternates) ? entry.alternates : [])
      .slice(0, 100)
      .map((alt) => {
        const href = cleanActionUrl(alt && alt.url, rules);
        const lang =
          alt &&
          typeof alt.hreflang === 'string' &&
          /^(?:x-default|[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3})$/.test(alt.hreflang);
        return href && lang
          ? `<xhtml:link rel="alternate" hreflang="${xml(alt.hreflang)}" href="${xml(href)}"/>`
          : '';
      })
      .join('');
    return `<url><loc>${xml(loc)}</loc>${lastmod}${alternates}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${rows
    .filter(Boolean)
    .join('\n')}\n</urlset>\n`;
};

/**
 * Response headers of one representation of a page. Gated pages (paywall) vary by the reader and
 * are never stored by shared caches; public pages vary by `Accept` when the same URL negotiates.
 * @param {{ representation?: 'html'|'markdown'|'agent'|'manifest'|'feed', gated?: boolean, negotiated?: boolean, maxAge?: number, approxTokens?: number, link?: string }} [input] - Response facts.
 * @returns {Record<string, string>} Headers.
 */
export const agenticHeaders = (input = {}) => {
  const representation = input.representation || 'html';
  const type =
    representation === 'markdown'
      ? 'text/markdown; charset=utf-8'
      : representation === 'html'
        ? 'text/html; charset=utf-8'
        : 'application/json; charset=utf-8';
  const vary = [];
  if (input.negotiated !== false && ['html', 'markdown', 'agent'].includes(representation))
    vary.push('Accept');
  if (input.gated) vary.push('Authorization', 'Cookie');
  const maxAge =
    Number.isInteger(input.maxAge) && input.maxAge >= 0 && input.maxAge <= 86400 ? input.maxAge : 300;
  const headers = {
    'content-type': type,
    'cache-control': input.gated ? 'private, no-cache' : `public, max-age=${maxAge}`,
    'x-content-type-options': 'nosniff',
  };
  if (vary.length) headers.vary = vary.join(', ');
  if (representation === 'markdown' && Number.isInteger(input.approxTokens) && input.approxTokens >= 0)
    headers['x-markdown-tokens'] = String(input.approxTokens);
  if (typeof input.link === 'string' && input.link && !/[\r\n]/.test(input.link)) headers.link = input.link;
  return headers;
};

/**
 * Builds the site manifest for `/.well-known/mex-agentic.json` (an experimental MEX discovery
 * convention, not a standard; no assistant is known to read it). It lists only public
 * representations and feeds; it never carries secrets, instructions or prompts.
 * @param {{ site: { url: string, name?: string }, publisher?: { name: string, url?: string }, markdown?: string, agent?: string, llmsTxt?: string, sitemap?: string, feeds?: { content?: string, offers?: string, sponsored?: string }, policies?: { advertising?: string, contact?: string, terms?: string }, disclosure?: string, allowHttpLocalhost?: boolean }} input -
 *   `markdown`/`agent` are URL templates with `{path}` (for example `{path}.md`).
 * @returns {object|null} Manifest, or null without a valid site URL.
 */
export const buildManifest = (input = {}) => {
  const allow = input.allowHttpLocalhost === true;
  const siteUrl = cleanBaseUrl(input.site && input.site.url, { allowHttpLocalhost: allow });
  if (!siteUrl) return null;
  const rules = { baseUrl: siteUrl, allowHttpLocalhost: allow };
  const template = (value) =>
    typeof value === 'string' && /^\/?[A-Za-z0-9._~\-/{}]{0,200}$/.test(value) && value.includes('{path}')
      ? value
      : '';
  const representations = [
    { format: 'html', mediaType: 'text/html', description: 'Public pages (canonical).' },
  ];
  const markdown = template(input.markdown);
  if (markdown)
    representations.push({
      format: 'markdown',
      mediaType: 'text/markdown',
      urlTemplate: markdown,
      description: 'Markdown version of each page.',
    });
  const agent = template(input.agent);
  if (agent)
    representations.push({
      format: 'agent',
      mediaType: 'application/json',
      urlTemplate: agent,
      description: `${MAW_NAME} ${MAW_VERSION} JSON of each page.`,
    });
  const llms = cleanActionUrl(input.llmsTxt, rules);
  if (llms) representations.push({ format: 'llms-txt', mediaType: 'text/markdown', url: llms });
  const sitemap = cleanActionUrl(input.sitemap, rules);
  if (sitemap) representations.push({ format: 'sitemap', mediaType: 'application/xml', url: sitemap });
  const pick = (source, keys) => {
    const out = {};
    for (const key of keys) {
      const url = cleanActionUrl(source && source[key], rules);
      if (url) out[key] = url;
    }
    return out;
  };
  const feeds = pick(input.feeds, ['content', 'offers', 'sponsored']);
  const policies = pick(input.policies, ['advertising', 'contact', 'terms']);
  const name = clipText((input.site && input.site.name) || '', 300);
  const publisherName = clipText((input.publisher && input.publisher.name) || '', 300);
  const publisherUrl = cleanActionUrl(input.publisher && input.publisher.url, rules);
  const disclosure = clipText(input.disclosure || '', 500);
  return {
    schemaVersion: MAW_VERSION,
    type: 'manifest',
    spec: { name: MAW_NAME, url: MAW_SPEC_URL, status: 'experimental' },
    site: { url: siteUrl, ...(name ? { name } : {}) },
    publisher: publisherName ? { name: publisherName, ...(publisherUrl ? { url: publisherUrl } : {}) } : null,
    representations,
    ...(Object.keys(feeds).length ? { feeds } : {}),
    ...(Object.keys(policies).length ? { policies } : {}),
    ...(disclosure ? { disclosure } : {}),
  };
};

export { WELL_KNOWN_PATH };
