// Agentic manifest, feeds and analytics (2.24) on a fake Strapi with the real services: off by
// default, the anonymous view only (nothing after a paywall cut, no private fields, no types the
// Public role cannot find), active campaigns only, the disclosure on every sponsored item, no
// budgets or targeting, valid MAW, pagination, ETag/304, rate limiting, click and conversion
// rules, and counters that hold no personal data. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { validateAgentic } from '../shared/agentic/index.mjs';
import { crawlerOf, KNOWN_CRAWLERS } from '../shared/agentic/crawlers.mjs';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const createAgentic = require('../server/src/services/agentic.js');
const createPaywall = require('../server/src/services/paywall.js');
const createFeeds = require('../server/src/services/agentic-feeds.js');
const createAnalytics = require('../server/src/services/agentic-analytics.js');
const createController = require('../server/src/controllers/agentic.js');
const routes = require('../server/src/routes/index.js');
const { ACTIONS, ACTION_DEFINITIONS } = require('../server/src/permissions.js');

const EDITOR = 'plugin::magic-editor-x.richtext';
const UID = 'api::article.article';
const HIDDEN = 'api::memo.memo';
const FUTURE = '2099-12-31T23:59:59Z';

const ad = (id, extra = {}) => ({
  id,
  type: 'sponsored',
  data: {
    _mex: 1,
    campaignId: `campaign-${id}`,
    advertiser: 'Example Hosting',
    headline: `Headline ${id}`,
    description: 'Managed infrastructure.',
    url: 'https://hosting.example.test/cloud',
    cta: 'Learn more',
    status: 'active',
    startsAt: '2020-01-01T00:00:00Z',
    endsAt: FUTURE,
    // Campaign-private keys a careless integration might store: never in any output.
    budget: '9999 EUR',
    targeting: { region: 'secret-region' },
    billing: { invoice: 'INV-SECRET' },
    ...extra,
  },
});
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });
const BREAK = { id: 'pw', type: 'paywall', data: { _mex: 1 } };

const OFFERS = [
  {
    id: 'monthly-pass',
    title: 'Monthly pass',
    billingModel: 'subscription',
    billingInterval: { unit: 'month', count: 1 },
    price: { amount: '4.99', currency: 'EUR' },
    url: '/subscribe?plan=monthly',
  },
  {
    id: 'old-pass',
    title: 'Old pass',
    billingModel: 'one_time',
    price: { amount: '1.00', currency: 'EUR' },
    url: '/old',
    validUntil: '2020-01-01T00:00:00Z',
  },
];

const MODELS = {
  [UID]: {
    uid: UID,
    info: { singularName: 'article', pluralName: 'articles' },
    options: { draftAndPublish: true },
    attributes: {
      title: { type: 'string' },
      slug: { type: 'uid' },
      internalNote: { type: 'string', private: true },
      body: { type: 'json', customField: EDITOR, options: { paywall: 'break' } },
      hidden: { type: 'json', customField: EDITOR, private: true },
      optedOut: { type: 'json', customField: EDITOR, options: { agentic: 'off' } },
    },
  },
  [HIDDEN]: {
    uid: HIDDEN,
    info: { singularName: 'memo', pluralName: 'memos' },
    options: { draftAndPublish: false },
    attributes: { body: { type: 'json', customField: EDITOR } },
  },
};

const ENTRIES = {
  [UID]: [
    {
      documentId: 'doc-a',
      locale: 'en',
      title: 'Hosting guide',
      slug: 'hosting-guide',
      internalNote: 'PRIVATE-NOTE',
      body: value(
        para('p1', 'Free intro.'),
        ad('live'),
        ad('expired', { endsAt: '2020-06-01T00:00:00Z' }),
        ad('paused', { status: 'inactive' }),
        ad('evil', { url: 'javascript:alert(1)', headline: '<img src=x onerror=alert(1)>Evil' }),
        BREAK,
        ad('gated'),
        para('s1', 'SECRET premium text')
      ),
      hidden: value(ad('private')),
      optedOut: value(ad('optout')),
    },
  ],
  [HIDDEN]: [{ documentId: 'memo-1', body: value(ad('memo')) }],
};

