/**
 * Reference front end for the Magic Agentic Web (MAW 1.0) helpers.
 *
 * Framework-independent: `createSite(...)` returns a pure `handle(request)` function that maps
 * `{ method, url, headers }` to `{ status, headers, body }`, and `toNodeListener(handle)` adapts it
 * to `node:http`. The Strapi side is simulated from the synthetic fixtures: `digestOf` produces what
 * `GET /api/articles?filters[slug][$eq]=...&mex=digest` returns with `agentic.enabled` on. A real
 * site fetches that response instead (see README.md).
 *
 * Routes: `/` (index), `/articles/<slug>` (HTML, or Markdown / MAW JSON by `Accept`),
 * `/articles/<slug>.md`, `/articles/<slug>.agent.json`, `/llms.txt`, `/sitemap.xml`,
 * `/news-sitemap.xml` (2.29: Google News sitemap of the last 48 hours), the
 * experimental `/.well-known/mex-agentic.json`, and (2.24) the feeds `/feeds/offers.json` and
 * `/feeds/sponsored.json` (what Strapi's `/api/magic-editor-x/agentic/feeds/...` returns) and the
 * publisher-side click routes `/go/offer/<id>` and `/go/sponsored/<campaignId>`, which count a click
 * through `onEvent` (a real site posts it to `/api/magic-editor-x/agentic/events`) and redirect to
 * the offer or campaign URL. Only GET and HEAD; nothing else has side effects.
 *
 * WebMCP (2.28, with the `webmcp` option): every page loads `/assets/webmcp-page.mjs`, which
 * registers `search-articles` and `list-sections` (they call the public `/search.json` and
 * `/sections.json`) and, on an article page, the article tools from the MAW document embedded as
 * `<script type="application/json" id="mex-agentic">` (the document as this reader got it, so a
 * paywalled article only carries its preview). `/sections/<id>` lists the articles of a section.
 */

const SLUG = /^\/articles\/([a-z0-9-]{1,100})(\.md|\.agent\.json)?$/;
const CLICK = /^\/go\/(offer|sponsored)\/([a-z0-9][a-z0-9-]{0,63})$/;
const SECTION = /^\/sections\/([a-z0-9-]{1,60})$/;

/**
 * The page script of the demo: registers the WebMCP tools (2.28) and writes the results to
 * `data-webmcp-*` attributes of `<html>` (the browser test reads them).
 */
const WEBMCP_PAGE_SCRIPT = `import {
  readAgenticDocument,
  registerSiteTools,
  registerWebMcpTools,
  webMcpAvailability,
} from '/assets/webmcp.mjs';

const root = document.documentElement;
root.dataset.webmcp = webMcpAvailability();
const doc = readAgenticDocument('#mex-agentic');
Promise.all([
  registerSiteTools({ search: { url: '/search.json' }, sections: { url: '/sections.json' } }),
  doc ? registerWebMcpTools({ document: doc }) : null,
]).then(([site, article]) => {
  root.dataset.webmcpSite = site.status;
  if (article) root.dataset.webmcpArticle = article.status;
});
`;

/**
 * Escapes text for HTML element content and attribute values.
 * @param {string} text - Text.
 * @returns {string} Escaped text.
 */
const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]
  );

