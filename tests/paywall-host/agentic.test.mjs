// Agentic manifest, feeds and analytics (2.24) end to end on a real Strapi (tests/paywall-host/host.mjs:
// SQLite, random secrets, loopback only, users-permissions, GraphQL, i18n). Synthetic entries with
// sponsored blocks before and after a paywall break, an expired and a paused campaign, campaign
// keys that must never be stored, and a draft-only entry. Proves the feeds show only active,
// public, published, pre-paywall campaigns with their disclosure, the manifest is valid and
// cacheable (ETag/304), the public routes are rate limited, clicks and server-side conversions
// are counted, and the counters hold no IP, user agent or other personal data.
import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { startHost, apiClient } from './host.mjs';
import { validateAgentic } from '../../shared/agentic/index.mjs';

const UID = 'api::article.article';
const BASE = '/api/magic-editor-x/agentic';
const UA =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)';

const ad = (id, extra = {}) => ({
  id,
  type: 'sponsored',
  data: {
    _mex: 1,
    campaignId: `campaign-${id}`,
    advertiser: 'Example Hosting',
    headline: `Headline ${id}`,
    url: 'https://hosting.example.test/cloud',
    status: 'active',
    startsAt: '2020-01-01T00:00:00Z',
    endsAt: '2099-12-31T23:59:59Z',
    budget: 'BUDGET-9999',
    targeting: { region: 'TARGET-REGION' },
    ...extra,
  },
});
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });

let host;
let api;
let fullToken;

test.before(async () => {
  host = await startHost({
    agentic: {
      allowHttpLocalhost: true,
      manifest: { enabled: true, siteName: 'Example', markdown: '{path}.md', disclosure: 'Ads are marked.' },
      feeds: {
        offers: { enabled: true },
        sponsored: { enabled: true, sources: [{ uid: UID }] },
        pageSize: 1,
        maxAge: 60,
        rateLimit: { max: 25, windowSeconds: 60 },
      },
      analytics: { enabled: true, retentionDays: 30, clicks: true },
    },
  });
  api = apiClient(host.baseUrl);
  const { app } = host;
  const roles = app.db.query('plugin::users-permissions.role');
  const permissions = app.db.query('plugin::users-permissions.permission');
  const publicRole = (await roles.findOne({ where: { type: 'public' } })).id;
  for (const action of ['api::article.article.find', 'api::article.article.findOne'])
    await permissions.create({ data: { action, role: publicRole } });
  fullToken = (
    await app.service('admin::api-token').create({
      name: 'agentic-full',
      type: 'full-access',
      lifespan: null,
      description: '',
    })
  ).accessKey;

  const docs = app.documents(UID);
  const live = await docs.create({
    locale: 'en',
    data: {
      title: 'Hosting guide',
      slug: 'hosting-guide',
      body: value(
        para('p1', 'Free intro.'),
        ad('live'),
        ad('second', { headline: 'Second headline' }),
        ad('expired', { endsAt: '2020-06-01T00:00:00Z' }),
        ad('paused', { status: 'inactive' }),
        { id: 'pw', type: 'paywall', data: { _mex: 1 } },
        ad('gated', { headline: 'SECRET gated campaign' }),
        para('s1', 'SECRET premium text')
      ),
    },
  });
  await docs.publish({ documentId: live.documentId, locale: 'en' });
  await docs.create({
    locale: 'en',
    data: { title: 'Draft only', slug: 'draft-only', body: value(ad('draft')) },
  });
});

test.after(async () => {
  if (host) await host.destroy();
});

test('stored values never keep campaign-private keys', async () => {
  const rows = await host.app.db.query(UID).findMany({ select: ['body'] });
  const text = JSON.stringify(rows);
  assert.ok(!/BUDGET-9999|TARGET-REGION/.test(text), 'budget and targeting are dropped on save');
});

test('manifest: valid, public URLs only, ETag and 304', async () => {
  const response = await api('GET', `${BASE}/manifest`);
  assert.equal(response.status, 200);
  assert.deepEqual(validateAgentic(response.body, 'manifest'), []);
  assert.equal(response.body.site.url, 'https://www.example.test');
  assert.match(response.body.feeds.offers, /\/api\/magic-editor-x\/agentic\/feeds\/offers$/);
  assert.match(response.body.feeds.sponsored, /\/api\/magic-editor-x\/agentic\/feeds\/sponsored$/);
  assert.equal(response.headers.get('cache-control'), 'public, max-age=60');
  assert.ok(!/premium|full-access|monthly-pass|BUDGET/.test(response.text));
  const etag = response.headers.get('etag');
  assert.ok(etag);
  // node:http, not fetch: fetch adds `Cache-Control: no-cache` to conditional requests (Fetch
  // standard, cache mode no-store), and a no-cache request is never answered with 304.
  const again = await new Promise((resolve, reject) => {
    const request = http.get(
      `${host.baseUrl}${BASE}/manifest`,
      { headers: { 'if-none-match': etag } },
      (res) => {
        res.resume();
        resolve({ status: res.statusCode });
      }
    );
    request.on('error', reject);
  });
  assert.equal(again.status, 304);
});

