// 2.26 read-only status of the agentic features (GET /magic-editor-x/agentic/status) on a fake
// Strapi with the real services: RBAC settings.read, a strict (empty) query, the same values the
// features use at runtime, problems per feature, and no secrets in the answer (no IndexNow key,
// no paywall role or token names, no isEntitled function, no offer URLs or prices). Synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const createAgentic = require('../server/src/services/agentic.js');
const createPaywall = require('../server/src/services/paywall.js');
const createFeeds = require('../server/src/services/agentic-feeds.js');
const createAnalytics = require('../server/src/services/agentic-analytics.js');
const createIndexNow = require('../server/src/services/index-now.js');
const createStatus = require('../server/src/services/agentic-status.js');
const createController = require('../server/src/controllers/agentic.js');
const routes = require('../server/src/routes/index.js');
const { ACTIONS } = require('../server/src/permissions.js');

const EDITOR = 'plugin::magic-editor-x.richtext';
const SECRET_KEY = 'synthetic-indexnow-key-0123456789';
const NOW = Date.parse('2026-12-09T12:00:00Z');

const OFFERS = [
  {
    id: 'monthly-pass',
    title: 'Monthly pass',
    billingModel: 'subscription',
    billingInterval: { unit: 'month', count: 1 },
    price: { amount: '4.99', currency: 'EUR' },
    url: '/subscribe?plan=monthly-secret-path',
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

/**
 * Fake Strapi wired to the real services.
 * @param {{ agentic?: object, paywall?: object, links?: object, api?: object }} [overrides] - Config.
 * @returns {object} Fake.
 */
const makeStrapi = ({ agentic = {}, paywall = {}, links = {}, api = {} } = {}) => {
  const plugin = {
    ...config.default,
    agentic: { ...config.default.agentic, ...agentic },
    paywall: { ...config.default.paywall, ...paywall },
    links: { ...config.default.links, ...links },
    api: { ...config.default.api, ...api },
  };
  const services = {};
  const strapi = {
    config: {
      get(path, fallback) {
        if (!path.startsWith('plugin::magic-editor-x.')) return fallback;
        let node = plugin;
        for (const key of path.slice('plugin::magic-editor-x.'.length).split('.'))
          node = node && typeof node === 'object' ? node[key] : undefined;
        return node === undefined ? fallback : node;
      },
    },
    log: { warn() {}, error() {}, info() {}, debug() {} },
    contentTypes: {
      'api::article.article': {
        attributes: {
          title: { type: 'string' },
          body: {
            type: 'json',
            customField: EDITOR,
            options: { paywall: 'break', paywallOffer: 'monthly-pass' },
          },
          notes: { type: 'json', customField: EDITOR, options: { agentic: 'off', agenticActions: false } },
        },
      },
      'plugin::users-permissions.user': {
        attributes: { bio: { type: 'json', customField: EDITOR, options: { paywall: 'break' } } },
      },
    },
    components: {
      'shared.section': { attributes: { text: { type: 'json', customField: EDITOR, options: {} } } },
    },
    getModel: () => null,
    contentType: () => null,
    plugin: (name) => (name === 'magic-editor-x' ? { service: (id) => services[id] } : null),
  };
  services.agentic = createAgentic({ strapi });
  services.paywall = createPaywall({ strapi });
  services['agentic-feeds'] = createFeeds({ strapi });
  services['agentic-analytics'] = createAnalytics({ strapi });
  services['index-now'] = createIndexNow({ strapi });
  services['agentic-status'] = createStatus({ strapi });
  return { strapi, services };
};

test('route: GET /agentic/status needs settings.read', () => {
  const route = routes.admin.routes.find((entry) => entry.path === '/agentic/status');
  assert.equal(route.method, 'GET');
  assert.equal(route.handler, 'agentic.status');
  assert.deepEqual(route.config.policies[0], 'admin::isAuthenticatedAdmin');
  assert.deepEqual(route.config.policies[1].config.actions, [ACTIONS.settingsRead]);
});

test('status: everything off by default, no problems', () => {
  const { services } = makeStrapi();
  const status = services['agentic-status'].status({ now: NOW });
  assert.equal(status.agentic.enabled, false);
  assert.equal(status.manifest.requested, false);
  assert.equal(status.analytics.enabled, false);
  assert.equal(status.indexNow.requested, false);
  assert.equal(status.api.noindex, false);
  // The field with paywall: 'break' still counts (a configured field), so a missing continue link shows.
  assert.deepEqual(status.problems, [{ feature: 'paywall', code: 'continue_url' }]);
  assert.deepEqual(status.fields, { total: 3, paywall: 1, paywallOffer: 1, agenticOff: 1, actionsOff: 1 });
});

test('status: switches that need agentic.enabled, a missing public URL and page pattern', () => {
  const { services } = makeStrapi({
    agentic: {
      enabled: false,
      manifest: { enabled: true },
      feeds: { offers: { enabled: true }, sponsored: { enabled: true } },
      analytics: { enabled: true },
      indexNow: { enabled: true, key: SECRET_KEY },
    },
  });
  const off = services['agentic-status'].status({ now: NOW });
  const codes = off.problems.map(({ feature, code }) => `${feature}.${code}`).sort();
  assert.deepEqual(codes, [
    'analytics.agentic_off',
    'indexNow.agentic_off',
    'manifest.agentic_off',
    'offers.agentic_off',
    'paywall.continue_url',
    'sponsored.agentic_off',
  ]);

  const { services: on } = makeStrapi({
    agentic: {
      enabled: true,
      publicUrl: 'not a url',
      manifest: { enabled: true },
      feeds: { offers: { enabled: true }, sponsored: { enabled: true } },
    },
  });
  const status = on['agentic-status'].status({ now: NOW });
  assert.equal(status.agentic.publicUrl, '');
  assert.equal(status.agentic.publicUrlInvalid, true);
  const onCodes = status.problems.map(({ feature, code }) => `${feature}.${code}`).sort();
  assert.deepEqual(onCodes, [
    'agentic.page_pattern',
    'agentic.public_url',
    'manifest.public_url',
    'offers.no_offers',
    'paywall.continue_url',
    'sponsored.no_sources',
  ]);
});

test('status: a working setup has no problems and reports what the features use', () => {
  const { services } = makeStrapi({
    agentic: {
      enabled: true,
      publicUrl: 'https://www.example.test',
      actionHosts: ['buy.example.test'],
      publisher: { name: 'Example Publishing', url: '/about' },
      manifest: { enabled: true, llmsTxt: '/llms.txt', sitemap: '/sitemap.xml' },
      feeds: {
        offers: { enabled: true },
        sponsored: { enabled: true, sources: [{ uid: 'api::article.article' }] },
        maxAge: 120,
      },
      analytics: { enabled: true, retentionDays: 30 },
      indexNow: { enabled: true, key: SECRET_KEY },
    },
    links: { urlPattern: '/articles/{slug}' },
    paywall: {
      roles: ['subscriber-secret-role'],
      apiTokens: ['full-access'],
      isEntitled: () => true,
      offers: OFFERS,
    },
    api: { noindex: true },
  });
  const status = services['agentic-status'].status({ now: NOW });
  assert.deepEqual(status.problems, []);
  assert.equal(status.agentic.publicUrl, 'https://www.example.test');
  assert.deepEqual(status.agentic.actionHosts, ['buy.example.test']);
  assert.equal(status.agentic.pagePattern, '/articles/{slug}');
  assert.deepEqual(status.manifest, { requested: true, enabled: true, llmsTxt: true, sitemap: true });
  assert.deepEqual(status.feeds.sponsored, {
    requested: true,
    enabled: true,
    sources: ['api::article.article'],
  });
  assert.equal(status.feeds.maxAge, 120);
  assert.deepEqual(status.analytics, { requested: true, enabled: true, retentionDays: 30, clicks: true });
  assert.equal(status.indexNow.enabled, true);
  assert.equal(status.indexNow.keySet, true);
  assert.equal(status.indexNow.problem, null);
  assert.equal(status.api.noindex, true);
  assert.deepEqual(status.paywall.offers, [
    { id: 'monthly-pass', title: 'Monthly pass', state: 'active' },
    { id: 'old-pass', title: 'Old pass', state: 'expired' },
  ]);
  assert.equal(status.paywall.roles, 1);
  assert.equal(status.paywall.apiTokens, 1);
  assert.equal(status.paywall.customCheck, true);

  // No secret leaves the server: the key, role and token names, the hook, offer URLs and prices.
  const body = JSON.stringify(status);
  for (const secret of [SECRET_KEY, 'subscriber-secret-role', 'full-access', 'monthly-secret-path', '4.99'])
    assert.equal(body.includes(secret), false, secret);
});

test('status: an IndexNow problem is named; no offer active', () => {
  const { services } = makeStrapi({
    agentic: {
      enabled: true,
      publicUrl: 'https://www.example.test',
      feeds: { offers: { enabled: true } },
      indexNow: { enabled: true, key: 'bad key!' },
    },
    links: { urlPattern: '/articles/{slug}' },
    paywall: { offers: [OFFERS[1]] },
  });
  const status = services['agentic-status'].status({ now: NOW });
  assert.equal(status.indexNow.problem, 'key');
  assert.equal(status.indexNow.keySet, false);
  assert.deepEqual(status.problems.map(({ feature, code }) => `${feature}.${code}`).sort(), [
    'indexNow.key',
    'offers.none_active',
  ]);
});

test('controller: status answers { data } and refuses query parameters', async () => {
  const { strapi } = makeStrapi();
  const controller = createController({ strapi });
  const ctx = { query: {}, state: {} };
  await controller.status(ctx);
  assert.equal(ctx.body.data.agentic.enabled, false);
  await assert.rejects(
    () => controller.status({ query: { key: '1' }, state: {} }),
    (error) => error.name === 'ValidationError'
  );
});
