// 2.28 WebMCP in a real browser: headless Chromium from Playwright with the WebMCP feature
// (`--enable-features=WebMCP`, the switch behind chrome://flags/#enable-webmcp-testing) loads the
// reference front end (examples/agentic-site) and an agent's side of the API calls the tools:
// `document.modelContext.getTools()` and `executeTool()`. Synthetic fixtures, 127.0.0.1 only.
//
// Run: npm run test:webmcp-browser (needs `npx playwright install chromium`). When the browser has
// no `document.modelContext`, every test is skipped with the reason; nothing is reported as passed.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { appendFileSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import * as agentic from '../../shared/agentic/index.mjs';
import * as render from '../../shared/render/index.mjs';
import { createSite, toNodeListener } from '../../examples/agentic-site/site.mjs';

const BASE = 'https://www.example.test';
const { entries, offers, sections } = JSON.parse(
  readFileSync(new URL('../../examples/agentic-site/fixtures/articles.json', import.meta.url), 'utf8')
);
const script = readFileSync(new URL('../../shared/webmcp/index.mjs', import.meta.url), 'utf8');
const { handle } = createSite({
  agentic,
  render,
  entries,
  offers,
  sections,
  baseUrl: BASE,
  webmcp: { script },
  now: () => Date.parse('2026-12-01T12:00:00Z'),
});

const listener = toNodeListener(handle);
let frameOrigin = '';
const server = http.createServer((req, res) => {
  if (req.url !== '/frame-host') return listener(req, res);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(
    `<!doctype html><title>Host</title><iframe src="${frameOrigin}/articles/harbour-tours" allow="tools"></iframe>`
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
// The same site on a second port: another origin, for the cross-origin frame test. The first
// port also answers /frame-host, a page that embeds an article of the second one.
const frameServer = http.createServer(toNodeListener(handle));
await new Promise((resolve) => frameServer.listen(0, '127.0.0.1', resolve));
frameOrigin = `http://127.0.0.1:${frameServer.address().port}`;

let browser = null;
let launchProblem = '';
try {
  browser = await chromium.launch({ headless: true, args: ['--enable-features=WebMCP'] });
} catch (error) {
  launchProblem = `Chromium could not start: ${String(error && error.message).split('\n')[0]}`;
}

/** Opens a page and waits until the demo's page script has finished registering. */
const open = async (path, { headers } = {}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (headers)
    await page.route(`${origin}/**`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    });
  await page.goto(`${origin}${path}`);
  await page.waitForFunction(() => document.documentElement.dataset.webmcpSite !== undefined, null, {
    timeout: 10000,
  });
  return { page, close: () => context.close() };
};

/** Calls a tool the way an agent does: getTools(), then executeTool() with a Tool object. */
const call = (page, name, input = {}) =>
  page.evaluate(
    async ([toolName, toolInput]) => {
      const tools = await document.modelContext.getTools();
      const tool = tools.find((item) => item.name === toolName);
      if (!tool) return { missing: toolName };
      return JSON.parse(await document.modelContext.executeTool(tool, toolInput));
    },
    [name, input]
  );

let support = launchProblem;
if (browser) {
  const { page, close } = await open('/');
  const availability = await page.evaluate(() => document.documentElement.dataset.webmcp);
  await close();
  if (availability !== 'available')
    support = `Chromium ${browser.version()} has no usable document.modelContext (${availability})`;
}
const skip = support || false;
const report = skip
  ? `WebMCP browser tests skipped: ${skip}`
  : `WebMCP browser: Chromium ${browser.version()} (headless, --enable-features=WebMCP)`;
console.log(report);
// In GitHub Actions the browser and the outcome go to the job summary as well.
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);

test.after(async () => {
  if (browser) await browser.close();
  server.close();
  frameServer.close();
});

test(
  'an article page registers the article and site tools; getTools() lists them with spec annotations',
  { skip },
  async () => {
    const { page, close } = await open('/articles/harbour-pass');
    const state = await page.evaluate(() => ({ ...document.documentElement.dataset }));
    assert.equal(state.webmcpArticle, 'registered');
    assert.equal(state.webmcpSite, 'registered');
    const tools = await page.evaluate(async () =>
      (await document.modelContext.getTools()).map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        annotations: tool.annotations,
        inputSchema: typeof tool.inputSchema === 'string' ? JSON.parse(tool.inputSchema) : tool.inputSchema,
      }))
    );
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [
      'list-links',
      'list-sections',
      'read-article',
      'search-articles',
      'show-link',
    ]);
    const read = tools.find((tool) => tool.name === 'read-article');
    assert.equal(read.title, 'Read article');
    assert.equal(read.annotations.readOnlyHint, true);
    assert.equal(read.annotations.consequentialHint, false);
    assert.equal(read.inputSchema.properties.format.enum.join(), 'markdown,text');
    const show = tools.find((tool) => tool.name === 'show-link');
    assert.equal(show.annotations.readOnlyHint, false);
    assert.equal(show.annotations.consequentialHint, false);
    for (const tool of tools) assert.ok(tool.description.length <= 500, tool.name);
    await close();
  }
);