test('offer feed: the available paywall offer', async () => {
  const response = await api('GET', `${BASE}/feeds/offers`);
  assert.equal(response.status, 200);
  assert.deepEqual(validateAgentic(response.body, 'feed'), []);
  assert.deepEqual(
    response.body.items.map((item) => item.id),
    ['monthly-pass']
  );
  assert.equal((await api('GET', `${BASE}/feeds/offers?page=x`)).status, 400);
});

test('sponsored feed: active, published, pre-paywall campaigns with disclosure; paginated', async () => {
  const first = await api('GET', `${BASE}/feeds/sponsored`);
  assert.equal(first.status, 200);
  assert.deepEqual(validateAgentic(first.body, 'feed'), []);
  assert.deepEqual(first.body.page, { number: 1, size: 1, total: 2, pages: 2 });
  const second = await api('GET', `${BASE}/feeds/sponsored?page=2`);
  const items = [...first.body.items, ...second.body.items];
  assert.deepEqual(items.map((item) => item.sponsorship.campaignId).sort(), [
    'campaign-live',
    'campaign-second',
  ]);
  for (const item of items) {
    assert.equal(item.sponsorship.paid, true);
    assert.equal(item.sponsorship.disclosure, 'Sponsored');
    assert.equal(item.source.url, 'https://www.example.test/articles/hosting-guide');
    assert.ok(item.actions.every((action) => action.sponsored === true));
  }
  const text = first.text + second.text;
  for (const forbidden of [
    'SECRET',
    'BUDGET',
    'TARGET-REGION',
    'campaign-expired',
    'campaign-paused',
    'campaign-draft',
  ])
    assert.ok(!text.includes(forbidden), `feed leaked ${forbidden}`);
});

test('clicks, conversions and reads are counted without personal data', async () => {
  assert.equal((await api('GET', '/api/articles?mex=agent', { headers: { 'user-agent': UA } })).status, 200);
  assert.equal((await api('GET', '/api/articles?mex=markdown')).status, 200);
  const click = (body) => api('POST', `${BASE}/events`, { body, headers: { 'user-agent': UA } });
  assert.equal((await click({ type: 'offer_click', offer: 'monthly-pass' })).status, 204);
  assert.equal((await click({ type: 'sponsored_click', campaign: 'campaign-live' })).status, 204);
  assert.equal((await click({ type: 'sponsored_click', campaign: 'campaign-expired' })).status, 204);
  assert.equal((await click({ type: 'conversion', offer: 'monthly-pass' })).status, 400);

  const conversion = { type: 'payment_completed', offer: 'monthly-pass' };
  const anonymous = await api('POST', `${BASE}/conversions`, { body: conversion });
  assert.ok([401, 403].includes(anonymous.status), `anonymous conversion: ${anonymous.status}`);
  assert.equal(
    (await api('POST', `${BASE}/conversions`, { body: conversion, token: fullToken })).status,
    204
  );

  const analytics = host.app.plugin('magic-editor-x').service('agentic-analytics');
  const summary = await analytics.summary({ days: 1 });
  assert.equal(summary.totals.agent_request, 1);
  assert.equal(summary.totals.markdown_request, 1);
  assert.ok(summary.totals.manifest_request >= 1);
  assert.equal(summary.crawlers.gptbot, 1, 'reads by the crawler (clicks are not reads)');
  assert.deepEqual(summary.offers['monthly-pass'], { offer_click: 1, payment_completed: 1 });
  assert.deepEqual(summary.campaigns, { 'campaign-live': { sponsored_click: 1 } });
  assert.ok(!summary.totals.impression, 'no impressions exist');

  const rows = await host.app.db.connection('magic_editor_x_counters').where('key', 'like', 'agentic:%');
  assert.ok(rows.length > 0);
  for (const row of rows) {
    assert.match(row.key, /^agentic:\d{4}-\d{2}-\d{2}:[a-z_]+(?::[a-z0-9.-]+)?$/);
    assert.ok(!/127\.0\.0\.1|mozilla|gptbot\/|openai\.com/i.test(row.key), row.key);
  }
});

test('analytics read route needs an admin with analytics.read', async () => {
  const response = await api('GET', '/magic-editor-x/agentic/analytics');
  assert.equal(response.status, 401);
});

test('public routes are rate limited per client (429 with Retry-After)', async () => {
  let limited = null;
  for (let index = 0; index < 30 && !limited; index += 1) {
    const response = await api('GET', `${BASE}/feeds/offers`);
    if (response.status === 429) limited = response;
  }
  assert.ok(limited, 'the limit applies');
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
});
