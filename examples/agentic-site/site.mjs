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
 * `/articles/<slug>.md`, `/articles/<slug>.agent.json`, `/llms.txt`, `/sitemap.xml` and the
 * experimental `/.well-known/mex-agentic.json`. Only GET and HEAD; nothing has side effects.
 */

const SLUG = /^\/articles\/([a-z0-9-]{1,100})(\.md|\.agent\.json)?$/;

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
 * @param {Array<{ slug: string, title: string, summary: string, locale: string, publishedAt: string, updatedAt: string, body: object }>} deps.entries - Articles.
 * @param {string} deps.baseUrl - Public origin, for example `https://www.example.test`.
 * @param {string} [deps.siteName] - Site name.
 * @returns {{ handle: (request: { method?: string, url: string, headers?: Record<string, string|undefined> }) => { status: number, headers: Record<string, string>, body: string }, digestOf: (entry: object) => any }} Site.
 */
export const createSite = ({ agentic, render, entries, baseUrl, siteName = 'Example Harbour' }) => {
  const publisher = { name: siteName, url: baseUrl };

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
          datePublished: entry.publishedAt,
          dateModified: entry.updatedAt,
        },
      },
    });

  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const text = (status, body, type = 'text/plain; charset=utf-8') => ({
    status,
    headers: { 'content-type': type, 'x-content-type-options': 'nosniff' },
    body,
  });

  const page = (title, head, main) =>
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${escape(title)}</title>${head}</head>` +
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
    return {
      status: 200,
      headers,
      body: page(entry.title, links.html + agentic.jsonLdScript(doc.structuredData), main),
    };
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
    if (path === '/.well-known/mex-agentic.json') {
      const manifest = agentic.buildManifest({
        site: { url: baseUrl, name: siteName },
        publisher,
        markdown: '{path}.md',
        agent: '{path}.agent.json',
        llmsTxt: '/llms.txt',
        sitemap: '/sitemap.xml',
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
