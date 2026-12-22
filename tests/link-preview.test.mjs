import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const editorService = require('../server/src/services/editor.js');
const { fetchBounded } = require('../server/src/utils/url-security.js');

/*
 * Link preview (`GET /magic-editor-x/link?url=`): metadata extraction and the
 * SSRF-guarded fetch. Synthetic pages only; DNS and HTTP are fakes, so no test
 * opens a network connection. 93.184.216.34 stands in for a public address.
 */

const PUBLIC_ADDRESS = '93.184.216.34';

const fakeStrapi = (pluginConfig = {}) => ({
  config: {
    get: (key) => (key.startsWith('plugin::magic-editor-x.') ? pluginConfig[key.slice(23)] : undefined),
  },
});

/**
 * Link preview service whose fetch returns `html` as the page at `finalUrl`.
 * @param {string} html - Page body.
 * @param {string} [finalUrl] - URL after redirects (defaults to the requested URL).
 * @returns {object} Editor service.
 */
const previewOf = (html, finalUrl) =>
  editorService(
    { strapi: fakeStrapi() },
    {
      fetchBounded: async (url) => ({
        url: new URL(finalUrl || url),
        statusCode: 200,
        mimeType: 'text/html',
        body: Buffer.from(html, 'utf8'),
      }),
    }
  );

/**
 * Link preview service that uses the real SSRF-guarded fetcher with fake DNS and HTTP.
 * @param {object} fakes - `resolve` and `request` fakes for fetchBounded.
 * @returns {object} Editor service.
 */
const guardedPreview = (fakes) =>
  editorService(
    { strapi: fakeStrapi() },
    { fetchBounded: (url, options) => fetchBounded(url, { ...options, ...fakes }) }
  );

const publicResolve = async () => [{ address: PUBLIC_ADDRESS, family: 4 }];

test('link preview: Open Graph title, description, site name and image', async () => {
  const html = `<!doctype html><html><head>
    <title>Document title | Example</title>
    <meta property="og:title" content="Synthetic OG title">
    <meta property="og:description" content="Synthetic OG description">
    <meta property="og:site_name" content="Example Site">
    <meta property="og:image" content="https://cdn.example.com/card.png">
    <meta name="description" content="Plain description">
  </head><body><h1>Body</h1></body></html>`;
  const result = await previewOf(html).linkPreview('https://example.com/article');
  assert.deepEqual(result, {
    success: 1,
    link: 'https://example.com/article',
    meta: {
      title: 'Synthetic OG title',
      description: 'Synthetic OG description',
      site_name: 'Example Site',
      image: { url: 'https://cdn.example.com/card.png' },
    },
  });
});

test('link preview: og:image:secure_url wins, then og:image, then og:image:url', async () => {
  const both = `<head>
    <meta property="og:image" content="http://cdn.example.com/plain.png">
    <meta property="og:image:secure_url" content="https://cdn.example.com/secure.png">
  </head>`;
  assert.equal(
    (await previewOf(both).linkPreview('https://example.com/')).meta.image.url,
    'https://cdn.example.com/secure.png'
  );
  const urlOnly = '<head><meta property="og:image:url" content="https://cdn.example.com/url.png"></head>';
  assert.equal(
    (await previewOf(urlOnly).linkPreview('https://example.com/')).meta.image.url,
    'https://cdn.example.com/url.png'
  );
});

test('link preview: of several og:image tags the largest declared one is used', async () => {
  const html = `<head>
    <meta property="og:image" content="https://cdn.example.com/small.png">
    <meta property="og:image:width" content="200"><meta property="og:image:height" content="100">
    <meta property="og:image" content="https://cdn.example.com/large.png">
    <meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
  </head>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.image.url, 'https://cdn.example.com/large.png');
});

test('link preview: Twitter Card tags fill in when Open Graph tags are missing', async () => {
  const html = `<html><head>
    <title>Document title</title>
    <meta name="twitter:title" content="Twitter title">
    <meta name="twitter:description" content="Twitter description">
    <meta name="twitter:image" content="/images/twitter.jpg">
    <meta name="description" content="Plain description">
  </head><body><img src="https://cdn.example.com/body.png"></body></html>`;
  const result = await previewOf(html).linkPreview('https://example.com/post/1');
  assert.equal(result.meta.title, 'Twitter title');
  assert.equal(result.meta.description, 'Twitter description');
  assert.equal(result.meta.image.url, 'https://example.com/images/twitter.jpg');
  assert.equal(result.meta.site_name, '');
});

test('link preview: Open Graph tags win over Twitter Card tags', async () => {
  const html = `<head>
    <meta name="twitter:title" content="Twitter title">
    <meta property="og:title" content="OG title">
    <meta name="twitter:image:src" content="https://cdn.example.com/twitter.png">
    <meta property="og:image" content="https://cdn.example.com/og.png">
  </head>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.title, 'OG title');
  assert.equal(result.meta.image.url, 'https://cdn.example.com/og.png');
});

