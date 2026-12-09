// Discoverability (2.25) end to end on a real Strapi (tests/paywall-host/host.mjs: SQLite, random
// secrets, loopback only, users-permissions, GraphQL, i18n). Synthetic entries only.
//
// - `POST /api/magic-editor-x/agentic/visits`: anonymous, users-permissions users, read-only tokens
//   and custom tokens without the action are refused; a token with
//   `plugin::magic-editor-x.agentic.visit` (also through `reportCrawlerVisit`) adds one to
//   `crawler_visit:<name>`; no counter key holds a User-Agent, an IP or a URL.
// - `api.noindex`: `X-Robots-Tag: noindex` on `?mex=` responses, not on the stored JSON.
// - `?mex=html&mexHeadingIds=true` and GraphQL `notesRendered(headingIds: true)`: stable anchors.
// - IndexNow: publish and unpublish submit the public page URL to the fixed endpoint; drafts and
//   types without a Magic Editor X field do not, and neither does `api::memo.memo` while the Public
//   role cannot `find` it (also when `contentTypes` lists it); a grant and a revoke through Strapi
//   take effect at once. The global fetch is replaced before Strapi boots:
//   loopback requests pass, the IndexNow endpoint is answered here (202), and every other request
//   fails, so nothing leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { startHost, apiClient } from './host.mjs';
import { reportCrawlerVisit } from '../../shared/agentic/index.mjs';

const UID = 'api::article.article';
const MEMO = 'api::memo.memo';
const BASE = '/api/magic-editor-x/agentic';
const KEY = 'synthetic-indexnow-key-2025';
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const GPTBOT_UA =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)';

const submissions = [];
const blocked = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url === ENDPOINT) {
    submissions.push({ method: init.method, headers: init.headers, body: JSON.parse(init.body) });
    return new Response(null, { status: 202 });
  }
  const { hostname } = new URL(url);
  if (hostname === '127.0.0.1' || hostname === 'localhost') return realFetch(input, init);
  blocked.push(url);
  throw new TypeError('outgoing request blocked by the test');
};

const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });
const NOTES = value(
  { id: 'h-intro', type: 'header', data: { text: 'Intro', level: 2 } },
  para('n1', 'Open synthetic notes.')
);

let host;
let api;
const tokens = {};

/**
 * Sends the IndexNow URLs collected so far and returns the new submissions.
 * @returns {Promise<Array<{ body: { host: string, key: string, urlList: string[] } }>>} Submissions.
 */
const flushIndexNow = async () => {
  const before = submissions.length;
  await host.app.plugin('magic-editor-x').service('index-now').flush();
  return submissions.slice(before);
};

test.before(async () => {
  host = await startHost({
    memo: true,
    api: { noindex: true },
    agentic: {
      analytics: { enabled: true, retentionDays: 30, clicks: true },
      indexNow: { enabled: true, key: KEY },
    },
  });
  api = apiClient(host.baseUrl);
  const { app } = host;
  const roles = app.db.query('plugin::users-permissions.role');
  const permissions = app.db.query('plugin::users-permissions.permission');
  const publicRole = (await roles.findOne({ where: { type: 'public' } })).id;
  const authenticated = (await roles.findOne({ where: { type: 'authenticated' } })).id;
  for (const action of ['api::article.article.find', 'api::article.article.findOne'])
    await permissions.create({ data: { action, role: publicRole } });
  // Even a role that is granted the action cannot report visits: the handler wants an API token.
  await permissions.create({ data: { action: 'plugin::magic-editor-x.agentic.visit', role: authenticated } });
  const user = await app.db.query('plugin::users-permissions.user').create({
    data: {
      username: `visitor-${randomBytes(3).toString('hex')}`,
      email: `${randomBytes(4).toString('hex')}@example.test`,
      provider: 'local',
      confirmed: true,
      blocked: false,
      role: authenticated,
    },
  });
  tokens.user = await app.plugin('users-permissions').service('jwt').issue({ id: user.id });
  const apiTokens = app.service('admin::api-token');
  const create = async (name, type, permissionsList) =>
    (
      await apiTokens.create({
        name: `${name}-${randomBytes(3).toString('hex')}`,
        type,
        lifespan: null,
        description: '',
        ...(permissionsList ? { permissions: permissionsList } : {}),
      })
    ).accessKey;
  tokens.readOnly = await create('read-only', 'read-only');
  tokens.other = await create('other', 'custom', ['plugin::magic-editor-x.agentic.conversion']);
  tokens.visits = await create('visits', 'custom', ['plugin::magic-editor-x.agentic.visit']);
  tokens.full = await create('full', 'full-access');
});

