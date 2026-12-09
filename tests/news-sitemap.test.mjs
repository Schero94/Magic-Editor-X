// 2.29: Google News sitemap (`buildNewsSitemap`, `newsSitemapPageCount`) and the Article / NewsArticle
// JSON-LD properties Google recommends (headline, image, datePublished, dateModified, author with
// name and url, publisher), filled only from the identity input. Synthetic data only.
// Sources (checked 2026-12-09): https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap
// (last updated 2025-12-10) and https://developers.google.com/search/docs/appearance/structured-data/article
// (last updated 2026-09-08).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { JSDOM } from 'jsdom';
import * as agentic from '../shared/agentic/index.mjs';
import * as render from '../shared/render/index.mjs';
import { createSite } from '../examples/agentic-site/site.mjs';

const {
  buildNewsSitemap,
  newsSitemapPageCount,
  NEWS_SITEMAP_NAMESPACE,
  NEWS_SITEMAP_MAX_URLS,
  NEWS_SITEMAP_MAX_AGE_HOURS,
  renderAgentic,
  cleanDocumentInfo,
  validateAgentic,
} = agentic;

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://www.example.test';
const NOW = '2026-12-09T12:00:00Z';
const HOUR = 60 * 60 * 1000;
const at = (hoursAgo) => new Date(Date.parse(NOW) - hoursAgo * HOUR).toISOString();
const publication = { name: 'The Example Times', language: 'en' };
const news = (entries, options = {}) =>
  buildNewsSitemap(entries, { publication, baseUrl: BASE, now: NOW, ...options });

/** Parses XML strictly (jsdom uses a conforming XML parser) and fails on any parse error. */
const parseXml = (text) => {
  const { DOMParser } = new JSDOM('').window;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  assert.equal(doc.getElementsByTagName('parsererror').length, 0, `not well-formed:\n${text}`);
  return doc;
};
const locs = (xml) => [...xml.matchAll(/<loc>([^<]*)<\/loc>/g)].map((match) => match[1]);

test('the sitemap has the shape of Google’s example: one news:news with the required tags per URL', () => {
  const xml = news([
    { url: '/business/article55', title: 'Companies A, B in Merger Talks', datePublished: at(3) },
  ]);
  assert.equal(
    xml,
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="${NEWS_SITEMAP_NAMESPACE}">\n` +
      `<url><loc>${BASE}/business/article55</loc><news:news><news:publication>` +
      '<news:name>The Example Times</news:name><news:language>en</news:language></news:publication>' +
      `<news:publication_date>${at(3)}</news:publication_date>` +
      '<news:title>Companies A, B in Merger Talks</news:title></news:news></url>\n</urlset>\n'
  );
  assert.equal(NEWS_SITEMAP_NAMESPACE, 'http://www.google.com/schemas/sitemap-news/0.9');
  const doc = parseXml(xml);
  const ns = NEWS_SITEMAP_NAMESPACE;
  assert.equal(doc.getElementsByTagNameNS(ns, 'news').length, 1);
  assert.equal(doc.getElementsByTagNameNS(ns, 'publication').length, 1);
  for (const tag of ['name', 'language', 'publication_date', 'title'])
    assert.equal(doc.getElementsByTagNameNS(ns, tag).length, 1, tag);
});

test('only articles first published in the last 48 hours, newest first, one entry per URL', () => {
  assert.equal(NEWS_SITEMAP_MAX_AGE_HOURS, 48);
  const xml = news([
    { url: '/a', title: 'Two hours', datePublished: at(2) },
    { url: '/b', title: 'Too old', datePublished: at(49) },
    { url: '/c', title: 'Almost two days', datePublished: at(47.9) },
    { url: '/d', title: 'Scheduled', datePublished: at(-1) },
    { url: '/e', title: 'Five minutes ahead (clock skew)', datePublished: at(-5 / 60) },
    { url: '/a', title: 'Same URL, older', datePublished: at(10) },
    { url: '/f', title: 'Date only, counts from midnight UTC', datePublished: '2026-12-08' },
    { url: '/g', title: 'Date only, three days ago', datePublished: '2026-12-06' },
  ]);
  assert.deepEqual(locs(xml), [`${BASE}/e`, `${BASE}/a`, `${BASE}/f`, `${BASE}/c`]);
  assert.match(xml, /<news:title>Two hours<\/news:title>/);
  assert.doesNotMatch(xml, /Same URL, older|Too old|Scheduled|three days ago/);
  // The empty sitemap is valid (Google: an empty news sitemap causes no problems).
  const empty = news([{ url: '/b', title: 'Too old', datePublished: at(72) }]);
  assert.equal(
    empty,
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="${NEWS_SITEMAP_NAMESPACE}">\n</urlset>\n`
  );
  parseXml(empty);
});

