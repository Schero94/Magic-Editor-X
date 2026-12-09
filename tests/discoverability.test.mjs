/**
 * 2.25 discoverability: `buildRobotsTxt` (RFC 9309 group semantics), crawler visits reported by a
 * server-rendered front end (helper, route, counter), IndexNow (rules, service, Document Service
 * trigger), `?mex=html&mexHeadingIds=` and `api.noindex`. Fake Strapi objects and a fake fetch:
 * nothing here leaves the process. Real-Strapi coverage is in tests/paywall-host/discoverability.test.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  buildRobotsTxt,
  ROBOTS_AGENTS,
  ROBOTS_AGENTS_CHECKED,
  crawlerVisitRequest,
  reportCrawlerVisit,
  CRAWLER_VISIT_PATH,
  indexNowSettings,
  indexNowUrl,
  indexNowPayload,
  INDEXNOW_ENDPOINTS,
  INDEXNOW_MAX_URLS,
  crawlerOf,
  KNOWN_CRAWLERS,
} from '../shared/agentic/index.mjs';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const createAgentic = require('../server/src/services/agentic.js');
const createPaywall = require('../server/src/services/paywall.js');
const createAnalytics = require('../server/src/services/agentic-analytics.js');
const createIndexNow = require('../server/src/services/index-now.js');
const createReferences = require('../server/src/services/references.js');
const createController = require('../server/src/controllers/agentic.js');
const routes = require('../server/src/routes/index.js');
const renderOutput = require('../server/src/middlewares/render-output.js');
const { registerIndexNow, PLANS } = require('../server/src/utils/index-now-hook.js');
const {
  publicCanFind,
  clearPublicAccess,
  subscribePublicAccessReset,
  unsubscribePublicAccessReset,
  PUBLIC_ACCESS_CACHE_MS,
  PUBLIC_ACCESS_MODELS,
} = require('../server/src/utils/public-access.js');

const RICH = { type: 'customField', customField: 'plugin::magic-editor-x.richtext' };
const ARTICLE = 'api::article.article';
const PAGE = 'api::page.page';
const PLAIN = 'api::tag.tag';
const KEY = 'synthetic-key-0123456789';
const SITE = 'https://www.example.test';
const GPTBOT_UA =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)';
const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

/* ------------------------------------------------------------------------------------------------
 * robots.txt
 * --------------------------------------------------------------------------------------------- */

/**
 * Minimal RFC 9309 evaluator: the group that names the product token (case-insensitive), else
 * `*`; the longest matching rule wins, `Allow` on a tie; `*` and `$` patterns.
 * @param {string} text - robots.txt.
 * @param {string} agent - Product token.
 * @param {string} path - URL path.
 * @returns {boolean} Allowed.
 */
const robotsAllows = (text, agent, path) => {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const [field, ...rest] = line.split(':');
    const value = rest.join(':').trim();
    const name = field.trim().toLowerCase();
    if (name === 'user-agent') {
      if (!lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (current && (name === 'allow' || name === 'disallow'))
        current.rules.push({ allow: name === 'allow', pattern: value });
    }
  }
  const named = groups.filter((group) => group.agents.includes(agent.toLowerCase()));
  const chosen = named.length ? named : groups.filter((group) => group.agents.includes('*'));
  const rules = chosen.flatMap((group) => group.rules).filter((rule) => rule.pattern);
  const matches = (pattern) => {
    const anchored = pattern.endsWith('$');
    const body = (anchored ? pattern.slice(0, -1) : pattern)
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*');
    return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
  };
  let best = null;
  for (const rule of rules) {
    if (!matches(rule.pattern)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow)
    )
      best = rule;
  }
  return best ? best.allow : true;
};

test('robots: default allows every agent, three groups, LF line ends, trailing newline', () => {
  const text = buildRobotsTxt();
  assert.ok(text.endsWith('\n') && !text.includes('\r'));
  assert.equal((text.match(/^User-agent: \*$/gm) || []).length, 1);
  assert.ok(!/^Sitemap:/m.test(text), 'no sitemap without one');
  for (const agent of [...ROBOTS_AGENTS.search, ...ROBOTS_AGENTS.training, { token: 'Googlebot' }])
    assert.equal(robotsAllows(text, agent.token, '/articles/x'), true, agent.token);
});

test('robots: findable in AI search, closed to training, private paths closed for every group', () => {
  const text = buildRobotsTxt({
    search: 'allow',
    training: 'disallow',
    disallow: ['/preview/', '/drafts/*.json$'],
    sitemaps: ['/sitemap.xml', 'https://www.example.test/news-sitemap.xml'],
    baseUrl: SITE,
  });
  for (const { token } of ROBOTS_AGENTS.search) {
    assert.equal(robotsAllows(text, token, '/articles/hello'), true, token);
    assert.equal(robotsAllows(text, token, '/preview/hello'), false, `${token}: private path stays closed`);
    assert.equal(robotsAllows(text, token, '/drafts/a.json'), false, token);
    assert.equal(robotsAllows(text, token, '/drafts/a.json.html'), true, token);
  }
  for (const { token } of ROBOTS_AGENTS.training)
    assert.equal(robotsAllows(text, token, '/articles/hello'), false, token);
  // Search engines (and every agent not named) follow `*`.
  for (const token of ['Googlebot', 'bingbot', 'Applebot', 'SomeNewBot']) {
    assert.equal(robotsAllows(text, token, '/articles/hello'), true, token);
    assert.equal(robotsAllows(text, token, '/preview/x'), false, token);
  }
  // Product tokens match case-insensitively (RFC 9309 2.2.1).
  assert.equal(robotsAllows(text, 'gptbot', '/'), false);
  assert.deepEqual(text.match(/^Sitemap: .*$/gm), [
    'Sitemap: https://www.example.test/sitemap.xml',
    'Sitemap: https://www.example.test/news-sitemap.xml',
  ]);
  assert.ok(text.trimEnd().endsWith('Sitemap: https://www.example.test/news-sitemap.xml'));
});

test('robots: closing search keeps training and search engines as chosen', () => {
  const text = buildRobotsTxt({ search: 'disallow', training: 'allow', comments: false });
  assert.ok(!text.includes('#'), 'comments: false drops the comment lines');
  assert.equal(robotsAllows(text, 'OAI-SearchBot', '/a'), false);
  assert.equal(robotsAllows(text, 'GPTBot', '/a'), true);
  assert.equal(robotsAllows(text, 'Googlebot', '/a'), true);
});

