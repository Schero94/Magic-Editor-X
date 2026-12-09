// 2.28 `magic-editor-x/webmcp`: the WebMCP tools of an article page, tested against the official
// W3C polyfill (@w3c/webmcp-polyfill) in a jsdom window: registration, getTools(), executeTool(),
// unregistering with an AbortSignal, all-or-nothing batches, Permissions Policy, input checks,
// output bounds, the sponsorship disclosure, the site tools' fetch rules, the React and Vue
// integrations and the TypeScript declarations. The real-browser run is tests/webmcp-browser/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import * as agentic from '../shared/agentic/index.mjs';
import * as render from '../shared/render/index.mjs';
import * as webmcp from '../shared/webmcp/index.mjs';
import { createSite } from '../examples/agentic-site/site.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://www.example.test';

// Before any window exists: nothing happens and nothing is loaded.
const beforeWindow = {
  availability: webmcp.webMcpAvailability(),
  result: await webmcp.registerWebMcpTools({ document: { schemaVersion: '1.0', type: 'document' } }),
  site: await webmcp.registerSiteTools({ search: { url: '/search.json' } }),
  documentGlobal: typeof globalThis.document,
};

// A jsdom window on the public site, then the official polyfill (it needs a secure context).
const dom = new JSDOM('<!doctype html><html lang="en"><head></head><body></body></html>', {
  url: `${BASE}/articles/harbour-pass`,
  pretendToBeVisual: true,
});
for (const key of Object.getOwnPropertyNames(dom.window)) {
  if (key in globalThis || key.startsWith('_')) continue;
  try {
    globalThis[key] = dom.window[key];
  } catch {
    // Read-only globals stay Node's.
  }
}
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.isSecureContext = true;
// The polyfill queues its tasks through a MessageChannel; in Node an open port keeps the test
// process alive, so the ports it creates are closed after the last test.
const ports = [];
const NodeMessageChannel = globalThis.MessageChannel;
globalThis.MessageChannel = class extends NodeMessageChannel {
  constructor() {
    super();
    ports.push(this.port1, this.port2);
  }
};
const { installWebMCP } = await import('@w3c/webmcp-polyfill');
installWebMCP();
const context = document.modelContext;
test.after(() => {
  for (const port of ports) port.close();
  dom.window.close();
});

const { entries, offers, sections } = JSON.parse(
  readFileSync(new URL('../examples/agentic-site/fixtures/articles.json', import.meta.url), 'utf8')
);
const { digestOf } = createSite({
  agentic,
  render,
  entries,
  offers,
  sections,
  baseUrl: BASE,
  now: () => Date.parse('2026-12-01T12:00:00Z'),
});
const docOf = (slug) => digestOf(entries.find((entry) => entry.slug === slug)).agentic;

/** A hand-made MAW document with offers, hostile values and a long body. */
const lockedDoc = () => ({
  schemaVersion: '1.0',
  type: 'premiumContent',
  canonicalUrl: `${BASE}/articles/locked`,
  title: 'Locked\u0000 article',
  locale: 'en',
  access: { status: 'locked', isAccessibleForFree: false },
  offers: [
    {
      id: 'monthly',
      title: 'Monthly subscription',
      price: { text: '9.90 EUR' },
      billingModel: 'subscription',
      url: `${BASE}/subscribe`,
      actionLabel: 'Subscribe',
      termsUrl: 'javascript:alert(1)',
    },
    { title: '' },
  ],
  actions: [
    { type: 'subscribe', label: 'Subscribe', url: `${BASE}/subscribe` },
    { type: 'read', label: 'Evil', url: 'javascript:alert(1)' },
    { type: 'read', label: 'Creds', url: 'https://user:pass@www.example.test/x' },
    { type: 'read', label: 'Plain http', url: 'http://www.example.test/x' },
  ],
  links: [],
  sponsorships: [],
  fallback: { markdown: 'Free preview.', text: 'Free preview.' },
});