test('publication dates: the four W3C forms Google accepts, Date objects, and nothing else', () => {
  const ok = [
    '2026-12-09',
    '2026-12-09T08:20+01:00',
    '2026-12-09T08:20:30+01:00',
    '2026-12-09T08:20:30.45+01:00',
    '2026-12-09T07:20:30Z',
  ];
  const bad = [
    '2026-12-09T08:20', // time without a time zone
    '2026-12-09T08:20:30', // time without a time zone
    '2026-02-30', // not a calendar date
    '2026-12-09T24:00Z',
    '09.12.2026',
    'yesterday',
    20261209,
    null,
  ];
  const entries = [...ok, ...bad].map((datePublished, index) => ({
    url: `/n${index}`,
    title: `N${index}`,
    datePublished,
  }));
  const xml = news(entries, { now: '2026-12-09T12:00:00Z' });
  const dates = [...xml.matchAll(/<news:publication_date>([^<]*)</g)].map((match) => match[1]);
  assert.deepEqual(dates.sort(), [...ok].sort());
  const fromDate = news([{ url: '/d', title: 'D', datePublished: new Date(at(1)) }]);
  assert.match(fromDate, new RegExp(`<news:publication_date>${at(1)}</news:publication_date>`));
  assert.equal(locs(news([{ url: '/x', title: 'X', datePublished: new Date('invalid') }])).length, 0);
});

test('at most 1,000 articles per sitemap; further pages and the page count', () => {
  assert.equal(NEWS_SITEMAP_MAX_URLS, 1000);
  const entries = Array.from({ length: 2345 }, (_, index) => ({
    url: `/news/${index}`,
    title: `Article ${index}`,
    datePublished: new Date(Date.parse(NOW) - index * 1000).toISOString(),
  }));
  const options = { publication, baseUrl: BASE, now: NOW };
  assert.equal(newsSitemapPageCount(entries, options), 3);
  const first = locs(buildNewsSitemap(entries, options));
  const second = locs(buildNewsSitemap(entries, { ...options, page: 2 }));
  const third = locs(buildNewsSitemap(entries, { ...options, page: 3 }));
  assert.equal(first.length, 1000);
  assert.equal(second.length, 1000);
  assert.equal(third.length, 345);
  assert.equal(first[0], `${BASE}/news/0`);
  assert.equal(second[0], `${BASE}/news/1000`);
  assert.equal(new Set([...first, ...second, ...third]).size, 2345);
  assert.equal(locs(buildNewsSitemap(entries, { ...options, page: 4 })).length, 0);
  assert.deepEqual(locs(buildNewsSitemap(entries, { ...options, page: 0 })), first);
  assert.equal(newsSitemapPageCount([], options), 1);
});

test('language: ISO 639 codes, BCP 47 locales and Google’s Chinese exceptions; unknown languages are skipped', () => {
  const cases = {
    en: 'en',
    'de-DE': 'de',
    pt_BR: 'pt',
    fil: 'fil',
    'zh-cn': 'zh-cn',
    'zh-Hans': 'zh-cn',
    'zh-Hans-SG': 'zh-cn',
    'zh-SG': 'zh-cn',
    'zh-TW': 'zh-tw',
    'zh-Hant-HK': 'zh-tw',
    'zh-HK': 'zh-tw',
  };
  for (const [input, expected] of Object.entries(cases)) {
    const xml = news([{ url: '/a', title: 'A', datePublished: at(1), language: input }]);
    assert.match(xml, new RegExp(`<news:language>${expected}</news:language>`), input);
  }
  for (const input of ['zh', 'english', 'e', 'de--DE', '', 42])
    assert.equal(
      locs(news([{ url: '/a', title: 'A', datePublished: at(1), language: input }])).length,
      0,
      String(input)
    );
  // Without a publication language every entry needs its own.
  const mixed = buildNewsSitemap(
    [
      { url: '/de', title: 'Deutsch', datePublished: at(1), language: 'de' },
      { url: '/none', title: 'No language', datePublished: at(1) },
    ],
    { publication: { name: 'Example' }, baseUrl: BASE, now: NOW }
  );
  assert.deepEqual(locs(mixed), [`${BASE}/de`]);
});