test('robots: invalid paths and sitemap URLs are left out; inputs are bounded', () => {
  const text = buildRobotsTxt({
    disallow: ['no-slash', '/with space', '/hash#x', '/ctl\u0007', '/ok/', '/ok/', 42, '/new\nUser-agent: *'],
    sitemaps: [
      'javascript:alert(1)',
      '/relative.xml',
      'http://www.example.test/plain.xml',
      'https://x.test/s.xml',
    ],
  });
  assert.deepEqual(text.match(/^Disallow: .*$/gm), ['Disallow: /ok/', 'Disallow: /ok/', 'Disallow: /ok/']);
  assert.deepEqual(text.match(/^Sitemap: .*$/gm), ['Sitemap: https://x.test/s.xml']);
  assert.equal((text.match(/^User-agent: \*$/gm) || []).length, 1, 'no injected group');
  const many = buildRobotsTxt({ disallow: Array.from({ length: 500 }, (_, index) => `/p${index}/`) });
  assert.equal((many.match(/^Disallow: \/p\d+\/$/gm) || []).length, 3 * 100);
  const local = buildRobotsTxt({
    sitemaps: '/sitemap.xml',
    baseUrl: 'http://localhost:3000',
    allowHttpLocalhost: true,
  });
  assert.match(local, /^Sitemap: http:\/\/localhost:3000\/sitemap\.xml$/m);
});