test.after(async () => {
  if (host) await host.destroy();
  globalThis.fetch = realFetch;
});

test('visits: only an API token with the visit action counts; nothing personal is stored', async () => {
  const post = (body, options = {}) => api('POST', `${BASE}/visits`, { body, ...options });
  const anonymous = await post({ crawler: 'gptbot' }, { headers: { 'user-agent': GPTBOT_UA } });
  assert.ok([401, 403].includes(anonymous.status), `anonymous: ${anonymous.status}`);
  assert.equal(
    (await post({ crawler: 'gptbot' }, { token: tokens.user })).status,
    403,
    'users-permissions user'
  );
  assert.equal(
    (await post({ crawler: 'gptbot' }, { token: tokens.readOnly })).status,
    403,
    'read-only token'
  );
  assert.equal(
    (await post({ crawler: 'gptbot' }, { token: tokens.other })).status,
    403,
    'custom token without it'
  );
  assert.equal(
    (await post({ crawler: 'gptbot', userAgent: GPTBOT_UA }, { token: tokens.visits })).status,
    400
  );
  assert.equal((await post({ crawler: 'unknownbot' }, { token: tokens.visits })).status, 400);
  assert.equal((await post({ crawler: 'claudebot' }, { token: tokens.full })).status, 204);

  // The front-end helper against the real route.
  const reported = await reportCrawlerVisit({
    userAgent: GPTBOT_UA,
    strapiUrl: host.baseUrl,
    token: tokens.visits,
  });
  assert.deepEqual(reported, { crawler: 'gptbot', reported: true, status: 204 });
  const person = await reportCrawlerVisit({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0',
    strapiUrl: host.baseUrl,
    token: tokens.visits,
  });
  assert.deepEqual(person, { crawler: null, reported: false });

  const summary = await host.app.plugin('magic-editor-x').service('agentic-analytics').summary({ days: 1 });
  assert.deepEqual(summary.crawlerVisits, { claudebot: 1, gptbot: 1 });
  assert.equal(summary.totals.crawler_visit, 2);
  const rows = await host.app.db.connection('magic_editor_x_counters').where('key', 'like', 'agentic:%');
  for (const row of rows) {
    assert.match(row.key, /^agentic:\d{4}-\d{2}-\d{2}:[a-z_]+(?::[a-z0-9.-]+)?$/);
    assert.ok(!/127\.0\.0\.1|mozilla|gptbot\/|openai\.com|example\.test/i.test(row.key), row.key);
  }
});

test('IndexNow: publish and unpublish submit the page URL; drafts and other types do not', async () => {
  const docs = host.app.documents(UID);
  const draft = await docs.create({
    locale: 'en',
    data: { title: 'IndexNow guide', slug: 'indexnow-guide', notes: NOTES },
  });
  await docs.update({ documentId: draft.documentId, locale: 'en', data: { title: 'IndexNow guide 2' } });
  assert.deepEqual(await flushIndexNow(), [], 'draft saves are not submitted');

  await docs.publish({ documentId: draft.documentId, locale: 'en' });
  const published = await flushIndexNow();
  assert.equal(published.length, 1);
  assert.equal(published[0].method, 'POST');
  assert.deepEqual(published[0].body, {
    host: 'www.example.test',
    key: KEY,
    urlList: ['https://www.example.test/articles/indexnow-guide'],
  });

  await host.app.documents('api::shelf.shelf').create({ data: { name: 'Shelf without editor field' } });
  assert.deepEqual(await flushIndexNow(), [], 'types without a Magic Editor X field are skipped');

  await docs.unpublish({ documentId: draft.documentId, locale: 'en' });
  const removed = await flushIndexNow();
  assert.deepEqual(removed[0].body.urlList, ['https://www.example.test/articles/indexnow-guide']);
  assert.deepEqual(blocked, [], 'no other outgoing request');
});