/**
 * Builds the demo site.
 * @param {object} deps - Dependencies.
 * @param {typeof import('magic-editor-x/agentic')} deps.agentic - `magic-editor-x/agentic`.
 * @param {typeof import('magic-editor-x/render')} deps.render - `magic-editor-x/render`.
 * @param {Array<{ slug: string, title: string, summary: string, locale: string, publishedAt: string, updatedAt: string, body: object, authors?: Array<object>, image?: string[] }>} deps.entries - Articles.
 * @param {string} deps.baseUrl - Public origin, for example `https://www.example.test`.
 * @param {string} [deps.siteName] - Site name.
 * @param {Array<object>} [deps.offers] - Offer definitions (as `paywall.offers`).
 * @param {(event: { type: 'offer_click'|'sponsored_click', offer?: string, campaign?: string }) => void} [deps.onEvent] - Click counter (2.24).
 * @param {() => number} [deps.now] - Clock (tests).
 * @param {Array<{ id: string, name: string, description?: string }>} [deps.sections] - Sections (2.28).
 * @param {{ script: string }} [deps.webmcp] - 2.28: the source of `magic-editor-x/webmcp`, served
 *   as `/assets/webmcp.mjs`; turns the WebMCP tools on.
 * @returns {{ handle: (request: { method?: string, url: string, headers?: Record<string, string|undefined> }) => { status: number, headers: Record<string, string>, body: string }, digestOf: (entry: object) => any }} Site.
 */