test('the publication name is required and written without anything in parentheses', () => {
  assert.throws(() => buildNewsSitemap([], {}), TypeError);
  assert.throws(() => buildNewsSitemap([], { publication: { name: '  ', language: 'en' } }), TypeError);
  assert.throws(() => buildNewsSitemap([], { publication: { name: '(Berlin)', language: 'en' } }), TypeError);
  assert.throws(() => newsSitemapPageCount([], { publication: {} }), TypeError);
  const xml = news([{ url: '/a', title: 'A', datePublished: at(1) }], {
    publication: { name: 'The Example Times (Berlin) & Co', language: 'en' },
  });
  assert.match(xml, /<news:name>The Example Times &amp; Co<\/news:name>/);
});

test('titles and URLs are escaped, cleaned and checked by the URL rules of the agentic layer', () => {
  const xml = news([
    { url: '/q?a=1&b=2', title: 'Tom & Jerry <b>"quoted"</b> \'it\'', datePublished: at(1) },
    { url: '/c', title: `Control\u0001 and lone \ud800 surrogate, kept \u{1F600}`, datePublished: at(2) },
    { url: '/long', title: 'x'.repeat(400), datePublished: at(3) },
    { url: '/empty', title: '   ', datePublished: at(1) },
    { url: 'javascript:alert(1)', title: 'Script', datePublished: at(1) },
    { url: 'http://www.example.test/plain', title: 'Plain http', datePublished: at(1) },
    { url: '//evil.example.test/x', title: 'Protocol-relative', datePublished: at(1) },
    { url: 'https://user:pw@www.example.test/x', title: 'Credentials', datePublished: at(1) },
    null,
    'not an object',
  ]);
  const doc = parseXml(xml);
  assert.deepEqual(locs(xml), [`${BASE}/q?a=1&amp;b=2`, `${BASE}/c`, `${BASE}/long`]);
  const titles = [...doc.getElementsByTagNameNS(NEWS_SITEMAP_NAMESPACE, 'title')].map(
    (node) => node.textContent
  );
  assert.equal(titles[0], 'Tom & Jerry <b>"quoted"</b> \'it\'');
  assert.equal(titles[1], 'Control and lone surrogate, kept \u{1F600}');
  assert.ok(titles[2].length <= 300);
  assert.match(xml, /&lt;b&gt;&quot;quoted&quot;&lt;\/b&gt; &apos;it&apos;/);
  // Relative URLs need the public site URL; localhost only when allowed.
  assert.equal(
    locs(buildNewsSitemap([{ url: '/a', title: 'A', datePublished: at(1) }], { publication, now: NOW }))
      .length,
    0
  );
  const local = buildNewsSitemap([{ url: 'http://localhost:3000/a', title: 'A', datePublished: at(1) }], {
    publication,
    now: NOW,
    allowHttpLocalhost: true,
  });
  assert.deepEqual(locs(local), ['http://localhost:3000/a']);
  // lastmod is optional and only a valid W3C date.
  const withLastmod = news([
    { url: '/m', title: 'M', datePublished: at(5), lastModified: at(1) },
    { url: '/n', title: 'N', datePublished: at(5), lastModified: 'soon' },
  ]);
  assert.match(withLastmod, new RegExp(`<loc>${BASE}/m</loc><lastmod>${at(1)}</lastmod><news:news>`));
  assert.match(withLastmod, new RegExp(`<loc>${BASE}/n</loc><news:news>`));
});

/** The Article properties Google recommends, and the article node of a document. */
const RECOMMENDED = ['headline', 'image', 'datePublished', 'dateModified', 'author'];
const articleOf = (doc) => doc.structuredData.find((node) => node['@type'] === 'NewsArticle');
const value = {
  time: 1,
  version: '2.31.7',
  blocks: [
    { id: 'p1', type: 'paragraph', data: { text: 'The ferry timetable changes on Monday.' } },
    {
      id: 'i1',
      type: 'image',
      data: {
        file: { url: 'https://www.example.test/images/ferry-16x9.jpg', alt: 'The ferry' },
        caption: 'Ferry',
      },
    },
  ],
};