const run = async (tools, name, input) => tools.find((tool) => tool.name === name).execute(input, {});
const toolNames = async () => (await context.getTools()).map((tool) => tool.name).sort();
const waitFor = async (check, label) => {
  for (let i = 0; i < 100; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail(`timed out: ${label}`);
};

test('without a window or WebMCP nothing happens: unsupported, no globals, no polyfill', () => {
  assert.equal(beforeWindow.documentGlobal, 'undefined');
  assert.equal(beforeWindow.availability, 'unsupported');
  assert.deepEqual(beforeWindow.result, { status: 'unsupported', tools: [] });
  assert.deepEqual(beforeWindow.site, { status: 'unsupported', tools: [] });
  assert.equal(webmcp.webMcpAvailability({}), 'unsupported');
  const source = readFileSync(new URL('../shared/webmcp/index.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^import /m, 'self-contained: no imports');
  assert.doesNotMatch(source, /polyfill['"]/, 'the polyfill is never loaded by the module');
});

test('tool definitions follow the draft: names, annotations, schemas and description budgets', () => {
  const tools = webmcp.webMcpArticleTools(docOf('harbour-pass'), { prefix: 'harbour.example_' });
  assert.equal(tools, null, 'a prefix longer than 15 characters is refused');
  const prefixed = webmcp.webMcpArticleTools(docOf('harbour-pass'), { prefix: 'news.' });
  assert.deepEqual(
    prefixed.map((tool) => tool.name),
    ['news.read-article', 'news.list-links', 'news.show-link']
  );
  const all = [
    ...webmcp.webMcpArticleTools(lockedDoc(), { prefix: 'abcdefghijklmno' }),
    ...webmcp.webMcpSiteTools({ search: { url: '/s' }, sections: { url: '/t' }, prefix: 'abcdefghijklmno' }),
  ];
  for (const tool of all) {
    assert.match(tool.name, /^[A-Za-z0-9_.-]{1,30}$/, tool.name);
    assert.ok(tool.description.length <= 500, tool.name);
    assert.deepEqual(Object.keys(tool.annotations).sort(), [
      'consequentialHint',
      'readOnlyHint',
      'untrustedContentHint',
    ]);
    assert.equal(tool.annotations.consequentialHint, false);
    assert.equal(tool.inputSchema.type, 'object');
    assert.equal(tool.inputSchema.additionalProperties, false);
    for (const property of Object.values(tool.inputSchema.properties))
      assert.ok(property.description.length <= 150, tool.name);
    assert.equal(tool.outputSchema, undefined);
  }
  assert.equal(webmcp.webMcpArticleTools({ schemaVersion: '2.0' }), null);
  assert.equal(webmcp.webMcpArticleTools(null), null);
  const untrusted = webmcp.webMcpArticleTools(docOf('harbour-pass'), { untrustedContent: true });
  assert.equal(untrusted[0].annotations.untrustedContentHint, true);
  assert.equal(untrusted.find((tool) => tool.name === 'show-link').annotations.untrustedContentHint, false);
});

test('read-article: Markdown or text in bounded parts, the preview of a paywalled article, the disclosure', async () => {
  const sponsored = webmcp.webMcpArticleTools(docOf('harbour-pass'));
  const answer = await run(sponsored, 'read-article', {});
  assert.equal(answer.access, 'free');
  assert.equal(answer.language, 'en');
  assert.deepEqual(answer.advertising.placements, [
    { disclosure: 'Sponsored', advertiser: 'Example Ferry App' },
  ]);
  assert.equal(answer.advertising.note, webmcp.DEFAULT_WEBMCP_LABELS.sponsoredNote);
  assert.equal(answer.content, docOf('harbour-pass').fallback.markdown.trim());

  const locked = webmcp.webMcpArticleTools(lockedDoc());
  const preview = await run(locked, 'read-article', { format: 'text' });
  assert.equal(preview.access, 'preview');
  assert.equal(preview.title, 'Locked article', 'control characters are removed');
  assert.equal(preview.content, 'Free preview.');
  assert.match(preview.note, /free preview/);
  assert.equal(preview.advertising, undefined, 'no disclosure without paid placements');

  const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}. ${'word '.repeat(40).trim()}`);
  const long = { ...lockedDoc(), fallback: { markdown: paragraphs.join('\n\n'), text: '' } };
  const tools = webmcp.webMcpArticleTools(long);
  const first = await run(tools, 'read-article', {});
  assert.ok(first.parts > 5);
  assert.ok(first.content.length <= webmcp.DEFAULT_PART_SIZE);
  assert.ok(JSON.stringify(first).length < 2000, 'about 1.5K characters per answer');
  const parts = [];
  for (let part = 1; part <= first.parts; part += 1)
    parts.push((await run(tools, 'read-article', { part })).content);
  assert.equal(parts.join('\n\n'), paragraphs.join('\n\n'), 'the parts together are the whole text');
  assert.equal((await run(tools, 'read-article', { part: first.parts + 1 })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'read-article', { part: 0 })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'read-article', { format: 'html' })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'read-article', { part: 1.5 })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'read-article', { extra: true })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'read-article', 'text')).error.code, 'invalid_input');
  const bigger = webmcp.webMcpArticleTools(long, { partSize: 5000 });
  assert.ok((await run(bigger, 'read-article', {})).parts < first.parts);
});

test('list-offers and list-links: cleaned URLs only, sponsored items marked, pages of 20', async () => {
  const locked = webmcp.webMcpArticleTools(lockedDoc());
  assert.deepEqual(
    locked.map((tool) => tool.name),
    ['read-article', 'list-offers', 'list-links', 'show-link']
  );
  const listed = await run(locked, 'list-offers', {});
  assert.deepEqual(listed.offers, [
    {
      title: 'Monthly subscription',
      id: 'monthly',
      price: '9.90 EUR',
      billing: 'subscription',
      url: `${BASE}/subscribe`,
      label: 'Subscribe',
    },
  ]);
  assert.match(listed.note, /Nothing is bought/);
  const links = await run(locked, 'list-links', {});
  assert.deepEqual(
    links.items.map((item) => item.url),
    [`${BASE}/subscribe`],
    'javascript:, credentials and plain http on a public host are dropped'
  );

  const many = {
    ...lockedDoc(),
    actions: [],
    links: Array.from({ length: 45 }, (_, i) => ({
      url: `${BASE}/l/${i}`,
      text: `Link ${i}`,
      kind: 'internal',
    })),
  };
  const tools = webmcp.webMcpArticleTools(many);
  const page1 = await run(tools, 'list-links', {});
  assert.equal(page1.parts, 3);
  assert.equal(page1.items.length, 20);
  const page3 = await run(tools, 'list-links', { part: 3 });
  assert.equal(page3.items.length, 5);
  assert.equal((await run(tools, 'list-links', { part: 4 })).error.code, 'invalid_input');

  const sponsored = webmcp.webMcpArticleTools(docOf('harbour-pass'));
  const items = (await run(sponsored, 'list-links', {})).items;
  assert.equal(items.find((item) => item.url === 'https://ferry-app.example.test/download').sponsored, true);
  assert.ok(items.filter((item) => !item.sponsored).length >= 2);
  const off = webmcp.webMcpArticleTools(lockedDoc(), { tools: { listOffers: false, showLink: false } });
  assert.deepEqual(
    off.map((tool) => tool.name),
    ['read-article', 'list-links']
  );
});

test('show-link focuses a link of the article and never navigates or opens anything', async () => {
  document.body.innerHTML =
    '<article><p>Text</p><a href="/berths/book">Book a berth</a> <a href="https://ferry-app.example.test/download">Get the app</a></article>';
  const before = window.location.href;
  const tools = webmcp.webMcpArticleTools(docOf('harbour-pass'));
  const shown = await run(tools, 'show-link', { url: `${BASE}/berths/book` });
  assert.equal(shown.onPage, true);
  assert.equal(shown.opened, false);
  assert.equal(document.activeElement.getAttribute('href'), '/berths/book');
  assert.equal(window.location.href, before);
  const paid = await run(tools, 'show-link', { url: 'https://ferry-app.example.test/download' });
  assert.equal(paid.sponsored, true);
  assert.equal(paid.label, 'Get the app');
  assert.equal(paid.advertising.placements[0].advertiser, 'Example Ferry App');
  const missing = await run(tools, 'show-link', { url: `${BASE}/tools/fare-calculator` });
  assert.equal(missing.onPage, false);
  assert.match(missing.note, /not on this page/);
  assert.equal(
    (await run(tools, 'show-link', { url: 'https://other.example.test/' })).error.code,
    'unknown_link'
  );
  assert.equal((await run(tools, 'show-link', {})).error.code, 'invalid_input');
  assert.equal((await run(tools, 'show-link', { url: 'x'.repeat(3000) })).error.code, 'invalid_input');
  assert.equal(window.location.href, before);
  document.body.innerHTML = '';
});

test('registerWebMcpTools with the polyfill: getTools(), executeTool() and unregistering by signal', async () => {
  const controller = new AbortController();
  const result = await webmcp.registerWebMcpTools({
    document: docOf('harbour-pass'),
    signal: controller.signal,
  });
  assert.deepEqual(result, { status: 'registered', tools: ['read-article', 'list-links', 'show-link'] });
  assert.deepEqual(await toolNames(), ['list-links', 'read-article', 'show-link']);
  const tools = await context.getTools();
  const read = tools.find((tool) => tool.name === 'read-article');
  assert.equal(read.title, 'Read article');
  assert.equal(read.annotations.readOnlyHint, true);
  const answer = JSON.parse(await context.executeTool(read, { format: 'text' }));
  assert.equal(answer.format, 'text');
  assert.ok(answer.advertising);
  controller.abort();
  await waitFor(async () => (await toolNames()).length === 0, 'tools unregistered');
});

test('a registration is all or nothing; an aborted signal, bad exposedTo or a bad document registers nothing', async () => {
  const other = new AbortController();
  await context.registerTool(
    { name: 'list-links', description: 'Another tool with the same name.', execute: () => ({}) },
    { signal: other.signal }
  );
  const clash = await webmcp.registerWebMcpTools({ document: docOf('harbour-pass') });
  assert.equal(clash.status, 'failed');
  assert.equal(clash.error, 'InvalidStateError');
  await waitFor(async () => (await toolNames()).join() === 'list-links', 'the other tools were rolled back');
  other.abort();
  await waitFor(async () => (await toolNames()).length === 0, 'clean');

  const aborted = new AbortController();
  aborted.abort();
  assert.deepEqual(
    await webmcp.registerWebMcpTools({ document: docOf('harbour-pass'), signal: aborted.signal }),
    {
      status: 'aborted',
      tools: [],
    }
  );
  assert.deepEqual(
    await webmcp.registerWebMcpTools({
      document: docOf('harbour-pass'),
      exposedTo: ['http://www.example.test'],
    }),
    { status: 'invalid', tools: [], problem: 'exposedTo' }
  );
  assert.deepEqual(await webmcp.registerWebMcpTools({ document: { schemaVersion: '1.0' } }), {
    status: 'invalid',
    tools: [],
    problem: 'document',
  });
  assert.deepEqual(
    await webmcp.registerWebMcpTools({ document: docOf('harbour-pass'), prefix: 'bad prefix' }),
    {
      status: 'invalid',
      tools: [],
      problem: 'options',
    }
  );
  assert.deepEqual(await toolNames(), []);
});

test('exposedTo passes trustworthy origins to registerTool (cross-origin frames only when the site opts in)', async () => {
  const seen = [];
  const fake = {
    location: window.location,
    querySelectorAll: () => [],
    modelContext: {
      registerTool: async (tool, options) => {
        seen.push({
          name: tool.name,
          exposedTo: options.exposedTo,
          signal: options.signal instanceof AbortSignal,
        });
      },
    },
  };
  const result = await webmcp.registerWebMcpTools({
    document: docOf('harbour-tours'),
    root: fake,
    exposedTo: ['https://partner.example.test/path', 'http://localhost:3000'],
  });
  assert.equal(result.status, 'registered');
  for (const item of seen) {
    assert.deepEqual(item.exposedTo, ['https://partner.example.test', 'http://localhost:3000']);
    assert.equal(item.signal, true);
  }
  seen.length = 0;
  await webmcp.registerWebMcpTools({ document: docOf('harbour-tours'), root: fake });
  assert.ok(
    seen.every((item) => item.exposedTo === undefined),
    'no exposedTo by default'
  );
});

test('a registerTool that throws synchronously still gives a result, never an exception', async () => {
  const fake = {
    location: window.location,
    modelContext: {
      registerTool: () => {
        throw new TypeError('broken');
      },
    },
  };
  assert.deepEqual(await webmcp.registerWebMcpTools({ document: docOf('harbour-tours'), root: fake }), {
    status: 'failed',
    tools: [],
    error: 'TypeError',
  });
});

test('Permissions-Policy tools=() makes the tools unavailable', async () => {
  Object.defineProperty(document, 'permissionsPolicy', {
    configurable: true,
    value: { features: () => ['tools'], allowsFeature: () => false },
  });
  try {
    assert.equal(webmcp.webMcpAvailability(), 'not-allowed');
    assert.deepEqual(await webmcp.registerWebMcpTools({ document: docOf('harbour-pass') }), {
      status: 'not-allowed',
      tools: [],
    });
  } finally {
    delete document.permissionsPolicy;
  }
  assert.equal(webmcp.webMcpAvailability(), 'available');
});

test('readAgenticDocument reads only a JSON script element, bounded', () => {
  document.head.innerHTML =
    `<script type="application/json" id="mex-agentic">${agentic.serializeJsonLd(docOf('harbour-tours'))}</script>` +
    '<script type="text/plain" id="plain">{"a":1}</script><script type="application/json" id="broken">{</script>' +
    '<script type="application/json" id="list">[1]</script>';
  assert.equal(webmcp.readAgenticDocument().title, 'Harbour tours compared');
  assert.equal(webmcp.readAgenticDocument('#plain'), null);
  assert.equal(webmcp.readAgenticDocument('#broken'), null);
  assert.equal(webmcp.readAgenticDocument('#list'), null);
  assert.equal(webmcp.readAgenticDocument('#missing'), null);
  assert.equal(webmcp.readAgenticDocument('##invalid'), null);
  document.head.innerHTML = '';
});

test('site tools: same-origin GET without cookies, no redirects, bounded JSON, site links only', async () => {
  const calls = [];
  const respond = (body, type = 'application/json') => ({
    ok: true,
    headers: { get: (name) => (name === 'content-type' ? type : null) },
    text: async () => body,
  });
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/sections.json'))
      return respond(
        JSON.stringify({
          items: [
            { name: 'Visit', url: '/sections/visit' },
            { name: 'Evil', url: 'javascript:x' },
          ],
        })
      );
    return respond(
      JSON.stringify({
        items: [
          {
            title: 'Harbour tours compared',
            url: '/articles/harbour-tours',
            summary: 'Three tours.',
            datePublished: '2026-11-01T08:00:00Z',
          },
          { title: 'Elsewhere', url: 'https://other.example.test/x' },
          { title: 'Partner', url: 'https://partner.example.test/a', sponsored: true },
          { title: '', url: '/articles/empty' },
        ],
      })
    );
  };
  const tools = webmcp.webMcpSiteTools({
    search: { url: '/search.json' },
    sections: { url: `${BASE}/sections.json` },
    hosts: ['partner.example.test'],
    fetch,
  });
  const found = await run(tools, 'search-articles', { query: '  harbour\u0000 tours ', limit: 3 });
  assert.equal(calls[0].url, `${BASE}/search.json?q=harbour+tours&limit=3`);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.method, 'GET');
  assert.ok(calls[0].init.signal instanceof AbortSignal);
  assert.deepEqual(
    found.results.map((item) => item.url),
    [`${BASE}/articles/harbour-tours`, 'https://partner.example.test/a']
  );
  assert.equal(found.results[1].sponsored, true);
  assert.equal(found.advertising.note, webmcp.DEFAULT_WEBMCP_LABELS.sponsoredNote);
  assert.equal(found.results[0].datePublished, '2026-11-01T08:00:00Z');
  const listed = await run(tools, 'list-sections', {});
  assert.deepEqual(listed.sections, [{ name: 'Visit', url: `${BASE}/sections/visit` }]);
  assert.equal((await run(tools, 'search-articles', { query: ' ' })).error.code, 'invalid_input');
  assert.equal((await run(tools, 'search-articles', { query: 'x', limit: 11 })).error.code, 'invalid_input');

  const failing = webmcp.webMcpSiteTools({
    search: { url: '/search.json' },
    fetch: async () => respond('<html>', 'text/html'),
  });
  assert.equal((await run(failing, 'search-articles', { query: 'x' })).error.code, 'unavailable');
  const huge = webmcp.webMcpSiteTools({
    search: { url: '/search.json' },
    fetch: async () => respond(`{"items":[],"pad":"${'x'.repeat(300 * 1024)}"}`),
  });
  assert.equal((await run(huge, 'search-articles', { query: 'x' })).error.code, 'unavailable');
  assert.equal(webmcp.webMcpSiteTools({ search: { url: 'https://other.example.test/search' } }), null);
  assert.deepEqual(webmcp.webMcpSiteTools({}), []);
  assert.deepEqual(await webmcp.registerSiteTools({}), { status: 'invalid', tools: [], problem: 'no_tools' });
  const byFunction = webmcp.webMcpSiteTools({
    search: async ({ q, limit, signal }) => [
      { title: `${q} ${limit} ${signal instanceof AbortSignal}`, url: '/a' },
    ],
  });
  const viaFunction = await byFunction[0].execute(
    { query: 'port' },
    { signal: new AbortController().signal }
  );
  assert.equal(viaFunction.results[0].title, 'port 5 true');
});

test('checkToolInput and splitParts', () => {
  const schema = {
    type: 'object',
    properties: {
      a: { type: 'string', minLength: 1, maxLength: 3 },
      n: { type: 'integer', minimum: 1, maximum: 2 },
    },
    required: ['a'],
  };
  assert.equal(webmcp.checkToolInput(schema, { a: 'x' }), null);
  assert.match(webmcp.checkToolInput(schema, {}), /required/);
  assert.match(webmcp.checkToolInput(schema, { a: 'xxxx' }), /at most 3/);
  assert.match(webmcp.checkToolInput(schema, { a: 'x', n: 3 }), /2 or less/);
  assert.match(webmcp.checkToolInput(schema, { a: 'x', b: 1 }), /Unknown input/);
  assert.match(webmcp.checkToolInput(schema, []), /JSON object/);
  assert.deepEqual(webmcp.splitParts(''), ['']);
  assert.deepEqual(webmcp.splitParts('one two three', 300), ['one two three']);
  const parts = webmcp.splitParts('a'.repeat(700), 300);
  assert.deepEqual(
    parts.map((part) => part.length),
    [300, 300, 100]
  );
});

test('React: the webmcp prop registers in the browser, renders nothing on the server, unregisters on unmount', async () => {
  const React = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { createRoot } = await import('react-dom/client');
  const { MagicEditorXContent, useWebMcpTools } = await import('../shared/frameworks/react.mjs');
  assert.equal(typeof useWebMcpTools, 'function');
  const entry = entries.find((item) => item.slug === 'harbour-pass');
  const doc = docOf('harbour-pass');
  assert.equal(
    renderToString(
      React.createElement(MagicEditorXContent, { value: entry.body, webmcp: { document: doc } })
    ),
    renderToString(React.createElement(MagicEditorXContent, { value: entry.body })),
    'server output is unchanged'
  );
  assert.deepEqual(await toolNames(), [], 'server rendering registers nothing');
  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  reactRoot.render(
    React.createElement(MagicEditorXContent, { value: entry.body, webmcp: { document: doc, prefix: 'r.' } })
  );
  await waitFor(
    async () => (await toolNames()).join() === 'r.list-links,r.read-article,r.show-link',
    'React registered'
  );
  reactRoot.unmount();
  await waitFor(async () => (await toolNames()).length === 0, 'React unregistered');
  container.remove();
});

test('Vue: the webmcp prop registers after mount, never during SSR, and unregisters on unmount', async () => {
  const { createApp, createSSRApp, h } = await import('vue');
  const { renderToString } = await import('vue/server-renderer');
  const { MagicEditorXContent, useWebMcpTools } = await import('../shared/frameworks/vue.mjs');
  assert.equal(typeof useWebMcpTools, 'function');
  const entry = entries.find((item) => item.slug === 'harbour-pass');
  const doc = docOf('harbour-pass');
  const html = await renderToString(
    createSSRApp({ render: () => h(MagicEditorXContent, { value: entry.body, webmcp: { document: doc } }) })
  );
  assert.match(html, /Getting around|ferr/i);
  assert.deepEqual(await toolNames(), [], 'SSR registers nothing');
  const container = document.createElement('div');
  document.body.append(container);
  const app = createApp({
    render: () => h(MagicEditorXContent, { value: entry.body, webmcp: { document: doc, prefix: 'v.' } }),
  });
  app.mount(container);
  await waitFor(
    async () => (await toolNames()).join() === 'v.list-links,v.read-article,v.show-link',
    'Vue registered'
  );
  app.unmount();
  await waitFor(async () => (await toolNames()).length === 0, 'Vue unregistered');
  container.remove();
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
  'the declarations type-check and the tools fit WebMCP.ModelContextTool of webmcp-types',
  { skip: tscPath ? false : 'typescript is not installed in this tree (it comes with @strapi/sdk-plugin)' },
  () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mex-webmcp-types-'));
    try {
      writeFileSync(
        path.join(dir, 'usage.ts'),
        `import type {} from 'webmcp-types';
import { registerWebMcpTools, webMcpArticleTools, registerSiteTools } from 'magic-editor-x/webmcp';
import type { WebMcpRegistration } from 'magic-editor-x/webmcp';
import { useWebMcpTools as useReact } from 'magic-editor-x/react';
import { useWebMcpTools as useVue } from 'magic-editor-x/vue';

declare const doc: Record<string, unknown>;
const tools = webMcpArticleTools(doc, { prefix: 'news.', titles: { readArticle: 'Artikel lesen' } });
export const forBrowser: WebMCP.ModelContextTool[] = tools ?? [];
export const run = async (): Promise<WebMcpRegistration> => {
  const controller = new AbortController();
  await registerSiteTools({ search: { url: '/search.json' }, signal: controller.signal });
  return registerWebMcpTools({ document: doc, signal: controller.signal, exposedTo: ['https://partner.example.test'] });
};
export const react = () => useReact({ document: doc, format: 'text' });
export const vue = () => useVue(() => ({ document: doc })).value?.status;
// @ts-expect-error format is markdown or text
webMcpArticleTools(doc, { format: 'html' });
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
            jsx: 'react',
            skipLibCheck: false,
            baseUrl: '.',
            types: [],
            paths: {
              'magic-editor-x/webmcp': [path.join(root, 'types/webmcp.d.ts')],
              'magic-editor-x/react': [path.join(root, 'types/react.d.ts')],
              'magic-editor-x/vue': [path.join(root, 'types/vue.d.ts')],
              react: [path.join(root, 'node_modules/@types/react/index.d.ts')],
              vue: [path.join(root, 'node_modules/vue/dist/vue.d.ts')],
              'webmcp-types': [path.join(root, 'node_modules/webmcp-types/index.d.ts')],
            },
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