test('link preview: falls back to <title> and <meta name="description">', async () => {
  const html = `<!doctype html><html><head>
    <meta charset="utf-8">
    <title>
      Fallback   title
    </title>
    <meta name="description" content="Fallback description">
  </head><body><p>Text</p></body></html>`;
  const result = await previewOf(html).linkPreview('https://example.com/plain');
  assert.equal(result.meta.title, 'Fallback title');
  assert.equal(result.meta.description, 'Fallback description');
  assert.equal(result.meta.site_name, '');
  assert.equal('image' in result.meta, false);
});

test('link preview: further title and description fallbacks of the previous parser', async () => {
  const metaTitle =
    '<head><meta name="title" content="Meta title"><meta itemprop="description" content="Itemprop description"></head>';
  const first = await previewOf(metaTitle).linkPreview('https://example.com/');
  assert.equal(first.meta.title, 'Meta title');
  assert.equal(first.meta.description, 'Itemprop description');

  const headings =
    '<body><h1 class="Entry-Title main"><a href="/x">Heading <em>link</em></a></h1><div id="description">Div description</div></body>';
  const second = await previewOf(headings).linkPreview('https://example.com/');
  assert.equal(second.meta.title, 'Heading link');
  assert.equal(second.meta.description, 'Div description');

  const dublinCore =
    '<head><meta name="DC.title" content="DC title"><meta name="dc.description" content="DC description"></head>';
  const third = await previewOf(dublinCore).linkPreview('https://example.com/');
  assert.equal(third.meta.title, 'DC title');
  assert.equal(third.meta.description, 'DC description');
});

test('link preview: relative image URLs resolve against the final page URL', async () => {
  const html = '<head><meta property="og:image" content="../img/cover.webp?v=2"></head>';
  const result = await previewOf(html, 'https://www.example.com/blog/2026/post').linkPreview(
    'https://example.com/short'
  );
  // `link` stays the URL the editor asked for; the image follows the redirect target.
  assert.equal(result.link, 'https://example.com/short');
  assert.equal(result.meta.image.url, 'https://www.example.com/blog/img/cover.webp?v=2');
  const protocolRelative = '<head><meta property="og:image" content="//cdn.example.com/a.png"></head>';
  assert.equal(
    (await previewOf(protocolRelative).linkPreview('https://example.com/')).meta.image.url,
    'https://cdn.example.com/a.png'
  );
});

test('link preview: the first absolute <img> is used when the page declares no image', async () => {
  const html = `<body>
    <img src="/relative.png">
    <img src="https://cdn.example.com/spacer">
    <img src="https://cdn.example.com/photo.jpg">
    <img src="https://cdn.example.com/second.png">
  </body>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.image.url, 'https://cdn.example.com/photo.jpg');
});

test('link preview: HTML entities in attributes and text are decoded once', async () => {
  const html = `<head>
    <title>Caf&eacute; &amp; Bar &#8211; &lt;Menu&gt;</title>
    <meta property="og:description" content="Fish &amp; chips &quot;today&quot; &#x2014; &copy; Example">
    <meta property="og:site_name" content="A &amp;amp; B">
    <meta property="og:image" content="https://cdn.example.com/a.png?x=1&amp;y=2">
  </head>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.title, 'Café & Bar – <Menu>');
  assert.equal(result.meta.description, 'Fish & chips "today" — © Example');
  assert.equal(result.meta.site_name, 'A &amp; B');
  assert.equal(result.meta.image.url, 'https://cdn.example.com/a.png?x=1&y=2');
});

test('link preview: a page without metadata falls back to the host name', async () => {
  const result = await previewOf('<html><body><p>Nothing here</p></body></html>').linkPreview(
    'https://sub.example.com/path?q=1'
  );
  assert.deepEqual(result, {
    success: 1,
    link: 'https://sub.example.com/path?q=1',
    meta: { title: 'sub.example.com', description: '', site_name: '' },
  });
  const empty = await previewOf('').linkPreview('https://example.org/');
  assert.equal(empty.meta.title, 'example.org');
});

test('link preview: script, style and SVG titles are not read as text', async () => {
  const html = `<html><head>
    <script>var t = "<title>Script title</title>";</script>
    <style>.post-title { color: red }</style>
  </head><body>
    <svg><title>Icon title</title></svg>
    <h2 class="post-title">Real heading</h2>
  </body></html>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.title, 'Real heading');
});

test('link preview: unsafe image URLs are dropped', async () => {
  for (const image of [
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'file:///etc/passwd',
    'https://user:pass@cdn.example.com/a.png',
    `https://cdn.example.com/${'a'.repeat(2100)}.png`,
  ]) {
    const html = `<head><meta property="og:title" content="T"><meta property="og:image" content="${image}"></head>`;
    const result = await previewOf(html).linkPreview('https://example.com/');
    assert.equal('image' in result.meta, false, image);
  }
});