/**
 * Fake Strapi wired to the real services.
 * @param {object} [agentic] - `agentic` config overrides.
 * @returns {{ strapi: object, counters: Map<string, number>, calls: Array<object> }} Fake.
 */
const makeStrapi = (agentic = {}) => {
  const plugin = {
    ...config.default,
    agentic: {
      ...config.default.agentic,
      enabled: true,
      publicUrl: 'https://www.example.test',
      ...agentic,
    },
    paywall: {
      ...config.default.paywall,
      roles: ['premium'],
      apiTokens: ['full-access'],
      offers: OFFERS,
      isEntitled: () => true,
    },
    links: { urlPattern: '/articles/{slug}' },
  };
  const conf = {
    'server.absoluteUrl': 'https://cms.example.test',
    'api.rest.prefix': '/api',
  };
  const counters = new Map();
  const calls = [];
  const services = {};
  const strapi = {
    config: {
      get(path, fallback) {
        if (path in conf) return conf[path];
        if (!path.startsWith('plugin::magic-editor-x.')) return fallback;
        let node = plugin;
        for (const key of path.slice('plugin::magic-editor-x.'.length).split('.')) {
          node = node && typeof node === 'object' ? node[key] : undefined;
        }
        return node === undefined ? fallback : node;
      },
    },
    log: { warn() {}, error() {}, info() {}, debug() {} },
    getModel: (uid) => MODELS[uid] || null,
    contentType: (uid) => MODELS[uid] || null,
    plugin: (name) =>
      name === 'magic-editor-x'
        ? { service: (id) => services[id] }
        : name === 'users-permissions'
          ? {}
          : null,
    db: {
      query: () => ({
        findOne: async ({ where }) =>
          where.action === `${UID}.find` && where.role.type === 'public' ? { id: 1 } : null,
      }),
    },
    documents: (uid) => ({
      findMany: async (params) => {
        calls.push({ uid, params });
        return structuredClone(ENTRIES[uid] || []);
      },
    }),
  };
  services.store = {
    async addCount(key, n) {
      counters.set(key, (counters.get(key) || 0) + n);
    },
    async countersBetween(from, to) {
      return [...counters.entries()]
        .filter(([key]) => key >= from && key < to)
        .map(([key, count]) => ({ key, count }));
    },
    async pruneCounters() {
      return 0;
    },
  };
  services.agentic = createAgentic({ strapi });
  services.paywall = createPaywall({ strapi });
  services['agentic-feeds'] = createFeeds({ strapi });
  services['agentic-analytics'] = createAnalytics({ strapi });
  return { strapi, counters, calls, services };
};

/**
 * Minimal Koa-like context.
 * @param {{ query?: object, body?: unknown, headers?: object, ip?: string, auth?: object }} [input] - Request.
 * @returns {object} Context.
 */
const makeCtx = ({ query = {}, body, headers = {}, ip = '203.0.113.7', auth } = {}) => {
  const response = {};
  const ctx = {
    query,
    ip,
    request: { body },
    state: auth ? { auth } : {},
    status: 404,
    body: undefined,
    type: '',
    headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    response,
    get(name) {
      return this.headers[name.toLowerCase()] || '';
    },
    set(name, val) {
      response[name.toLowerCase()] = val;
    },
    notFound() {
      this.status = 404;
      this.body = { error: { status: 404 } };
    },
    get fresh() {
      const tag = response.etag;
      return Boolean(tag) && this.headers['if-none-match'] === tag && this.status === 200;
    },
  };
  return ctx;
};