test(
  'read-article answers with the article as the reader sees it and the sponsorship disclosure',
  { skip },
  async () => {
    const { page, close } = await open('/articles/harbour-pass');
    const answer = await call(page, 'read-article', {});
    assert.equal(answer.title, 'Getting around the harbour');
    assert.equal(answer.url, `${BASE}/articles/harbour-pass`);
    assert.equal(answer.access, 'free');
    assert.equal(answer.format, 'markdown');
    assert.equal(answer.parts, 1);
    assert.ok(answer.content.length > 50);
    assert.match(answer.advertising.note, /paid placements/);
    assert.deepEqual(answer.advertising.placements, [
      { disclosure: 'Sponsored', advertiser: 'Example Ferry App' },
    ]);
    const text = await call(page, 'read-article', { format: 'text' });
    assert.equal(text.format, 'text');
    assert.doesNotMatch(text.content, /\]\(/);
    await close();
  }
);

test('a paywalled article answers with its free preview only', { skip }, async () => {
  const { page, close } = await open('/articles/container-logistics');
  const answer = await call(page, 'read-article', {});
  assert.equal(answer.access, 'preview');
  assert.match(answer.note, /free preview/);
  const reader = await page.evaluate(() => document.querySelector('article').textContent);
  for (const line of answer.content.split('\n').filter((item) => item.startsWith('Every box')))
    assert.ok(reader.includes(line), 'the preview is what the page shows');
  assert.ok(answer.content.length < 400);
  await close();
});

test('list-links marks the paid link; show-link focuses it and never navigates', { skip }, async () => {
  const { page, close } = await open('/articles/harbour-pass');
  const links = await call(page, 'list-links', {});
  const app = links.items.find((item) => item.url === 'https://ferry-app.example.test/download');
  assert.equal(app.sponsored, true);
  assert.ok(links.items.some((item) => item.url === `${BASE}/berths/book` && !item.sponsored));
  assert.ok(links.advertising, 'the disclosure is in the list answer too');

  const before = page.url();
  const shown = await call(page, 'show-link', { url: `${BASE}/berths/book` });
  assert.equal(shown.opened, false);
  assert.equal(page.url(), before);
  assert.equal(shown.onPage, true);
  const focused = await page.evaluate(
    () => document.activeElement && document.activeElement.getAttribute('href')
  );
  assert.ok(focused && focused.endsWith('/berths/book'), `focused ${focused}`);

  const unknown = await call(page, 'show-link', { url: 'https://evil.example.test/' });
  assert.equal(unknown.error.code, 'unknown_link');
  const invalid = await call(page, 'show-link', { url: 42 });
  assert.equal(invalid.error.code, 'invalid_input');
  const extra = await call(page, 'read-article', { part: 1, secret: 'x' });
  assert.equal(extra.error.code, 'invalid_input');
  assert.equal(page.url(), before);
  await close();
});