test('NewsArticle JSON-LD: every property Google recommends comes from the identity input', () => {
  const doc = renderAgentic(value, {
    baseUrl: BASE,
    document: {
      canonicalUrl: '/news/ferry',
      title: 'New ferry timetable',
      schemaType: 'NewsArticle',
      publisher: { name: 'The Example Times', url: BASE },
      authors: [
        { name: 'Alex Example', url: '/staff/alex-example' },
        { name: 'Example News Agency', url: 'https://agency.example.test/', type: 'Organization' },
        'Sam Example',
      ],
      image: [
        '/images/ferry-16x9.jpg',
        { url: 'https://cdn.example.test/ferry-4x3.jpg', width: 1200 },
        '/images/ferry-1x1.jpg',
        'javascript:alert(1)',
        '/images/ferry-1x1.jpg',
      ],
      datePublished: '2026-12-09T08:00:00+01:00',
      dateModified: '2026-12-09T09:30:00+01:00',
    },
  });
  assert.deepEqual(validateAgentic(doc), []);
  const article = articleOf(doc);
  for (const key of [...RECOMMENDED, 'publisher']) assert.ok(article[key] !== undefined, key);
  assert.equal(article.headline, 'New ferry timetable');
  assert.equal(article.datePublished, '2026-12-09T08:00:00+01:00');
  assert.equal(article.dateModified, '2026-12-09T09:30:00+01:00');
  assert.deepEqual(article.author, [
    { '@type': 'Person', name: 'Alex Example', url: `${BASE}/staff/alex-example` },
    { '@type': 'Organization', name: 'Example News Agency', url: 'https://agency.example.test/' },
    { '@type': 'Person', name: 'Sam Example' },
  ]);
  assert.deepEqual(article.publisher, {
    '@type': 'Organization',
    name: 'The Example Times',
    url: `${BASE}/`,
  });
  // The identity images first, as URLs (Google's example), then content images that are not the same file.
  assert.deepEqual(article.image, [
    `${BASE}/images/ferry-16x9.jpg`,
    'https://cdn.example.test/ferry-4x3.jpg',
    `${BASE}/images/ferry-1x1.jpg`,
  ]);
  // MAW 1.0 authors stay `{ name, url? }` (the schema is unchanged); the type is schema.org only.
  assert.deepEqual(doc.authors, [
    { name: 'Alex Example', url: `${BASE}/staff/alex-example` },
    { name: 'Example News Agency', url: 'https://agency.example.test/' },
    { name: 'Sam Example' },
  ]);
});

test('without the new identity keys the article node is unchanged; nothing is invented', () => {
  const identity = {
    title: 'New ferry timetable',
    schemaType: 'NewsArticle',
    authors: [{ name: 'Alex Example' }],
    datePublished: '2026-12-09T08:00:00+01:00',
  };
  const doc = renderAgentic(value, { baseUrl: BASE, document: identity });
  const article = articleOf(doc);
  assert.deepEqual(article.author, [{ '@type': 'Person', name: 'Alex Example' }]);
  // The content image only, in its existing ImageObject form.
  assert.deepEqual(article.image, [
    {
      '@type': 'ImageObject',
      contentUrl: 'https://www.example.test/images/ferry-16x9.jpg',
      description: 'The ferry',
    },
  ]);
  assert.equal(article.dateModified, undefined);
  assert.equal(article.publisher, undefined);
  assert.equal(Object.hasOwn(cleanDocumentInfo(identity, { baseUrl: BASE }), 'images'), false);
  // Without a title there is no article node at all (it could not name the page).
  const untitled = renderAgentic(value, { baseUrl: BASE, document: { image: '/images/a.jpg' } });
  assert.equal(untitled.structuredData.filter((node) => /Article/.test(node['@type'])).length, 0);
  // Unknown author types stay people; images follow the host allowlist and stop at ten.
  const info = cleanDocumentInfo(
    {
      authors: [{ name: 'Thing', type: 'Thing' }],
      image: Array.from({ length: 15 }, (_, index) => `https://cdn.example.test/${index}.jpg`),
    },
    { baseUrl: BASE, hosts: ['www.example.test'] }
  );
  assert.deepEqual(info.authors, [{ name: 'Thing' }]);
  assert.equal(info.images, undefined);
  assert.equal(
    cleanDocumentInfo({ image: Array.from({ length: 15 }, (_, i) => `/i${i}.jpg`) }, { baseUrl: BASE }).images
      .length,
    10
  );
});