test('defaults: manifest, feeds and analytics are off; config keys validate', () => {
  const d = config.default.agentic;
  assert.equal(d.manifest.enabled, false);
  assert.equal(d.feeds.offers.enabled, false);
  assert.equal(d.feeds.sponsored.enabled, false);
  assert.deepEqual(d.feeds.sponsored.sources, []);
  assert.equal(d.analytics.enabled, false);
  assert.doesNotThrow(() => config.validator(config.default));
  const bad = (agentic) =>
    assert.throws(() => config.validator({ ...config.default, agentic: { ...d, ...agentic } }), /agentic/);
  bad({ manifest: { markdown: 'javascript:{path}' } });
  bad({ manifest: { agent: '/no-placeholder' } });
  bad({ feeds: { sponsored: { sources: [{ uid: 'plugin::users-permissions.user' }] } } });
  bad({ feeds: { pageSize: 1000 } });
  bad({ analytics: { retentionDays: 0 } });

  const { strapi } = makeStrapi({ enabled: false, manifest: { enabled: true } });
  const feeds = strapi.plugin('magic-editor-x').service('agentic-feeds');
  assert.equal(feeds.manifest(), null, 'agentic.enabled gates the manifest');
  const off = makeStrapi().strapi.plugin('magic-editor-x').service('agentic-feeds');
  assert.equal(off.manifest(), null);
  assert.equal(off.offerFeed(1), null);
});

test('routes: public read routes, token-only conversions, RBAC-protected analytics', () => {
  const api = routes['content-api'].routes;
  const byPath = Object.fromEntries(api.map((route) => [`${route.method} ${route.path}`, route]));
  for (const key of [
    'GET /agentic/manifest',
    'GET /agentic/feeds/offers',
    'GET /agentic/feeds/sponsored',
    'POST /agentic/events',
  ])
    assert.equal(byPath[key].config.auth, false, key);
  assert.deepEqual(byPath['POST /agentic/conversions'].config.auth, {});
  const admin = routes.admin.routes.find((route) => route.path === '/agentic/analytics');
  assert.deepEqual(admin.config.policies[1].config.actions, [ACTIONS.analyticsRead]);
  assert.ok(ACTION_DEFINITIONS.some((action) => action.uid === 'analytics.read'));
});

test('manifest: public URLs only, feeds listed when on, valid MAW', () => {
  const { strapi } = makeStrapi({
    publisher: { name: 'Example Media', url: '/about' },
    manifest: {
      enabled: true,
      siteName: 'Example',
      markdown: '{path}.md',
      agent: '{path}.agent.json',
      llmsTxt: '/llms.txt',
      sitemap: 'javascript:alert(1)',
      policies: { advertising: '/advertising', terms: 'https://www.example.test/terms' },
      disclosure: 'Sponsored items are marked.',
    },
    feeds: {
      ...config.default.agentic.feeds,
      offers: { enabled: true },
      sponsored: { enabled: true, sources: [{ uid: UID }] },
    },
  });
  const manifest = strapi.plugin('magic-editor-x').service('agentic-feeds').manifest();
  assert.deepEqual(validateAgentic(manifest, 'manifest'), []);
  assert.equal(manifest.feeds.offers, 'https://cms.example.test/api/magic-editor-x/agentic/feeds/offers');
  assert.equal(
    manifest.feeds.sponsored,
    'https://cms.example.test/api/magic-editor-x/agentic/feeds/sponsored'
  );
  assert.equal(manifest.policies.advertising, 'https://www.example.test/advertising');
  const text = JSON.stringify(manifest);
  assert.ok(!/javascript|premium|full-access|isEntitled|9999/.test(text), 'no secrets or unsafe URLs');
  assert.ok(!manifest.representations.some((item) => item.format === 'sitemap'));
});

test('offer feed: available offers only, paginated, valid MAW', () => {
  const { strapi } = makeStrapi({
    feeds: { ...config.default.agentic.feeds, offers: { enabled: true }, pageSize: 1 },
  });
  const feeds = strapi.plugin('magic-editor-x').service('agentic-feeds');
  const feed = feeds.offerFeed(1);
  assert.deepEqual(validateAgentic(feed, 'feed'), []);
  assert.equal(feed.type, 'offerFeed');
  assert.deepEqual(
    feed.items.map((item) => item.id),
    ['monthly-pass']
  );
  assert.equal(feed.items[0].url, 'https://www.example.test/subscribe?plan=monthly');
  assert.deepEqual(feed.page, { number: 1, size: 1, total: 1, pages: 1 });
  assert.equal(feeds.offerFeed(5).items.length, 0);
  assert.ok(!/old-pass|premium|full-access/.test(JSON.stringify(feed)));
});