export const createSite = ({
  agentic,
  render,
  entries,
  baseUrl,
  siteName = 'Example Harbour',
  offers = [],
  onEvent = () => {},
  now = Date.now,
  sections = [],
  webmcp = null,
}) => {
  const publisher = { name: siteName, url: baseUrl };
  const urls = { baseUrl, allowHttpLocalhost: false, hosts: [] };

  /** What Strapi's `?mex=digest` returns for the body with `agentic.enabled` on. */
  const digestOf = (entry) =>
    render.renderDigest(entry.body, {
      agentic: {
        baseUrl,
        document: {
          id: entry.slug,
          canonicalUrl: `/articles/${entry.slug}`,
          contentType: 'article',
          locale: entry.locale,
          title: entry.title,
          description: entry.summary,
          publisher,
          // 2.29: authors (a person and a news agency) and representative images, when known.
          ...(entry.authors ? { authors: entry.authors } : {}),
          ...(entry.image ? { image: entry.image } : {}),
          datePublished: entry.publishedAt,
          dateModified: entry.updatedAt,
        },
        now: now(),
      },
      now: now(),
    });

  /** 2.24: what the offer feed returns: available offers in their MAW form. */
  const offerItems = () =>
    offers
      .map((input) => agentic.cleanOfferDefinition(input).offer)
      .map((definition) => agentic.publicOffer(definition, { now: now() }))
      .filter(Boolean)
      .map((offer) => agentic.agenticOffer(offer, urls));

  /** 2.24: what the sponsored feed returns: active sponsored blocks with their source page. */
  const sponsoredItems = () =>
    entries.flatMap((entry) => {
      const doc = digestOf(entry).agentic;
      return doc.blocks
        .filter((block) => block.type === 'sponsoredContent')
        .map((block) => ({
          ...block,
          source: {
            contentType: 'article',
            id: entry.slug,
            locale: entry.locale,
            url: doc.canonicalUrl,
            field: 'body',
          },
        }));
    });

  const feed = (type, disclosure, items) => ({
    schemaVersion: '1.0',
    type,
    spec: {
      name: 'Magic Agentic Web',
      url: 'https://schero94.github.io/Magic-Editor-X/maw/1.0/',
      status: 'experimental',
    },
    generatedAt: new Date(now()).toISOString(),
    disclosure,
    page: { number: 1, size: 100, total: items.length, pages: 1 },
    items: items.slice(0, 100),
  });

  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const text = (status, body, type = 'text/plain; charset=utf-8') => ({
    status,
    headers: { 'content-type': type, 'x-content-type-options': 'nosniff' },
    body,
  });

  const tools =
    webmcp && typeof webmcp.script === 'string'
      ? '<script type="module" src="/assets/webmcp-page.mjs"></script>'
      : '';
  const page = (title, head, main) =>
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title>${head}${tools}</head>` +
    `<body><header><a href="/">${escape(siteName)}</a></header><main>${main}</main></body></html>\n`;

  const article = (entry, wanted) => {
    const digest = digestOf(entry);
    const doc = digest.agentic;
    const gated = doc.access.status !== 'open';
    const path = `/articles/${entry.slug}`;
    const links = agentic.alternateLinks({
      canonicalUrl: `${baseUrl}${path}`,
      markdownUrl: `${path}.md`,
      agentUrl: `${path}.agent.json`,
      title: entry.title,
    });
    const headers = agentic.agenticHeaders({
      representation: wanted,
      gated,
      approxTokens: digest.stats.approxTokens,
      link: links.header,
    });
    if (wanted === 'markdown') return { status: 200, headers, body: digest.markdown };
    if (wanted === 'agent') return { status: 200, headers, body: `${JSON.stringify(doc, null, 2)}\n` };
    const main = `<article><h1>${escape(entry.title)}</h1>${render.renderHtml(entry.body)}</article>`;
    // 2.28: the MAW document as this reader got it, for the WebMCP article tools.
    const embedded = tools
      ? `<script type="application/json" id="mex-agentic">${agentic.serializeJsonLd(doc)}</script>`
      : '';
    return {
      status: 200,
      headers,
      body: page(entry.title, links.html + agentic.jsonLdScript(doc.structuredData) + embedded, main),
    };
  };

  /** 2.28: what a public search endpoint of the site returns (site-relative links). */
  const search = (query, limit) => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    const sectionName = (id) => (sections.find((item) => item.id === id) || {}).name;
    return entries
      .filter((entry) => {
        const haystack = `${entry.title} ${entry.summary}`.toLowerCase();
        return words.length && words.every((word) => haystack.includes(word));
      })
      .slice(0, limit)
      .map((entry) => ({
        title: entry.title,
        url: `/articles/${entry.slug}`,
        summary: entry.summary,
        ...(sectionName(entry.section) ? { section: sectionName(entry.section) } : {}),
        datePublished: entry.publishedAt,
      }));
  };

  const handle = (request) => {
    const method = (request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      const answer = text(405, 'Method not allowed\n');
      answer.headers.allow = 'GET, HEAD';
      return answer;
    }
    let path;
    try {
      path = new URL(request.url, 'http://localhost').pathname;
    } catch {
      return text(400, 'Bad request\n');
    }
    const accept = request.headers && request.headers.accept;
    const json = (body, maxAge = 300) => ({
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': `public, max-age=${maxAge}`,
        'x-content-type-options': 'nosniff',
      },
      body: `${JSON.stringify(body, null, 2)}\n`,
    });
    if (tools && path === '/assets/webmcp.mjs')
      return { ...text(200, webmcp.script, 'text/javascript; charset=utf-8') };
    if (tools && path === '/assets/webmcp-page.mjs')
      return { ...text(200, WEBMCP_PAGE_SCRIPT, 'text/javascript; charset=utf-8') };
    if (tools && path === '/search.json') {
      const params = new URL(request.url, 'http://localhost').searchParams;
      const query = (params.get('q') || '').slice(0, 200);
      const limit = Math.min(10, Math.max(1, Number.parseInt(params.get('limit') || '5', 10) || 5));
      return json({ items: search(query, limit) }, 60);
    }
    if (tools && path === '/sections.json')
      return json({
        items: sections.map((item) => ({
          name: item.name,
          url: `/sections/${item.id}`,
          ...(item.description ? { description: item.description } : {}),
        })),
      });
    const section = tools && SECTION.exec(path);
    if (section) {
      const found = sections.find((item) => item.id === section[1]);
      if (!found) return text(404, 'Not found\n');
      const list = entries
        .filter((entry) => entry.section === found.id)
        .map((entry) => `<li><a href="/articles/${escape(entry.slug)}">${escape(entry.title)}</a></li>`)
        .join('');
      return text(
        200,
        page(found.name, '', `<h1>${escape(found.name)}</h1><ul>${list}</ul>`),
        'text/html; charset=utf-8'
      );
    }
    if (path === '/feeds/offers.json')
      return json(
        feed('offerFeed', 'Offers of this site; prices and terms as shown on the linked pages.', offerItems())
      );
    if (path === '/feeds/sponsored.json')
      return json(feed('sponsoredFeed', 'Every item is a paid placement (advertising).', sponsoredItems()));
    const click = CLICK.exec(path);
    if (click) {
      // Only known offers and active campaigns redirect: never an open redirect.
      const target =
        click[1] === 'offer'
          ? offerItems().find((offer) => offer.id === click[2])
          : sponsoredItems().find((item) => item.sponsorship.campaignId === click[2]);
      if (!target || !target.url) return text(404, 'Not found\n');
      if (method === 'GET')
        onEvent(
          click[1] === 'offer'
            ? { type: 'offer_click', offer: click[2] }
            : { type: 'sponsored_click', campaign: click[2] }
        );
      return {
        status: 302,
        headers: { location: target.url, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
        body: '',
      };
    }
    if (path === '/') {
      const list = entries
        .map((entry) => `<li><a href="/articles/${escape(entry.slug)}">${escape(entry.title)}</a></li>`)
        .join('');
      return {
        ...text(
          200,
          page(siteName, '', `<h1>${escape(siteName)}</h1><ul>${list}</ul>`),
          'text/html; charset=utf-8'
        ),
      };
    }
    if (path === '/llms.txt')
      return text(
        200,
        agentic.buildLlmsTxt({
          title: siteName,
          summary: 'Synthetic demo articles about an example harbour.',
          baseUrl,
          sections: [
            {
              title: 'Articles',
              links: entries.map((entry) => ({
                title: entry.title,
                url: `/articles/${entry.slug}.md`,
                description: entry.summary,
              })),
            },
          ],
        })
      );
    if (path === '/sitemap.xml')
      return text(
        200,
        agentic.buildSitemap(
          entries.map((entry) => ({
            url: `/articles/${entry.slug}`,
            lastModified: entry.updatedAt.slice(0, 10),
          })),
          { baseUrl }
        ),
        'application/xml; charset=utf-8'
      );
    // 2.29: Google News sitemap: only articles first published in the last 48 hours.
    if (path === '/news-sitemap.xml')
      return text(
        200,
        agentic.buildNewsSitemap(
          entries.map((entry) => ({
            url: `/articles/${entry.slug}`,
            title: entry.title,
            datePublished: entry.publishedAt,
            lastModified: entry.updatedAt,
            language: entry.locale,
          })),
          { publication: { name: siteName, language: 'en' }, baseUrl, now: now() }
        ),
        'application/xml; charset=utf-8'
      );
    if (path === '/.well-known/mex-agentic.json') {
      const manifest = agentic.buildManifest({
        site: { url: baseUrl, name: siteName },
        publisher,
        markdown: '{path}.md',
        agent: '{path}.agent.json',
        llmsTxt: '/llms.txt',
        sitemap: '/sitemap.xml',
        feeds: { offers: '/feeds/offers.json', sponsored: '/feeds/sponsored.json' },
        policies: { advertising: '/advertising' },
        disclosure: 'Sponsored content is marked as advertising.',
      });
      return text(200, `${JSON.stringify(manifest, null, 2)}\n`, 'application/json; charset=utf-8');
    }
    const match = SLUG.exec(path);
    const entry = match && bySlug.get(match[1]);
    if (!entry) return text(404, 'Not found\n');
    const wanted =
      match[2] === '.md'
        ? 'markdown'
        : match[2] === '.agent.json'
          ? 'agent'
          : agentic.negotiateRepresentation(accept);
    return article(entry, wanted);
  };

  return { handle, digestOf };
};

/**
 * Adapts `handle` to a `node:http` request listener.
 * @param {(request: object) => { status: number, headers: Record<string, string>, body: string }} handle - Handler.
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} Listener.
 */
export const toNodeListener = (handle) => (req, res) => {
  const answer = handle({ method: req.method, url: req.url || '/', headers: req.headers });
  res.writeHead(answer.status, answer.headers);
  res.end(req.method === 'HEAD' ? undefined : answer.body);
};