test('the reference site serves /news-sitemap.xml and the complete NewsArticle identity', () => {
  const { entries } = JSON.parse(
    readFileSync(new URL('../examples/agentic-site/fixtures/articles.json', import.meta.url), 'utf8')
  );
  const site = (now) => createSite({ agentic, render, entries, baseUrl: BASE, now: () => Date.parse(now) });
  const get = (handle, url, accept) => handle({ method: 'GET', url, headers: accept ? { accept } : {} });
  // Container logistics and the harbour pass were first published on 2026-11-20 09:00 UTC.
  const fresh = get(site('2026-11-21T12:00:00Z').handle, '/news-sitemap.xml');
  assert.equal(fresh.status, 200);
  assert.equal(fresh.headers['content-type'], 'application/xml; charset=utf-8');
  parseXml(fresh.body);
  assert.deepEqual(locs(fresh.body), [
    `${BASE}/articles/container-logistics`,
    `${BASE}/articles/harbour-pass`,
  ]);
  assert.match(fresh.body, /<news:name>Example Harbour<\/news:name><news:language>en<\/news:language>/);
  assert.match(fresh.body, /<lastmod>2026-11-21T09:00:00.000Z<\/lastmod>/);
  const later = get(site('2026-12-01T12:00:00Z').handle, '/news-sitemap.xml');
  assert.equal(locs(later.body).length, 0);
  const doc = JSON.parse(
    get(site('2026-11-21T12:00:00Z').handle, '/articles/harbour-pass', 'application/vnd.mex-agentic+json')
      .body
  );
  assert.deepEqual(validateAgentic(doc), []);
  const article = doc.structuredData.find((node) => node.headline === 'Getting around the harbour');
  assert.deepEqual(
    article.author.map((author) => author['@type']),
    ['Person', 'Organization']
  );
  assert.equal(article.image[0], `${BASE}/images/harbour-pass-16x9.jpg`);
});

/** TypeScript compiler of the dev tree (a dependency of @strapi/sdk-plugin), or null. */
const tscPath = (() => {
  try {
    const bin = path.join(path.dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
    return existsSync(bin) ? bin : null;
  } catch {
    return null;
  }
})();

test(
  'the declarations type-check',
  { skip: tscPath ? false : 'typescript is not installed in this tree (it comes with @strapi/sdk-plugin)' },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mex-news-types-'));
    try {
      writeFileSync(
        path.join(dir, 'usage.ts'),
        `import { buildNewsSitemap, newsSitemapPageCount, renderAgentic, NEWS_SITEMAP_MAX_URLS } from 'magic-editor-x/agentic';
import type { NewsSitemapEntry } from 'magic-editor-x/agentic';

const entries: NewsSitemapEntry[] = [{ url: '/a', title: 'A', datePublished: new Date(), language: 'de-DE' }];
const options = { publication: { name: 'Example', language: 'de' }, baseUrl: 'https://www.example.test' };
const pages: number = newsSitemapPageCount(entries, options);
export const xml: string[] = Array.from({ length: pages }, (_, index) => buildNewsSitemap(entries, { ...options, page: index + 1 }));
export const max: 1000 = NEWS_SITEMAP_MAX_URLS;
export const doc = renderAgentic(null, {
  document: {
    title: 'T',
    schemaType: 'NewsArticle',
    authors: [{ name: 'Agency', type: 'Organization' }, 'Alex'],
    image: ['/a.jpg', { url: '/b.jpg' }],
  },
});
// @ts-expect-error the publication is required
buildNewsSitemap(entries, {});
`
      );
      writeFileSync(
        path.join(dir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'Bundler',
            lib: ['ES2022', 'DOM'],
            skipLibCheck: false,
            baseUrl: '.',
            types: [],
            paths: { 'magic-editor-x/agentic': [path.join(root, 'types/agentic.d.ts')] },
          },
          files: ['usage.ts'],
        })
      );
      const result = spawnSync(
        process.execPath,
        [tscPath, '--noEmit', '-p', path.join(dir, 'tsconfig.json')],
        {
          encoding: 'utf8',
        }
      );
      assert.equal(result.status, 0, `tsc failed:\n${result.stdout}${result.stderr}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
);