test('sponsored feed: active, public, pre-paywall campaigns only, with disclosure and no private data', async () => {
  const { strapi, calls } = makeStrapi({
    feeds: {
      ...config.default.agentic.feeds,
      sponsored: { enabled: true, sources: [{ uid: UID }, { uid: HIDDEN }], scanLimit: 50 },
    },
  });
  const feed = await strapi.plugin('magic-editor-x').service('agentic-feeds').sponsoredFeed(1);
  assert.deepEqual(validateAgentic(feed, 'feed'), []);
  assert.equal(feed.type, 'sponsoredFeed');
  const ids = feed.items.map((item) => item.sponsorship.campaignId);
  assert.ok(ids.includes('campaign-live'));
  for (const id of ['expired', 'paused', 'gated', 'private', 'optout', 'memo'])
    assert.ok(!ids.includes(`campaign-${id}`), `${id} must not be in the feed`);
  for (const item of feed.items) {
    assert.equal(item.type, 'sponsoredContent');
    assert.equal(item.sponsorship.paid, true);
    assert.ok(item.sponsorship.disclosure, 'every item carries its disclosure');
    assert.match(item.text, /^Sponsored/);
    assert.equal(item.source.contentType, 'article');
    assert.equal(item.source.url, 'https://www.example.test/articles/hosting-guide');
  }
  const evil = feed.items.find((item) => item.sponsorship.campaignId === 'campaign-evil');
  assert.ok(evil, 'a campaign with a bad URL keeps its disclosure but loses the link');
  assert.ok(!evil.url);
  const text = JSON.stringify(feed);
  for (const forbidden of [
    '9999',
    'secret-region',
    'INV-SECRET',
    'SECRET premium',
    'PRIVATE-NOTE',
    'javascript:',
    '<img',
  ])
    assert.ok(!text.includes(forbidden), `feed leaked ${forbidden}`);
  // Only published entries are read, and the type the Public role cannot find is never queried.
  assert.deepEqual(
    calls.map((call) => [call.uid, call.params.status]),
    [[UID, 'published']]
  );
});

test('analytics: off by default, counters only, no personal data, summary by kind', async () => {
  const off = makeStrapi().services['agentic-analytics'];
  assert.equal(off.count('agent_request'), false);

  const { services, counters } = makeStrapi({
    analytics: { enabled: true, retentionDays: 30, clicks: true },
  });
  const analytics = services['agentic-analytics'];
  assert.equal(analytics.count('agent_request'), true);
  assert.equal(analytics.count('agent_request'), true);
  assert.equal(analytics.count('crawler_request', 'gptbot'), true);
  assert.equal(analytics.count('crawler_request'), false, 'a crawler count needs a name');
  assert.equal(analytics.count('offer_click', 'monthly-pass'), true);
  assert.equal(analytics.count('conversion', 'offer.monthly-pass'), true);
  assert.equal(analytics.count('impression'), false, 'no impression kind exists');
  assert.equal(analytics.count('offer_click', '203.0.113.7'), false, 'an IP is never a detail');
  assert.equal(analytics.count('offer_click', 'Mozilla/5.0 (X11)'), false, 'a UA is never a detail');
  await analytics.stop();
  for (const key of counters.keys()) {
    assert.match(key, /^agentic:\d{4}-\d{2}-\d{2}:[a-z_]+(?::[a-z0-9.-]+)?$/);
    assert.ok(!/203\.0|mozilla/i.test(key));
  }
  const summary = await analytics.summary({ days: 7 });
  assert.equal(summary.totals.agent_request, 2);
  assert.equal(summary.crawlers.gptbot, 1);
  assert.deepEqual(summary.offers['monthly-pass'], { offer_click: 1, conversion: 1 });
  assert.equal(summary.days.length, 1);
});