test('link preview: long values are cut to the response limits', async () => {
  const html = `<head>
    <meta property="og:title" content="${'t'.repeat(900)}">
    <meta property="og:description" content="${'d'.repeat(3000)}">
    <meta property="og:site_name" content="${'s'.repeat(400)}">
  </head>`;
  const { meta } = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(meta.title.length, 500);
  assert.equal(meta.description.length, 2000);
  assert.equal(meta.site_name.length, 200);
});

test('link preview: tag and attribute names are matched case-insensitively, content or value', async () => {
  const html = `<HEAD>
    <META PROPERTY="OG:TITLE" CONTENT="Upper case title">
    <meta name="og:description" value="Value attribute description">
  </HEAD>`;
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.title, 'Upper case title');
  assert.equal(result.meta.description, 'Value attribute description');
});

test('link preview: the fetch is bounded to 2 MiB of HTML with the configured timeout', async () => {
  let seen;
  const service = editorService(
    { strapi: fakeStrapi({ 'linkPreview.timeoutMs': 3000 }) },
    {
      fetchBounded: async (url, options) => {
        seen = { url, options };
        return { url: new URL(url), statusCode: 200, mimeType: 'text/html', body: Buffer.from('') };
      },
    }
  );
  await service.linkPreview('https://example.com/a');
  assert.equal(seen.url, 'https://example.com/a');
  assert.deepEqual(seen.options, {
    maxBytes: 2 * 1024 * 1024,
    allowedMimeTypes: ['text/html', 'application/xhtml+xml'],
    timeoutMs: 3000,
  });
});

test('link preview: an oversized response is refused with 413', async () => {
  const service = guardedPreview({
    resolve: publicResolve,
    request: async () => ({
      statusCode: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: Buffer.alloc(2 * 1024 * 1024 + 1, 0x61),
    }),
  });
  await assert.rejects(service.linkPreview('https://example.com/big'), (error) => error.statusCode === 413);
});

test('link preview: a non-HTML response is refused with 415', async () => {
  for (const type of ['application/json', 'image/svg+xml', 'text/plain', '']) {
    const service = guardedPreview({
      resolve: publicResolve,
      request: async () => ({
        statusCode: 200,
        headers: type ? { 'content-type': type } : {},
        body: Buffer.from('<meta property="og:title" content="x">'),
      }),
    });
    await assert.rejects(
      service.linkPreview('https://example.com/data'),
      (error) => error.statusCode === 415,
      type
    );
  }
});

test('link preview: XHTML through the guarded fetcher is parsed', async () => {
  const service = guardedPreview({
    resolve: publicResolve,
    request: async () => ({
      statusCode: 200,
      headers: { 'content-type': 'application/xhtml+xml' },
      body: Buffer.from(
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>XHTML page</title></head></html>'
      ),
    }),
  });
  const result = await service.linkPreview('https://example.com/x.xhtml');
  assert.equal(result.meta.title, 'XHTML page');
});

test('link preview SSRF: private, loopback, metadata and credential URLs never reach the network', async () => {
  const service = guardedPreview({
    resolve: async () => assert.fail('resolved'),
    request: async () => assert.fail('connected'),
  });
  for (const url of [
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:10.0.0.1]/',
    'http://intranet.localhost/',
    'http://u:p@example.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ]) {
    await assert.rejects(service.linkPreview(url), (error) => error.statusCode === 400, url);
  }
});

test('link preview SSRF: a host that resolves to a private address is refused', async () => {
  const service = guardedPreview({
    resolve: async () => [{ address: '10.1.2.3', family: 4 }],
    request: async () => assert.fail('connected'),
  });
  await assert.rejects(service.linkPreview('https://rebind.example.com/'), /public addresses/);
});

test('link preview SSRF: a redirect to a private address is refused', async () => {
  const requested = [];
  const service = guardedPreview({
    resolve: async (host) => [{ address: host === 'example.com' ? PUBLIC_ADDRESS : '10.0.0.5', family: 4 }],
    request: async (url) => {
      requested.push(url.href);
      return {
        statusCode: 302,
        headers: { location: 'http://internal.example.net/' },
        body: Buffer.alloc(0),
      };
    },
  });
  await assert.rejects(service.linkPreview('https://example.com/start'), /public addresses/);
  assert.deepEqual(requested, ['https://example.com/start']);
});

test('link preview: a page error from the remote server is a 502', async () => {
  const service = guardedPreview({
    resolve: publicResolve,
    request: async () => ({
      statusCode: 500,
      headers: { 'content-type': 'text/html' },
      body: Buffer.from('x'),
    }),
  });
  await assert.rejects(service.linkPreview('https://example.com/'), (error) => error.statusCode === 502);
});

test('link preview: deeply nested markup stops parsing early and keeps the head metadata', async () => {
  const html = `<head><meta property="og:title" content="Nested page"></head><body>${'<b>'.repeat(600000)}<title>Late</title>`;
  const started = Date.now();
  const result = await previewOf(html).linkPreview('https://example.com/');
  assert.equal(result.meta.title, 'Nested page');
  // Unbounded, htmlparser2 needs tens of seconds for this page; bounded it is linear.
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
});