test(
  'search-articles and list-sections call the public endpoints and return site links only',
  { skip },
  async () => {
    const { page, close } = await open('/');
    const tools = await page.evaluate(async () =>
      (await document.modelContext.getTools()).map((tool) => tool.name)
    );
    assert.deepEqual(
      tools.sort(),
      ['list-sections', 'search-articles'],
      'the index page has no article tools'
    );
    const found = await call(page, 'search-articles', { query: 'harbour', limit: 2 });
    assert.equal(found.query, 'harbour');
    assert.equal(found.results.length, 2);
    for (const result of found.results) assert.ok(result.url.startsWith(`${origin}/articles/`), result.url);
    const listed = await call(page, 'list-sections', {});
    assert.deepEqual(
      listed.sections.map((item) => item.name),
      ['History', 'Visit', 'Logistics']
    );
    const empty = await call(page, 'search-articles', { query: '' });
    assert.equal(empty.error.code, 'invalid_input');
    await close();
  }
);

test('aborting the signal unregisters the tools (single-page app navigation)', { skip }, async () => {
  const { page, close } = await open('/articles/harbour-tours');
  const names = await page.evaluate(async () => {
    const { registerWebMcpTools, readAgenticDocument } = await import('/assets/webmcp.mjs');
    const controller = new AbortController();
    const result = await registerWebMcpTools({
      document: readAgenticDocument(),
      prefix: 'spa.',
      signal: controller.signal,
    });
    const during = (await document.modelContext.getTools()).map((tool) => tool.name);
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const after = (await document.modelContext.getTools()).map((tool) => tool.name);
    return { status: result.status, during, after };
  });
  assert.equal(names.status, 'registered');
  assert.ok(names.during.includes('spa.read-article'));
  assert.ok(!names.after.some((name) => name.startsWith('spa.')));
  assert.ok(names.after.includes('read-article'), 'the page tools stay');
  await close();
});

test('Permissions-Policy: tools=() turns the tools off', { skip }, async () => {
  const { page, close } = await open('/articles/harbour-pass', {
    headers: { 'permissions-policy': 'tools=()' },
  });
  const state = await page.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.equal(state.webmcp, 'not-allowed');
  assert.equal(state.webmcpSite, 'not-allowed');
  assert.equal(state.webmcpArticle, 'not-allowed');
  await close();
});

test(
  'a cross-origin frame keeps its tools unless it names the top origin in exposedTo',
  { skip },
  async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(`${origin}/frame-host`);
    const frame = page.frames().find((item) => item.url().startsWith(frameOrigin));
    await frame.waitForFunction(() => document.documentElement.dataset.webmcpArticle !== undefined, null, {
      timeout: 10000,
    });
    assert.equal(await frame.evaluate(() => document.documentElement.dataset.webmcpArticle), 'registered');
    const visible = () =>
      page.evaluate(
        async (from) =>
          (await document.modelContext.getTools({ fromOrigins: [from] })).map((tool) => tool.name),
        frameOrigin
      );
    assert.deepEqual(await visible(), [], 'without exposedTo the top page sees none of the frame tools');

    const status = await frame.evaluate(async (top) => {
      const { registerWebMcpTools, readAgenticDocument } = await import('/assets/webmcp.mjs');
      return (
        await registerWebMcpTools({ document: readAgenticDocument(), prefix: 'shared.', exposedTo: [top] })
      ).status;
    }, origin);
    assert.equal(status, 'registered');
    const names = await visible();
    assert.ok(names.includes('shared.read-article'), names.join());
    assert.ok(!names.includes('read-article'), 'only the tools that opted in');
    const answer = await page.evaluate(async (from) => {
      const tools = await document.modelContext.getTools({ fromOrigins: [from] });
      const tool = tools.find((item) => item.name === 'shared.read-article');
      return JSON.parse(await document.modelContext.executeTool(tool, {}));
    }, frameOrigin);
    assert.equal(answer.title, 'Harbour tours compared');
    await context.close();
  }
);