test('crawlers: documented tokens, case-insensitive, never a match for browsers', () => {
  assert.equal(
    crawlerOf('Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)'),
    'gptbot'
  );
  assert.equal(crawlerOf('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'), 'claudebot');
  assert.equal(crawlerOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605.1.15'), null);
  assert.equal(crawlerOf(undefined), null);
  assert.equal(crawlerOf(`${'x'.repeat(600)}GPTBot`), null, 'only the first 512 characters are read');
  for (const crawler of KNOWN_CRAWLERS) assert.match(crawler.name, /^[a-z0-9-]+$/);
});

test('controller: ETag and 304, Cache-Control, 404 when off, 429 with Retry-After', async () => {
  const { strapi } = makeStrapi({
    manifest: { enabled: true },
    feeds: {
      ...config.default.agentic.feeds,
      offers: { enabled: true },
      rateLimit: { max: 2, windowSeconds: 60 },
      maxAge: 120,
    },
  });
  const controller = createController({ strapi });
  const first = makeCtx();
  await controller.manifest(first);
  assert.equal(first.status, 200);
  assert.equal(first.response['cache-control'], 'public, max-age=120');
  const etag = first.response.etag;
  assert.match(etag, /^"[A-Za-z0-9_-]+"$/);
  const again = makeCtx({ headers: { 'If-None-Match': etag } });
  await controller.manifest(again);
  assert.equal(again.status, 304);
  const limited = makeCtx();
  await controller.manifest(limited);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.response['retry-after']) >= 1);
  // Another client (other /64) is not affected; the same /64 is.
  const other = makeCtx({ ip: '2001:db8:1:2::1' });
  await controller.manifest(other);
  assert.equal(other.status, 200);

  const offStrapi = makeStrapi().strapi;
  const offCtx = makeCtx();
  await createController({ strapi: offStrapi }).sponsored(offCtx);
  assert.equal(offCtx.status, 404);
  await assert.rejects(() => controller.offers(makeCtx({ query: { page: 'abc' } })), /Validation/);
});

test('controller: clicks only for known offers and active campaigns; conversions only with an API token', async () => {
  const { strapi, services } = makeStrapi({
    analytics: { enabled: true, retentionDays: 30, clicks: true },
    feeds: {
      ...config.default.agentic.feeds,
      sponsored: { enabled: true, sources: [{ uid: UID }] },
    },
  });
  const controller = createController({ strapi });
  const send = async (fn, body, auth) => {
    const ctx = makeCtx({ body, auth, headers: { 'User-Agent': 'Mozilla/5.0' } });
    await controller[fn](ctx);
    return ctx;
  };
  assert.equal((await send('event', { type: 'offer_click', offer: 'monthly-pass' })).status, 204);
  assert.equal((await send('event', { type: 'offer_click', offer: 'unknown-offer' })).status, 204);
  assert.equal((await send('event', { type: 'sponsored_click', campaign: 'campaign-live' })).status, 204);
  assert.equal((await send('event', { type: 'sponsored_click', campaign: 'campaign-expired' })).status, 204);
  await assert.rejects(() => send('event', { type: 'conversion' }), /Validation/);
  await assert.rejects(() => send('event', { type: 'offer_click', offer: 'x', ip: '1.2.3.4' }), /Validation/);
  await assert.rejects(
    () =>
      send(
        'conversion',
        { type: 'conversion', offer: 'monthly-pass' },
        { strategy: { name: 'users-permissions' } }
      ),
    /API token/
  );
  const ok = await send(
    'conversion',
    { type: 'payment_completed', offer: 'monthly-pass' },
    { strategy: { name: 'api-token' } }
  );
  assert.equal(ok.status, 204);
  const summary = await services['agentic-analytics'].summary({ days: 1 });
  assert.deepEqual(summary.offers, { 'monthly-pass': { offer_click: 1, payment_completed: 1 } });
  assert.deepEqual(summary.campaigns, { 'campaign-live': { sponsored_click: 1 } });
  assert.equal(summary.totals.sponsored_click, 1);

  const off = makeStrapi({ analytics: { enabled: true, clicks: false } });
  const ctx = makeCtx({ body: { type: 'offer_click', offer: 'monthly-pass' } });
  await createController({ strapi: off.strapi }).event(ctx);
  assert.equal(ctx.status, 404);
});