test('robots: the agent list is checked, sourced, frozen and counted by crawlerOf', () => {
  assert.match(ROBOTS_AGENTS_CHECKED, /^\d{4}-\d{2}-\d{2}$/);
  const all = [...ROBOTS_AGENTS.search, ...ROBOTS_AGENTS.training];
  assert.equal(new Set(all.map((agent) => agent.token.toLowerCase())).size, all.length, 'no token twice');
  for (const agent of all) {
    assert.match(agent.token, /^[A-Za-z-]+$/);
    assert.match(agent.source, /^https:\/\//);
    assert.ok(agent.operator && agent.purpose);
    assert.ok(Object.isFrozen(agent));
  }
  assert.ok(Object.isFrozen(ROBOTS_AGENTS) && Object.isFrozen(ROBOTS_AGENTS.search));
  // Every search agent is a real crawler the counters recognise. Google-Extended and
  // Applebot-Extended are robots.txt tokens without a crawler of their own.
  for (const agent of all) {
    if (/-Extended$/.test(agent.token)) continue;
    assert.ok(crawlerOf(`Mozilla/5.0 (compatible; ${agent.token}/1.0)`), agent.token);
  }
});

/* ------------------------------------------------------------------------------------------------
 * Crawler visits (front-end helper)
 * --------------------------------------------------------------------------------------------- */

test('visits: a known crawler becomes one token-authenticated POST with its short name only', () => {
  assert.equal(CRAWLER_VISIT_PATH, '/magic-editor-x/agentic/visits');
  const request = crawlerVisitRequest({
    userAgent: GPTBOT_UA,
    strapiUrl: 'https://cms.example.test/',
    token: 'synthetic-token',
  });
  assert.deepEqual(request, {
    crawler: 'gptbot',
    url: 'https://cms.example.test/api/magic-editor-x/agentic/visits',
    init: {
      method: 'POST',
      headers: { authorization: 'Bearer synthetic-token', 'content-type': 'application/json' },
      body: '{"crawler":"gptbot"}',
    },
  });
  assert.ok(!JSON.stringify(request).includes('Mozilla'), 'the User-Agent never leaves the front end');
  const prefixed = crawlerVisitRequest({
    userAgent: 'ClaudeBot/1.0',
    strapiUrl: 'http://strapi.internal:1337/cms',
    token: 'synthetic-token',
    restPrefix: '/content/',
  });
  assert.equal(prefixed.url, 'http://strapi.internal:1337/cms/content/magic-editor-x/agentic/visits');
});

test('visits: people, bad URLs, bad tokens and bad prefixes produce no request', () => {
  const ok = { userAgent: GPTBOT_UA, strapiUrl: 'https://cms.example.test', token: 'synthetic-token' };
  assert.equal(crawlerVisitRequest({ ...ok, userAgent: BROWSER_UA }), null);
  assert.equal(crawlerVisitRequest({ ...ok, userAgent: undefined }), null);
  for (const strapiUrl of [
    'javascript:alert(1)',
    'ftp://cms.example.test',
    'https://user:pass@cms.example.test',
    'https://cms.example.test/?x=1',
    'https://cms.example.test/#x',
    'not a url',
    '',
  ])
    assert.equal(crawlerVisitRequest({ ...ok, strapiUrl }), null, strapiUrl);
  for (const token of ['', 'two words', 'line\nbreak', 'x'.repeat(513), 42])
    assert.equal(crawlerVisitRequest({ ...ok, token }), null, String(token).slice(0, 20));
  for (const restPrefix of ['api', '/api?x', '/a b', 7])
    assert.equal(crawlerVisitRequest({ ...ok, restPrefix }), null);
});

test('visits: reportCrawlerVisit sends once, never throws, never retries, ignores people', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return { status: 204, body: null };
  };
  const input = {
    userAgent: GPTBOT_UA,
    strapiUrl: 'https://cms.example.test',
    token: 'synthetic-token',
    fetch,
  };
  assert.deepEqual(await reportCrawlerVisit(input), { crawler: 'gptbot', reported: true, status: 204 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
  assert.ok(calls[0].init.signal, 'a time limit applies');

  assert.deepEqual(await reportCrawlerVisit({ ...input, userAgent: BROWSER_UA }), {
    crawler: null,
    reported: false,
  });
  assert.equal(calls.length, 1, 'nothing is sent for people');

  const refused = await reportCrawlerVisit({ ...input, fetch: async () => ({ status: 403 }) });
  assert.deepEqual(refused, { crawler: 'gptbot', reported: false, status: 403 });
  let attempts = 0;
  const failed = await reportCrawlerVisit({
    ...input,
    fetch: async () => {
      attempts += 1;
      throw new TypeError('network down');
    },
  });
  assert.deepEqual(failed, { crawler: 'gptbot', reported: false });
  assert.equal(attempts, 1, 'no retry');
  assert.deepEqual(await reportCrawlerVisit({ ...input, token: '' }), { crawler: 'gptbot', reported: false });
});

/* ------------------------------------------------------------------------------------------------
 * Server fakes
 * --------------------------------------------------------------------------------------------- */

const MODELS = {
  [ARTICLE]: {
    uid: ARTICLE,
    info: { singularName: 'article', pluralName: 'articles' },
    options: { draftAndPublish: true },
    pluginOptions: { i18n: { localized: true } },
    attributes: { title: { type: 'string' }, slug: { type: 'uid' }, body: RICH },
  },
  [PAGE]: {
    uid: PAGE,
    info: { singularName: 'page', pluralName: 'pages' },
    options: { draftAndPublish: false },
    attributes: { title: { type: 'string' }, slug: { type: 'uid' }, body: RICH },
  },
  [PLAIN]: {
    uid: PLAIN,
    info: { singularName: 'tag', pluralName: 'tags' },
    options: { draftAndPublish: false },
    attributes: { name: { type: 'string' }, slug: { type: 'uid' } },
  },
};

/**
 * Fake Strapi with the plugin's agentic, paywall, analytics and IndexNow services.
 * `publicFind` lists the types the users-permissions Public role can `find` (a Set, so a test can
 * change it); `usersPermissions: false` leaves the plugin out; `permissionError` makes the lookup fail.
 * @param {{ agentic?: object, api?: object, links?: object, rows?: Record<string, object[]>, fetch?: Function, publicFind?: Set<string>, usersPermissions?: boolean, permissionError?: boolean }} [options] - Overrides.
 * @returns {object} Fake.
 */
const makeStrapi = ({
  agentic = {},
  api = {},
  links = { urlPattern: '/{collection}/{slug}' },
  rows = {},
  fetch,
  publicFind = new Set([ARTICLE, PAGE, PLAIN]),
  usersPermissions = true,
  permissionError = false,
} = {}) => {
  const plugin = {
    ...config.default,
    api: { ...config.default.api, ...api },
    agentic: { ...config.default.agentic, enabled: true, publicUrl: SITE, ...agentic },
    paywall: { ...config.default.paywall },
    links,
  };
  const logs = [];
  const calls = { fetch: [], findMany: [], permission: [] };
  const subscribers = [];
  const counters = new Map();
  const services = {};
  const middlewares = [];
  const documents = (uid) => ({
    findMany: async (params) => {
      calls.findMany.push({ uid, params });
      if (rows.fail) throw Object.assign(new Error('synthetic read failure'), { name: 'DatabaseError' });
      const list = rows[uid] || [];
      return list
        .filter((row) => row.documentId === params.filters.documentId)
        .filter((row) => params.status !== 'published' || row.publishedAt)
        .filter((row) => !params.locale || params.locale === '*' || row.locale === params.locale)
        .map((row) => Object.fromEntries(params.fields.map((field) => [field, row[field]])));
    },
  });
  documents.use = (middleware) => middlewares.push(middleware);
  const strapi = {
    config: {
      get(path, fallback) {
        if (path === 'api.rest.prefix') return '/api';
        if (!path.startsWith('plugin::magic-editor-x.')) return fallback;
        let node = plugin;
        for (const key of path.slice('plugin::magic-editor-x.'.length).split('.'))
          node = node && typeof node === 'object' ? node[key] : undefined;
        return node === undefined ? fallback : node;
      },
    },
    log: Object.fromEntries(
      ['debug', 'info', 'warn', 'error'].map((level) => [level, (...args) => logs.push({ level, args })])
    ),
    getModel: (uid) => MODELS[uid] || null,
    contentType: (uid) => MODELS[uid] || null,
    components: {},
    plugin: (name) =>
      name === 'magic-editor-x'
        ? { service: (id) => services[id] }
        : name === 'users-permissions' && usersPermissions
          ? {}
          : null,
    db: {
      query: (uid) => ({
        findOne: async (params) => {
          calls.permission.push({ uid, params });
          if (permissionError)
            throw Object.assign(new Error('synthetic lookup failure'), { name: 'DatabaseError' });
          const match = /^(.+)\.find$/.exec(params.where.action);
          return uid === 'plugin::users-permissions.permission' &&
            params.where.role.type === 'public' &&
            match &&
            publicFind.has(match[1])
            ? { id: 1 }
            : null;
        },
      }),
      lifecycles: {
        subscribe(subscriber) {
          subscribers.push(subscriber);
          return () => subscribers.splice(subscribers.indexOf(subscriber), 1);
        },
      },
    },
    documents,
    fetch:
      fetch ||
      (async (url, init) => {
        calls.fetch.push({ url, init, body: JSON.parse(init.body) });
        return { status: 200, body: null, headers: new Headers() };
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
  services['agentic-analytics'] = createAnalytics({ strapi });
  services['index-now'] = createIndexNow({ strapi });
  return { strapi, services, logs, calls, counters, middlewares, plugin, subscribers, publicFind };
};

const INDEXNOW_ON = { indexNow: { ...config.default.agentic.indexNow, enabled: true, key: KEY } };

/* ------------------------------------------------------------------------------------------------
 * Config
 * --------------------------------------------------------------------------------------------- */

test('config: new keys are off by default and validated', () => {
  assert.equal(config.default.api.noindex, false);
  assert.deepEqual(config.default.agentic.indexNow, {
    enabled: false,
    key: '',
    keyLocation: '',
    endpoint: 'https://api.indexnow.org/indexnow',
    contentTypes: [],
    timeoutMs: 5000,
  });
  assert.doesNotThrow(() => config.validator(config.default));
  const agentic = (indexNow) => ({
    ...config.default,
    agentic: { ...config.default.agentic, indexNow: { ...config.default.agentic.indexNow, ...indexNow } },
  });
  assert.doesNotThrow(() =>
    config.validator(agentic({ enabled: true, key: KEY, keyLocation: '/keys/k.txt' }))
  );
  for (const endpoint of INDEXNOW_ENDPOINTS)
    assert.doesNotThrow(() => config.validator(agentic({ endpoint })));
  for (const bad of [
    { endpoint: 'https://indexnow.attacker.test/indexnow' },
    { endpoint: 'http://api.indexnow.org/indexnow' },
    { key: 'short' },
    { key: 'has_underscore_0123' },
    { key: 'x'.repeat(129) },
    { keyLocation: 'javascript:alert(1)' },
    { keyLocation: 'http://www.example.test/k.txt' },
    { contentTypes: ['plugin::users-permissions.user'] },
    { timeoutMs: 100 },
    { timeoutMs: 60000 },
    { enabled: 'yes' },
  ])
    assert.throws(() => config.validator(agentic(bad)), /agentic\.indexNow/, JSON.stringify(bad));
  assert.throws(
    () => config.validator({ ...config.default, api: { ...config.default.api, noindex: 'yes' } }),
    /api\.noindex/
  );
});

/* ------------------------------------------------------------------------------------------------
 * IndexNow rules
 * --------------------------------------------------------------------------------------------- */

test('IndexNow rules: off by default; each missing piece is named, never its value', () => {
  assert.deepEqual(
    { ...indexNowSettings(undefined), problem: indexNowSettings(undefined).problem },
    {
      requested: false,
      enabled: false,
      problem: null,
      endpoint: INDEXNOW_ENDPOINTS[0],
      key: '',
      keyLocation: '',
      siteUrl: '',
      host: '',
      origin: '',
      scope: '/',
      contentTypes: [],
      timeoutMs: 5000,
    }
  );
  const base = { enabled: true, publicUrl: SITE, indexNow: { enabled: true, key: KEY } };
  const problem = (changes, indexNow = {}) =>
    indexNowSettings({ ...base, ...changes, indexNow: { ...base.indexNow, ...indexNow } }).problem;
  assert.equal(problem({}), null);
  assert.equal(problem({ enabled: false }), 'agentic_off');
  assert.equal(problem({ publicUrl: '' }), 'public_url');
  assert.equal(problem({ publicUrl: 'http://www.example.test' }), 'public_url');
  assert.equal(problem({ publicUrl: 'http://localhost:3000', allowHttpLocalhost: true }), 'public_url');
  assert.equal(problem({}, { key: '' }), 'key');
  assert.equal(problem({}, { key: 'bad key with spaces' }), 'key');
  assert.equal(problem({}, { keyLocation: 'https://other.example.test/k.txt' }), 'key_location');
  assert.equal(problem({}, { keyLocation: 'http://www.example.test/k.txt' }), 'key_location');
  assert.equal(problem({}, { keyLocation: '/k.txt?x=1' }), 'key_location');
  assert.equal(problem({}, { endpoint: 'https://indexnow.attacker.test/indexnow' }), 'endpoint');
  assert.equal(indexNowSettings({ ...base, indexNow: { ...base.indexNow, enabled: false } }).enabled, false);
  for (const endpoint of INDEXNOW_ENDPOINTS) assert.match(endpoint, /^https:\/\/[a-z0-9.-]+\/indexnow$/);
  assert.ok(Object.isFrozen(INDEXNOW_ENDPOINTS));
});

test('IndexNow rules: only https URLs of the site host below the key file; payload shape', () => {
  const settings = indexNowSettings({
    enabled: true,
    publicUrl: SITE,
    indexNow: { enabled: true, key: KEY, keyLocation: '/news/key-file.txt', contentTypes: [ARTICLE, 'bad'] },
  });
  assert.equal(settings.keyLocation, 'https://www.example.test/news/key-file.txt');
  assert.equal(settings.scope, '/news/');
  assert.deepEqual(settings.contentTypes, [ARTICLE]);
  assert.equal(indexNowUrl('/news/a', settings), 'https://www.example.test/news/a');
  assert.equal(
    indexNowUrl('https://www.example.test/news/b#part', settings),
    'https://www.example.test/news/b'
  );
  for (const outside of [
    '/blog/a',
    'https://other.example.test/news/a',
    'http://www.example.test/news/a',
    'https://www.example.test:8443/news/a',
    'javascript:alert(1)',
    '//attacker.test/news/a',
    42,
  ])
    assert.equal(indexNowUrl(outside, settings), '', String(outside));
  assert.deepEqual(indexNowPayload(settings, ['https://www.example.test/news/a']), {
    host: 'www.example.test',
    key: KEY,
    keyLocation: 'https://www.example.test/news/key-file.txt',
    urlList: ['https://www.example.test/news/a'],
  });
  const plain = indexNowSettings({ enabled: true, publicUrl: SITE, indexNow: { enabled: true, key: KEY } });
  assert.ok(!('keyLocation' in indexNowPayload(plain, [])), 'keyLocation only when set');
  assert.equal(
    indexNowPayload(
      plain,
      Array.from({ length: INDEXNOW_MAX_URLS + 5 }, (_, i) => `${SITE}/${i}`)
    ).urlList.length,
    INDEXNOW_MAX_URLS
  );
});

/* ------------------------------------------------------------------------------------------------
 * IndexNow service
 * --------------------------------------------------------------------------------------------- */

/**
 * Asserts that no log line carries the key or a page URL.
 * @param {Array<{ args: unknown[] }>} logs - Captured log calls.
 */
const assertQuietLogs = (logs) => {
  const text = JSON.stringify(logs);
  assert.ok(!text.includes(KEY), 'the key is never logged');
  assert.ok(!text.includes('www.example.test'), 'no page URL is logged');
};

test('IndexNow service: off by default and without a page pattern; nothing is sent', async () => {
  const off = makeStrapi();
  assert.equal(off.services['index-now'].settings().enabled, false);
  assert.equal(off.services['index-now'].queue([`${SITE}/articles/a`], ARTICLE), 0);
  assert.deepEqual(await off.services['index-now'].flush(), { sent: 0 });
  assert.equal(off.calls.fetch.length, 0);

  const noPattern = makeStrapi({ agentic: INDEXNOW_ON, links: { urlPattern: '' } });
  const settings = noPattern.services['index-now'].settings();
  assert.equal(settings.enabled, false);
  assert.equal(settings.problem, 'url_pattern');
});

test('IndexNow service: one batched POST to the fixed endpoint with the protocol body', async () => {
  const { services, calls, logs } = makeStrapi({ agentic: INDEXNOW_ON });
  const indexNow = services['index-now'];
  assert.equal(indexNow.queue([`${SITE}/articles/a`, '/articles/b', `${SITE}/articles/a`], ARTICLE), 2);
  assert.equal(
    indexNow.queue(
      ['https://attacker.test/x', 'http://www.example.test/articles/c', 'javascript:x'],
      ARTICLE
    ),
    0
  );
  const result = await indexNow.flush();
  assert.deepEqual(result, { sent: 2, status: 200 });
  assert.equal(calls.fetch.length, 1);
  const [call] = calls.fetch;
  assert.equal(call.url, 'https://api.indexnow.org/indexnow');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.redirect, 'error');
  assert.equal(call.init.headers['content-type'], 'application/json; charset=utf-8');
  assert.ok(call.init.signal);
  assert.deepEqual(call.body, {
    host: 'www.example.test',
    key: KEY,
    urlList: [`${SITE}/articles/a`, `${SITE}/articles/b`],
  });
  assert.deepEqual(await indexNow.flush(), { sent: 0 }, 'nothing left');
  await indexNow.stop();
  assertQuietLogs(logs);
});

test('IndexNow service: refusals and failures are logged without secrets and never retried', async () => {
  for (const status of [400, 403, 422]) {
    const fake = makeStrapi({
      agentic: INDEXNOW_ON,
      fetch: async () => ({ status, body: { cancel: async () => {} }, headers: new Headers() }),
    });
    const indexNow = fake.services['index-now'];
    indexNow.queue(['/articles/a'], ARTICLE);
    assert.deepEqual(await indexNow.flush(), { sent: 0, status });
    assert.deepEqual(await indexNow.flush(), { sent: 0 }, `${status}: no retry`);
    assert.ok(fake.logs.some((log) => log.level === 'warn' && log.args[1] && log.args[1].status === status));
    await indexNow.stop();
    assertQuietLogs(fake.logs);
  }
  let attempts = 0;
  const failing = makeStrapi({
    agentic: INDEXNOW_ON,
    fetch: async () => {
      attempts += 1;
      throw Object.assign(new Error(`timeout for ${SITE} with ${KEY}`), { name: 'TimeoutError' });
    },
  });
  failing.services['index-now'].queue(['/articles/a'], ARTICLE);
  assert.deepEqual(await failing.services['index-now'].flush(), { sent: 0 });
  assert.equal(attempts, 1);
  assert.ok(failing.logs.some((log) => log.args[1] && log.args[1].name === 'TimeoutError'));
  await failing.services['index-now'].stop();
  assertQuietLogs(failing.logs);
});

test('IndexNow service: 429 pauses sending for Retry-After; nothing is sent meanwhile', async () => {
  let answer = 429;
  let sent = 0;
  const fake = makeStrapi({
    agentic: INDEXNOW_ON,
    fetch: async () => {
      sent += 1;
      return { status: answer, headers: new Headers({ 'retry-after': '120' }) };
    },
  });
  const indexNow = fake.services['index-now'];
  indexNow.queue(['/articles/a'], ARTICLE);
  assert.deepEqual(await indexNow.flush(), { sent: 0, status: 429 });
  answer = 200;
  indexNow.queue(['/articles/b'], ARTICLE);
  assert.deepEqual(await indexNow.flush(), { sent: 0, paused: true });
  assert.equal(sent, 1, 'no request while paused');
  await indexNow.stop();
  assert.equal(sent, 1, 'stop does not send while paused');
});

test('IndexNow service: stop sends what is waiting; settings changes drop URLs that no longer fit', async () => {
  const fake = makeStrapi({ agentic: INDEXNOW_ON });
  fake.services['index-now'].queue(['/articles/a'], ARTICLE);
  await fake.services['index-now'].stop();
  assert.equal(fake.calls.fetch.length, 1);

  const moved = makeStrapi({ agentic: INDEXNOW_ON });
  moved.services['index-now'].queue(['/articles/a'], ARTICLE);
  moved.plugin.agentic.publicUrl = 'https://new.example.test';
  assert.deepEqual(await moved.services['index-now'].flush(), { sent: 0 });
  assert.equal(moved.calls.fetch.length, 0);
});

test('IndexNow service: page URLs follow the page pattern, slug and locale', () => {
  const fake = makeStrapi({ agentic: INDEXNOW_ON, links: { urlPattern: '/{locale}/{collection}/{slug}' } });
  assert.deepEqual(
    fake.services['index-now'].pageUrls(ARTICLE, [
      { documentId: 'd1', locale: 'en', slug: 'hello' },
      { documentId: 'd1', locale: 'de', slug: 'hallo' },
      { documentId: 'd1', locale: 'de', slug: 'hallo' },
      { locale: 'en', slug: 'no-document-id' },
      null,
    ]),
    [`${SITE}/en/articles/hello`, `${SITE}/de/articles/hallo`]
  );
});

/* ------------------------------------------------------------------------------------------------
 * IndexNow trigger (Document Service middleware)
 * --------------------------------------------------------------------------------------------- */

/**
 * Runs one Document Service action through the registered middleware.
 * @param {object} fake - `makeStrapi` result after `registerIndexNow`.
 * @param {{ action: string, uid: string, params?: object }} input - Action.
 * @param {() => unknown} [apply] - The action itself (changes the fake rows).
 * @returns {Promise<unknown>} Result.
 */
const run = (fake, { action, uid, params = {} }, apply = () => ({ documentId: params.documentId })) =>
  fake.middlewares[0]({ action, uid, params, contentType: MODELS[uid] }, async () => apply());

/**
 * URLs the next flush sends.
 * @param {object} fake - Fake.
 * @returns {Promise<string[]>} URLs.
 */
const submitted = async (fake) => {
  const before = fake.calls.fetch.length;
  await fake.services['index-now'].flush();
  return fake.calls.fetch.slice(before).flatMap((call) => call.body.urlList);
};

test('IndexNow trigger: plans cover exactly the actions that change a public page', () => {
  assert.deepEqual(Object.keys(PLANS).sort(), ['create', 'delete', 'publish', 'unpublish', 'update']);
});

test('IndexNow trigger: publish, unpublish and delete submit the page; drafts never do', async () => {
  const rows = {
    [ARTICLE]: [
      { documentId: 'a1', locale: 'en', slug: 'old-slug', publishedAt: '2026-01-01' },
      { documentId: 'a1', locale: 'en', slug: 'draft-slug', publishedAt: null },
    ],
  };
  const fake = makeStrapi({ agentic: INDEXNOW_ON, rows });
  registerIndexNow(fake.strapi);

  // Publish moves the page from the old slug to the new one: both URLs change.
  await run(fake, { action: 'publish', uid: ARTICLE, params: { documentId: 'a1', locale: 'en' } }, () => {
    rows[ARTICLE][0].slug = 'new-slug';
    return { documentId: 'a1', entries: [] };
  });
  assert.deepEqual(await submitted(fake), [`${SITE}/articles/old-slug`, `${SITE}/articles/new-slug`]);

  // A draft save (Draft & Publish) changes no public page: not even a read.
  const reads = fake.calls.findMany.length;
  await run(fake, { action: 'update', uid: ARTICLE, params: { documentId: 'a1', locale: 'en', data: {} } });
  await run(fake, { action: 'create', uid: ARTICLE, params: { locale: 'en', data: {} } }, () => ({
    documentId: 'a2',
  }));
  await run(fake, { action: 'discardDraft', uid: ARTICLE, params: { documentId: 'a1', locale: 'en' } });
  assert.equal(fake.calls.findMany.length, reads);
  assert.deepEqual(await submitted(fake), []);

  // Unpublish: the page read before it goes away.
  await run(fake, { action: 'unpublish', uid: ARTICLE, params: { documentId: 'a1', locale: 'en' } }, () => {
    rows[ARTICLE][0].publishedAt = null;
    return { documentId: 'a1' };
  });
  assert.deepEqual(await submitted(fake), [`${SITE}/articles/new-slug`]);

  // Create with status: 'published' publishes directly.
  rows[ARTICLE].push({ documentId: 'a3', locale: 'en', slug: 'direct', publishedAt: '2026-01-02' });
  await run(
    fake,
    { action: 'create', uid: ARTICLE, params: { locale: 'en', status: 'published', data: {} } },
    () => ({
      documentId: 'a3',
      locale: 'en',
    })
  );
  assert.deepEqual(await submitted(fake), [`${SITE}/articles/direct`]);

  // Delete of a published document.
  await run(fake, { action: 'delete', uid: ARTICLE, params: { documentId: 'a3', locale: '*' } }, () => {
    rows[ARTICLE].pop();
    return { documentId: 'a3', entries: [] };
  });
  assert.deepEqual(await submitted(fake), [`${SITE}/articles/direct`]);
  await fake.services['index-now'].stop();
  assertQuietLogs(fake.logs);
});

test('IndexNow trigger: without Draft & Publish every save counts; other types and plugins are skipped', async () => {
  const rows = {
    [PAGE]: [{ documentId: 'p1', slug: 'about', publishedAt: '2026-01-01' }],
    [PLAIN]: [{ documentId: 't1', slug: 'tag', publishedAt: '2026-01-01' }],
  };
  const fake = makeStrapi({ agentic: INDEXNOW_ON, rows });
  registerIndexNow(fake.strapi);
  await run(fake, { action: 'update', uid: PAGE, params: { documentId: 'p1', data: {} } }, () => {
    rows[PAGE][0].slug = 'about-us';
    return { documentId: 'p1' };
  });
  assert.deepEqual(await submitted(fake), [`${SITE}/pages/about`, `${SITE}/pages/about-us`]);
  // Publish does not exist without Draft & Publish; no editor field; plugin types.
  await run(fake, { action: 'publish', uid: PAGE, params: { documentId: 'p1' } });
  await run(fake, { action: 'update', uid: PLAIN, params: { documentId: 't1', data: {} } });
  await fake.middlewares[0](
    { action: 'update', uid: 'plugin::users-permissions.user', params: { documentId: 'u1' } },
    async () => ({})
  );
  assert.deepEqual(await submitted(fake), []);

  // `contentTypes` limits the types that take part.
  const limited = makeStrapi({
    agentic: { indexNow: { ...INDEXNOW_ON.indexNow, contentTypes: [ARTICLE] } },
    rows,
  });
  registerIndexNow(limited.strapi);
  await run(limited, { action: 'update', uid: PAGE, params: { documentId: 'p1', data: {} } });
  assert.equal(limited.calls.findMany.length, 0);
  assert.deepEqual(await submitted(limited), []);
});

test('IndexNow trigger: off costs nothing; failures never block or change the action', async () => {
  const rows = { [PAGE]: [{ documentId: 'p1', slug: 'about', publishedAt: '2026-01-01' }] };
  const off = makeStrapi({ rows });
  registerIndexNow(off.strapi);
  const result = await run(off, { action: 'update', uid: PAGE, params: { documentId: 'p1' } }, () => ({
    ok: 1,
  }));
  assert.deepEqual(result, { ok: 1 });
  assert.equal(off.calls.findMany.length, 0, 'no read while IndexNow is off');

  const broken = makeStrapi({ agentic: INDEXNOW_ON, rows: { ...rows, fail: true } });
  registerIndexNow(broken.strapi);
  assert.deepEqual(
    await run(broken, { action: 'update', uid: PAGE, params: { documentId: 'p1' } }, () => ({ ok: 2 })),
    { ok: 2 }
  );
  assert.ok(broken.logs.some((log) => log.level === 'warn' && /IndexNow/.test(log.args[0])));
  assertQuietLogs(broken.logs);

  // The action's own error propagates unchanged and nothing is queued.
  const failing = makeStrapi({ agentic: INDEXNOW_ON, rows });
  registerIndexNow(failing.strapi);
  await assert.rejects(
    run(failing, { action: 'update', uid: PAGE, params: { documentId: 'p1' } }, () => {
      throw new Error('synthetic validation error');
    }),
    /synthetic validation error/
  );
  assert.deepEqual(await submitted(failing), []);

  // The request is sent later: the action never waits for it.
  let release;
  const slow = makeStrapi({
    agentic: INDEXNOW_ON,
    rows,
    fetch: () =>
      new Promise((resolve) => {
        release = () => resolve({ status: 200 });
      }),
  });
  registerIndexNow(slow.strapi);
  assert.deepEqual(
    await run(slow, { action: 'update', uid: PAGE, params: { documentId: 'p1' } }, () => ({ ok: 3 })),
    { ok: 3 }
  );
  assert.equal(release, undefined, 'no request during the action');
  const pending = slow.services['index-now'].flush();
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  release();
  assert.deepEqual(await pending, { sent: 1, status: 200 });
});

/* ------------------------------------------------------------------------------------------------
 * Public role rule (sponsored feed and IndexNow)
 * --------------------------------------------------------------------------------------------- */

test('Public role rule: users-permissions find only, kept for a short time, reset on writes, fail closed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const fake = makeStrapi({ publicFind: new Set([ARTICLE]) });
  const lookups = () => fake.calls.permission.length;

  assert.equal(await publicCanFind(fake.strapi, PAGE), false, 'not granted');
  assert.equal(await publicCanFind(fake.strapi, ARTICLE), true);
  assert.deepEqual(fake.calls.permission.at(-1), {
    uid: 'plugin::users-permissions.permission',
    params: { where: { action: `${ARTICLE}.find`, role: { type: 'public' } }, select: ['id'] },
  });
  const [one, two] = await Promise.all([
    publicCanFind(fake.strapi, ARTICLE),
    publicCanFind(fake.strapi, ARTICLE),
  ]);
  assert.deepEqual([one, two], [true, true]);
  assert.equal(lookups(), 2, 'kept: no new lookup');
  for (const uid of [undefined, '', 42]) assert.equal(await publicCanFind(fake.strapi, uid), false);
  assert.equal(lookups(), 2);

  // A users-permissions write drops what is kept at once.
  subscribePublicAccessReset(fake.strapi);
  assert.equal(fake.subscribers.length, 1);
  const [subscriber] = fake.subscribers;
  assert.deepEqual(subscriber.models, [...PUBLIC_ACCESS_MODELS]);
  for (const name of ['Create', 'Update', 'Delete'])
    for (const suffix of ['', 'Many']) assert.equal(typeof subscriber[`after${name}${suffix}`], 'function');
  fake.publicFind.delete(ARTICLE);
  assert.equal(await publicCanFind(fake.strapi, ARTICLE), true, 'still kept');
  subscriber.afterDelete({});
  assert.equal(await publicCanFind(fake.strapi, ARTICLE), false, 'revoked');

  // Without a write, the answer is asked again after the cache time.
  fake.publicFind.add(ARTICLE);
  assert.equal(await publicCanFind(fake.strapi, ARTICLE), false);
  t.mock.timers.tick(PUBLIC_ACCESS_CACHE_MS + 1);
  assert.equal(await publicCanFind(fake.strapi, ARTICLE), true);
  unsubscribePublicAccessReset(fake.strapi);
  assert.equal(fake.subscribers.length, 0);

  // Without users-permissions nothing is public and nothing is asked.
  const without = makeStrapi({ usersPermissions: false });
  assert.equal(await publicCanFind(without.strapi, ARTICLE), false);
  assert.equal(without.calls.permission.length, 0);

  // A failed lookup counts as not public and is not kept.
  const broken = makeStrapi({ permissionError: true });
  assert.equal(await publicCanFind(broken.strapi, ARTICLE), false);
  assert.equal(await publicCanFind(broken.strapi, ARTICLE), false);
  assert.equal(broken.calls.permission.length, 2);
});

test('IndexNow trigger: a type the Public role cannot find is never read or submitted', async () => {
  const rowsOf = () => ({
    [ARTICLE]: [{ documentId: 'a1', locale: 'en', slug: 'open', publishedAt: '2026-01-01' }],
    [PAGE]: [{ documentId: 'p1', slug: 'internal-plan', publishedAt: '2026-01-01' }],
  });
  const updatePage = (fake) =>
    run(fake, { action: 'update', uid: PAGE, params: { documentId: 'p1', data: {} } });
  const cases = [
    { name: 'not granted', options: { publicFind: new Set([ARTICLE]) } },
    {
      name: 'not granted, listed in contentTypes',
      options: {
        publicFind: new Set([ARTICLE]),
        agentic: { indexNow: { ...INDEXNOW_ON.indexNow, contentTypes: [PAGE, ARTICLE] } },
      },
    },
    { name: 'without users-permissions', options: { usersPermissions: false } },
    { name: 'lookup fails', options: { permissionError: true } },
  ];
  for (const { name, options } of cases) {
    const fake = makeStrapi({ agentic: INDEXNOW_ON, rows: rowsOf(), ...options });
    registerIndexNow(fake.strapi);
    assert.deepEqual(await updatePage(fake), { documentId: 'p1' }, `${name}: the action is unchanged`);
    assert.equal(fake.calls.findMany.length, 0, `${name}: nothing read`);
    assert.deepEqual(await submitted(fake), [], `${name}: nothing submitted`);
    assert.equal(fake.calls.fetch.length, 0, `${name}: no request`);
    await fake.services['index-now'].stop();
  }

  // The readable type next to it still counts, also when contentTypes lists both.
  const listed = makeStrapi({
    rows: rowsOf(),
    publicFind: new Set([ARTICLE]),
    agentic: { indexNow: { ...INDEXNOW_ON.indexNow, contentTypes: [PAGE, ARTICLE] } },
  });
  registerIndexNow(listed.strapi);
  await updatePage(listed);
  await run(listed, { action: 'publish', uid: ARTICLE, params: { documentId: 'a1', locale: 'en' } });
  assert.deepEqual(await submitted(listed), [`${SITE}/articles/open`]);
  await listed.services['index-now'].stop();
});

test('IndexNow service: URLs need their content type; the Public role is asked again before the request', async () => {
  const fake = makeStrapi({ agentic: INDEXNOW_ON });
  const indexNow = fake.services['index-now'];
  assert.equal(indexNow.queue(['/pages/about']), 0, 'no content type: nothing waits');
  assert.equal(await indexNow.allows('plugin::users-permissions.user'), false);
  assert.equal(await indexNow.allows(PAGE), true);

  indexNow.queue(['/pages/about'], PAGE);
  indexNow.queue(['/articles/open'], ARTICLE);
  // Public find on pages is revoked before the request (the lifecycle subscriber resets the cache).
  fake.publicFind.delete(PAGE);
  clearPublicAccess(fake.strapi);
  assert.deepEqual(await indexNow.flush(), { sent: 1, status: 200 });
  assert.deepEqual(fake.calls.fetch[0].body.urlList, [`${SITE}/articles/open`]);

  const narrowed = makeStrapi({
    agentic: { indexNow: { ...INDEXNOW_ON.indexNow, contentTypes: [ARTICLE] } },
  });
  assert.equal(await narrowed.services['index-now'].allows(PAGE), false, 'contentTypes narrows');
  assert.equal(narrowed.calls.permission.length, 0, 'not listed: not even asked');
  await indexNow.stop();
});

/* ------------------------------------------------------------------------------------------------
 * Crawler visits (route, controller, counter)
 * --------------------------------------------------------------------------------------------- */

test('visits route: Content API token only, counted as crawler_visit with the short name', async () => {
  const route = routes['content-api'].routes.find((item) => item.path === '/agentic/visits');
  assert.equal(route.method, 'POST');
  assert.equal(route.handler, 'agentic.visit');
  assert.deepEqual(route.config.auth, {}, 'Strapi authenticates the token first');

  const off = makeStrapi();
  const ctxOf = (body, auth) => ({
    request: { body },
    state: auth ? { auth } : {},
    status: 404,
    notFound() {
      this.status = 404;
    },
    get: () => '',
    set() {},
  });
  const offCtx = ctxOf({ crawler: 'gptbot' }, { strategy: { name: 'api-token' } });
  await createController({ strapi: off.strapi }).visit(offCtx);
  assert.equal(offCtx.status, 404, 'analytics off: 404');

  const on = makeStrapi({ agentic: { analytics: { enabled: true, retentionDays: 30, clicks: true } } });
  const controller = createController({ strapi: on.strapi });
  for (const auth of [undefined, { strategy: { name: 'users-permissions' } }])
    await assert.rejects(controller.visit(ctxOf({ crawler: 'gptbot' }, auth)), /API token/);
  for (const body of [
    { crawler: 'Mozilla/5.0' },
    { crawler: 'unknownbot' },
    { crawler: 'gptbot', userAgent: GPTBOT_UA },
    { crawler: 'gptbot', ip: '203.0.113.9' },
    {},
  ])
    await assert.rejects(
      controller.visit(ctxOf(body, { strategy: { name: 'api-token' } })),
      /Validation/,
      JSON.stringify(body)
    );
  for (const name of ['api-token', 'content-api-token']) {
    const ctx = ctxOf({ crawler: 'gptbot' }, { strategy: { name } });
    await controller.visit(ctx);
    assert.equal(ctx.status, 204);
  }
  for (const { name } of KNOWN_CRAWLERS)
    await controller.visit(ctxOf({ crawler: name }, { strategy: { name: 'api-token' } }));
  await on.services['agentic-analytics'].stop();
  const keys = [...on.counters.keys()];
  assert.ok(keys.every((key) => /^agentic:\d{4}-\d{2}-\d{2}:crawler_visit:[a-z-]+$/.test(key)));
  const summary = await on.services['agentic-analytics'].summary({ days: 1 });
  assert.equal(summary.crawlerVisits.gptbot, 3);
  assert.equal(summary.totals.crawler_visit, 2 + KNOWN_CRAWLERS.length);
  assert.deepEqual(summary.crawlers, {}, 'Strapi requests and site visits are counted apart');
  assert.equal(
    on.services['agentic-analytics'].count('crawler_visit'),
    false,
    'a visit needs a crawler name'
  );
});

/* ------------------------------------------------------------------------------------------------
 * ?mex=html&mexHeadingIds= and api.noindex
 * --------------------------------------------------------------------------------------------- */

const VALUE = {
  time: 1,
  version: '2.31.7',
  blocks: [
    { id: 'h-intro', type: 'header', data: { text: 'Intro', level: 2 } },
    { id: 'p1', type: 'paragraph', data: { text: 'Synthetic text.' } },
  ],
};

/**
 * Fake Strapi for the render-output middleware.
 * @param {{ noindex?: boolean, calls: object[] }} input - Options.
 * @returns {object} Strapi.
 */
const outputStrapi = ({ noindex, calls }) => ({
  config: {
    get: (key, fallback) =>
      key === 'api.rest.prefix' ? '/api' : key === 'plugin::magic-editor-x.api.noindex' ? noindex : fallback,
  },
  log: { error() {}, warn() {} },
  contentType: (uid) => (uid === ARTICLE ? MODELS[ARTICLE] : undefined),
  getModel: (uid) => MODELS[uid],
  components: {},
  plugin: () => ({
    service: () => ({
      createGate: () => ({ teaserFor: async () => null, touched: () => false }),
      teaser: (value) => value,
      settings: () => ({ enabled: false }),
      transform: async (items, options) => {
        calls.push({ items, options });
        return items.map(() => '<p>x</p>');
      },
    }),
  }),
});

/**
 * Runs one Content API GET through the middleware.
 * @param {object} strapi - Fake.
 * @param {object} query - Query.
 * @param {number} [status] - Controller status.
 * @returns {Promise<object>} Context with `headers`.
 */
const getArticle = async (strapi, query, status = 200) => {
  const headers = {};
  const ctx = {
    method: 'GET',
    path: '/api/articles/abc',
    query,
    headers: {},
    status,
    state: { route: { handler: 'api::article.article.findOne', info: { type: 'content-api' } } },
    get: () => '',
    set: (name, value) => {
      headers[name.toLowerCase()] = value;
    },
    responseHeaders: headers,
  };
  await renderOutput({}, { strapi })(ctx, async () => {
    ctx.body = status === 200 ? { data: { documentId: 'abc', locale: 'en', body: VALUE } } : null;
  });
  return ctx;
};

test('mexHeadingIds: html only, true/false passed to the renderer, invalid values answer 400', async () => {
  assert.equal(renderOutput.HEADING_IDS_PARAM, 'mexHeadingIds');
  const calls = [];
  const strapi = outputStrapi({ calls });
  await getArticle(strapi, { mex: 'html' });
  assert.equal(calls[0].items[0].render, undefined, 'default unchanged');
  await getArticle(strapi, { mex: 'html', mexHeadingIds: 'true' });
  assert.deepEqual(calls[1].items[0].render, { headingIds: true });
  await getArticle(strapi, { mex: 'html', mexHeadingIds: 'false' });
  assert.deepEqual(calls[2].items[0].render, { headingIds: false });
  await getArticle(strapi, { mex: 'html', mexHeadingIds: 'true', mexBlockIds: 'true' });
  assert.deepEqual(calls[3].items[0].render, { blockIds: { field: 'body' }, headingIds: true });
  await getArticle(strapi, { mex: 'markdown', mexHeadingIds: 'true' });
  assert.equal(calls[4].items[0].render, undefined, 'other formats ignore it');
  for (const mexHeadingIds of ['yes', '1', ['true'], ''])
    await assert.rejects(
      getArticle(strapi, { mex: 'html', mexHeadingIds }),
      (error) => error.name === 'ValidationError'
    );
});

test('mexHeadingIds: the HTML gets the stable mex-h-<blockId> anchors of the table of contents', async () => {
  const strapi = {
    config: { get: (_key, fallback) => fallback },
    log: { debug() {}, warn() {}, error() {}, info() {} },
    contentType: () => undefined,
    getModel: () => undefined,
  };
  const service = createReferences({ strapi });
  const [on, off, plain] = await service.transform(
    [
      { value: VALUE, locale: 'en', render: { headingIds: true } },
      { value: VALUE, locale: 'en', render: { headingIds: false } },
      { value: VALUE, locale: 'en' },
    ],
    { format: 'html', auth: null }
  );
  assert.match(on, /<h2 id="mex-h-h-intro" class="mex-header">Intro<\/h2>/);
  assert.doesNotMatch(off, / id="/);
  assert.equal(plain, off, 'without the option the output is unchanged');
});

test('api.noindex: X-Robots-Tag on successful ?mex responses only, off by default', async () => {
  const calls = [];
  const plain = await getArticle(outputStrapi({ calls }), { mex: 'html' });
  assert.equal(plain.responseHeaders['x-robots-tag'], undefined, 'off by default');
  const strapi = outputStrapi({ noindex: true, calls });
  for (const mex of ['html', 'markdown', 'text', 'json', 'blocks', 'digest']) {
    const ctx = await getArticle(strapi, { mex });
    assert.equal(ctx.responseHeaders['x-robots-tag'], 'noindex', mex);
  }
  assert.equal(
    (await getArticle(strapi, {})).responseHeaders['x-robots-tag'],
    undefined,
    'stored JSON unchanged'
  );
  assert.equal((await getArticle(strapi, { mex: 'html' }, 404)).responseHeaders['x-robots-tag'], undefined);
});