test('IndexNow: a type the Public role cannot find is never submitted, also when contentTypes lists it', async () => {
  const memos = host.app.documents(MEMO);
  const { config } = host.app;
  const typesPath = 'plugin::magic-editor-x.agentic.indexNow.contentTypes';
  const original = config.get(typesPath);
  const save = (title) => memos.update({ documentId: memo.documentId, data: { title } });
  const memo = await memos.create({
    data: { title: 'Internal plan', slug: 'internal-memo-plan', body: NOTES },
  });
  await save('Internal plan 2');
  assert.deepEqual(await flushIndexNow(), [], 'the Public role cannot find memos');

  config.set(typesPath, [MEMO, UID]);
  try {
    await save('Internal plan 3');
    assert.deepEqual(await flushIndexNow(), [], 'contentTypes never widens the rule');

    // Control: a grant through Strapi counts at once (the cached answer is dropped on the write) ...
    const permissions = host.app.db.query('plugin::users-permissions.permission');
    const role = await host.app.db
      .query('plugin::users-permissions.role')
      .findOne({ where: { type: 'public' } });
    const grant = await permissions.create({ data: { action: `${MEMO}.find`, role: role.id } });
    await save('Internal plan 4');
    const granted = await flushIndexNow();
    assert.equal(granted.length, 1);
    assert.deepEqual(granted[0].body.urlList, ['https://www.example.test/articles/internal-memo-plan']);

    // ... and so does the revoke.
    await permissions.delete({ where: { id: grant.id } });
    await save('Internal plan 5');
    assert.deepEqual(await flushIndexNow(), [], 'revoked: nothing is submitted');
  } finally {
    config.set(typesPath, original);
  }
  await memos.delete({ documentId: memo.documentId });
  assert.deepEqual(await flushIndexNow(), [], 'deleting an internal entry is not announced');
  assert.deepEqual(blocked, [], 'no other outgoing request');
});

test('?mex=html: X-Robots-Tag noindex (api.noindex) and stable heading ids on request', async () => {
  const docs = host.app.documents(UID);
  const entry = await docs.create({
    locale: 'en',
    data: { title: 'Anchors', slug: 'anchors', notes: NOTES },
  });
  await docs.publish({ documentId: entry.documentId, locale: 'en' });
  await flushIndexNow();
  const url = `/api/articles/${entry.documentId}`;

  const stored = await api('GET', url);
  assert.equal(stored.status, 200);
  assert.equal(stored.headers.get('x-robots-tag'), null, 'stored JSON is not a representation');

  const plain = await api('GET', `${url}?mex=html`);
  assert.equal(plain.status, 200);
  assert.equal(plain.headers.get('x-robots-tag'), 'noindex');
  assert.doesNotMatch(plain.body.data.notes, /id="mex-h-/, 'default unchanged (no table of contents)');

  const anchored = await api('GET', `${url}?mex=html&mexHeadingIds=true`);
  assert.equal(anchored.status, 200);
  assert.match(anchored.body.data.notes, /<h2 id="mex-h-h-intro" class="mex-header">Intro<\/h2>/);
  assert.equal(anchored.body.data.notes.replace(' id="mex-h-h-intro"', ''), plain.body.data.notes);

  for (const mex of ['markdown', 'digest'])
    assert.equal((await api('GET', `${url}?mex=${mex}`)).headers.get('x-robots-tag'), 'noindex', mex);
  assert.equal((await api('GET', `${url}?mex=html&mexHeadingIds=yes`)).status, 400);

  const gql = await api('POST', '/graphql', {
    body: {
      query: `{ articles(filters: { slug: { eq: "anchors" } }) { on: notesRendered(format: HTML, headingIds: true) off: notesRendered(format: HTML) md: notesRendered(format: MARKDOWN, headingIds: true) } }`,
    },
  });
  assert.equal(gql.status, 200, gql.text);
  const [article] = gql.body.data.articles;
  assert.match(article.on, /<h2 id="mex-h-h-intro"/);
  assert.doesNotMatch(article.off, /id="mex-h-/);
  assert.doesNotMatch(article.md, /mex-h-/, 'Markdown ignores the argument');
});
