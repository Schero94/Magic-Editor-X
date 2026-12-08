// Paywall (2.20) end to end on a real Strapi: boots the installed @strapi/strapi with the built
// plugin, users-permissions and GraphQL (tests/paywall-host/host.mjs: SQLite, random secrets,
// loopback only), seeds synthetic articles with a paywall break, and proves that callers who are
// not entitled never receive anything after the break through any output path, while entitled
// callers and the admin get everything. Every gated part holds the word SECRET; the free preview
// never does. CI job `paywall-host`. Needs `npm run build` and a built better-sqlite3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { startHost, apiClient } from './host.mjs';
import { validateAgentic } from '../../shared/agentic/index.mjs';

const require = createRequire(import.meta.url);
const strapiVersion = require('@strapi/strapi/package.json').version;

const UID = 'api::article.article';
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const head = (id, text) => ({ id, type: 'header', data: { text, level: 2 } });
const BREAK = (id = 'pw1') => ({ id, type: 'paywall', data: { _mex: 1 } });
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });

/**
 * A gated value: free intro, break, secret heading, paragraph and link.
 * @param {string} tag - Distinguishes the values.
 * @param {string} [word] - Word in every gated text (SECRET, or OPENPART for the free entry).
 * @returns {object} Value.
 */
const gatedValue = (tag, word = 'SECRET') =>
  value(
    head(`h${tag}`, `Free heading ${tag}`),
    para(`f${tag}`, `Free intro ${tag} for every reader.`),
    BREAK(`b${tag}`),
    head(`s${tag}`, `${word} heading ${tag}`),
    para(
      `t${tag}`,
      `${word} body ${tag} <a href="https://${word.toLowerCase()}-${tag}.example/x">${word} link</a>`
    )
  );

const CALLERS = ['anonymous', 'free user', 'read-only token'];
const ENTITLED = ['premium user', 'full-access token'];

let host;
let api;
const tokens = {};
const ids = {};

/**
 * Calls the API as one caller.
 * @param {string} who - Caller name.
 * @param {string} url - URL.
 * @param {{ method?: string, body?: unknown, headers?: object }} [options] - Options.
 * @returns {Promise<{ status: number, body: any, text: string, headers: Headers }>} Response.
 */
const as = (who, url, { method = 'GET', body, headers } = {}) =>
  api(method, url, { token: tokens[who], body, headers });

/**
 * GraphQL request as one caller.
 * @param {string} who - Caller name.
 * @param {string} query - Query.
 * @returns {Promise<{ status: number, body: any, text: string }>} Response.
 */
const gql = (who, query) => as(who, '/graphql', { method: 'POST', body: { query } });

const noLeak = (response, label) => {
  assert.ok(!/SECRET/.test(response.text), `${label}: the gated part leaked`);
  assert.ok(!/secret-/.test(response.text), `${label}: a gated link leaked`);
};
const hasAll = (response, label) =>
  assert.ok(/SECRET/.test(response.text), `${label}: entitled caller lost content`);

test.before(async () => {
  host = await startHost();
  api = apiClient(host.baseUrl);
  const { app } = host;
  await app.plugin('i18n').service('locales').create({ code: 'de', name: 'German (de)' });

  const roles = app.db.query('plugin::users-permissions.role');
  const permissions = app.db.query('plugin::users-permissions.permission');
  const roleIds = {};
  for (const type of ['public', 'authenticated'])
    roleIds[type] = (await roles.findOne({ where: { type } })).id;
  for (const type of ['premium', 'free'])
    roleIds[type] = (await roles.create({ data: { name: type, type, description: 'synthetic' } })).id;
  for (const role of Object.values(roleIds))
    for (const action of [
      'api::article.article.find',
      'api::article.article.findOne',
      'api::shelf.shelf.find',
      'plugin::users-permissions.user.me',
    ])
      await permissions.create({ data: { action, role } });

  const users = app.db.query('plugin::users-permissions.user');
  const userIds = [];
  const jwt = app.plugin('users-permissions').service('jwt');
  for (const [who, role] of [
    ['premium user', roleIds.premium],
    ['free user', roleIds.free],
  ]) {
    const user = await users.create({
      data: {
        username: `${role}-${randomBytes(3).toString('hex')}`,
        email: `${randomBytes(4).toString('hex')}@example.test`,
        provider: 'local',
        confirmed: true,
        blocked: false,
        role,
      },
    });
    tokens[who] = await jwt.issue({ id: user.id });
    userIds.push(user.id);
  }
  const apiTokens = app.service('admin::api-token');
  for (const [who, type] of [
    ['read-only token', 'read-only'],
    ['full-access token', 'full-access'],
  ]) {
    const created = await apiTokens.create({
      name: `${type}-${randomBytes(3).toString('hex')}`,
      type,
      lifespan: null,
      description: '',
    });
    tokens[who] = created.accessKey;
  }

  const docs = app.documents(UID);
  const gated = await docs.create({
    locale: 'en',
    data: {
      title: 'Gated',
      slug: 'gated',
      free: false,
      body: gatedValue('body'),
      summary: value(para('w1', 'One two three four five SECRET six seven'), para('w2', 'SECRET rest')),
      notes: value(para('n1', 'Open notes without a paywall')),
      sections: [{ heading: 'Section', text: gatedValue('section') }],
      zone: [{ __component: 'blocks.note', label: 'Zone', body: gatedValue('zone') }],
    },
  });
  ids.gated = gated.documentId;
  await docs.publish({ documentId: ids.gated, locale: 'en' });
  // A draft that differs from the published version, and a German version.
  await docs.update({ documentId: ids.gated, locale: 'en', data: { body: gatedValue('draft') } });
  await docs.update({
    documentId: ids.gated,
    locale: 'de',
    data: { title: 'Gesperrt', slug: 'gesperrt', body: gatedValue('de') },
  });
  await docs.publish({ documentId: ids.gated, locale: 'de' });

  const free = await docs.create({
    locale: 'en',
    data: { title: 'Free', slug: 'free', free: true, body: gatedValue('free', 'OPENPART') },
  });
  ids.free = free.documentId;
  await docs.publish({ documentId: ids.free, locale: 'en' });

  await app.documents('api::shelf.shelf').create({ data: { name: 'Shelf', articles: [ids.gated] } });
  const gatedRow = await app.db
    .query(UID)
    .findOne({ where: { documentId: ids.gated, locale: 'en', publishedAt: { $notNull: true } } });
  for (const id of userIds) await users.update({ where: { id }, data: { favorite: gatedRow.id } });
});

test.after(async () => {
  if (host) await host.destroy();
});

test(`REST stored JSON: teaser for callers that are not entitled (Strapi ${strapiVersion})`, async () => {
  for (const who of CALLERS) {
    const one = await as(who, `/api/articles/${ids.gated}?populate=*`);
    assert.equal(one.status, 200, who);
    noLeak(one, `${who} findOne`);
    const body = one.body.data.body;
    assert.deepEqual(
      body.blocks.map((block) => block.id),
      ['hbody', 'fbody']
    );
    assert.equal(body.paywall.gated, true);
    assert.equal(body.paywall.marker, '…');
    assert.deepEqual(body.paywall.preview, { blocks: 2, words: 9 });
    assert.equal(body.paywall.continueUrl, '/articles/gated');
    // Word fallback: the first five words, then the marker.
    assert.equal(one.body.data.summary.blocks.length, 1);
    assert.equal(one.body.data.summary.blocks[0].data.text, 'One two three four five');
    // A field without a paywall is unchanged.
    assert.equal(one.body.data.notes.blocks[0].data.text, 'Open notes without a paywall');
    assert.equal(one.body.data.notes.paywall, undefined);
    assert.match(one.headers.get('vary') || '', /Authorization/i);
    assert.match(one.headers.get('cache-control') || '', /private/);

    const list = await as(who, '/api/articles?populate[sections]=true&populate[zone]=true');
    assert.equal(list.status, 200, who);
    noLeak(list, `${who} find`);
  }
});

test('REST stored JSON: entitled callers get everything', async () => {
  for (const who of ENTITLED) {
    const one = await as(who, `/api/articles/${ids.gated}?populate=*`);
    assert.equal(one.status, 200, who);
    hasAll(one, who);
    assert.equal(one.body.data.body.paywall, undefined);
    assert.equal(one.body.data.body.blocks.length, 5);
  }
});

test('REST ?mex= formats never carry the gated part', async () => {
  for (const format of ['json', 'html', 'text', 'markdown', 'blocks', 'digest', 'agent']) {
    for (const who of CALLERS) {
      const response = await as(who, `/api/articles/${ids.gated}?populate=*&mex=${format}`);
      assert.equal(response.status, 200, `${who} ${format}`);
      noLeak(response, `${who} mex=${format}`);
      assert.match(response.text, /…/, `${who} mex=${format} marker`);
    }
    for (const who of ENTITLED) {
      const response = await as(who, `/api/articles/${ids.gated}?populate=*&mex=${format}`);
      assert.equal(response.status, 200, `${who} ${format}`);
      hasAll(response, `${who} mex=${format}`);
    }
  }
  const html = await as('anonymous', `/api/articles/${ids.gated}?mex=html&mexBlockIds=true`);
  assert.match(html.body.data.body, /class="mex-teaser"/);
  assert.match(html.body.data.body, /<a href="\/articles\/gated">Continue reading<\/a>/);
  const full = await as('premium user', `/api/articles/${ids.gated}?mex=html`);
  assert.match(full.body.data.body, /<div class="mex-paywalled">/);
  const digest = await as('anonymous', `/api/articles/${ids.gated}?mex=digest`);
  const { offer: digestOffer, ...digestPaywall } = digest.body.data.body.paywall;
  assert.deepEqual(digestPaywall, {
    gated: true,
    preview: { blocks: 2, words: 9 },
    continueUrl: '/articles/gated',
  });
  assert.equal(digestOffer.id, 'monthly-pass');
  assert.equal(digest.body.data.body.structuredData.article.isAccessibleForFree, false);
  assert.equal(digest.body.data.body.outline.length, 1);
  assert.equal(digest.body.data.body.links.length, 0);
  // MAW 1.0 (agentic.enabled in this host): the agent document and the digest key `agentic`.
  for (const url of [`/api/articles/${ids.gated}?mex=agent`, `/api/articles/${ids.gated}?mex=digest`]) {
    const answer = await as('anonymous', url);
    const doc = url.endsWith('agent') ? answer.body.data.body : answer.body.data.body.agentic;
    assert.deepEqual(validateAgentic(doc), [], url);
    assert.equal(doc.type, 'premiumContent');
    assert.equal(doc.access.status, 'locked');
    assert.equal(doc.canonicalUrl, 'https://www.example.test/articles/gated');
    assert.equal(
      doc.actions.find((action) => action.type === 'read').url,
      'https://www.example.test/articles/gated'
    );
    assert.equal(doc.title, 'Gated');
    // 2.21: the field's default offer (config `paywall.offers`, field option `paywallOffer`).
    assert.equal(doc.access.type, 'subscription_required');
    assert.equal(doc.offers[0].url, 'https://www.example.test/subscribe?plan=monthly');
    assert.equal(doc.actions[0].type, 'subscribe');
    assert.equal(doc.structuredData[0].offers[0].price, '4.99');
    assert.match(answer.headers.get('cache-control') || '', /private/);
  }
  for (const who of CALLERS) {
    const raw = await as(who, `/api/articles/${ids.gated}`);
    assert.equal(raw.body.data.body.paywall.offer.price.text, 'EUR 4.99 per month', who);
    assert.match((await as(who, `/api/articles/${ids.gated}?mex=html`)).body.data.body, /class="mex-offer"/);
  }
  for (const who of ENTITLED) {
    const raw = await as(who, `/api/articles/${ids.gated}?mex=html`);
    assert.doesNotMatch(raw.body.data.body, /mex-offer/, who);
  }
  const unlocked = await as('premium user', `/api/articles/${ids.gated}?mex=agent`);
  assert.equal(unlocked.body.data.body.access.status, 'unlocked');
  assert.equal(unlocked.body.data.notes.access.status, 'open');
  const fullDigest = await as('full-access token', `/api/articles/${ids.gated}?mex=digest`);
  assert.deepEqual(fullDigest.body.data.body.structuredData.article.hasPart, [
    { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.mex-paywalled' },
  ]);
});

test('drafts, locales and populated relations are gated too', async () => {
  for (const who of CALLERS) {
    noLeak(await as(who, `/api/articles/${ids.gated}?status=draft&populate=*`), `${who} draft`);
    noLeak(await as(who, `/api/articles/${ids.gated}?locale=de&populate=*`), `${who} de`);
    noLeak(await as(who, '/api/articles?locale=de&mex=markdown'), `${who} de markdown`);
    noLeak(await as(who, '/api/shelves?populate=articles'), `${who} relation`);
    noLeak(await as(who, '/api/shelves?populate[articles][populate]=*&mex=html'), `${who} relation html`);
  }
  hasAll(await as('premium user', '/api/shelves?populate=articles'), 'premium relation');
  // users-permissions route: /api/users/me populating a paywalled entry.
  const me = await as('free user', '/api/users/me?populate=favorite');
  assert.equal(me.status, 200);
  assert.ok(me.body.favorite && me.body.favorite.body, 'favorite populated');
  noLeak(me, 'users/me');
  hasAll(await as('premium user', '/api/users/me?populate=favorite'), 'premium users/me');
});

test('filters and sorts by a paywalled field are refused for callers that are not entitled', async () => {
  const probes = [
    '/api/articles?filters[body][$containsi]=SECRET',
    '/api/articles?filters[$or][0][body][$containsi]=SECRET',
    '/api/articles?filters[sections][text][$containsi]=SECRET',
    '/api/articles?sort=body:asc',
    '/api/shelves?filters[articles][body][$containsi]=SECRET',
    '/api/shelves?populate[articles][filters][body][$containsi]=SECRET',
  ];
  for (const url of probes) {
    for (const who of CALLERS) {
      const response = await as(who, url);
      assert.equal(response.status, 400, `${who} ${url}`);
      noLeak(response, `${who} ${url}`);
    }
    const entitled = await as('premium user', url);
    assert.equal(entitled.status, 200, `premium ${url}`);
  }
  // A field without a paywall stays filterable.
  assert.equal((await as('anonymous', '/api/articles?filters[notes][$notNull]=true')).status, 200);
});

test('GraphQL: stored, rendered, resolved, blocks and digest fields are gated', async () => {
  const query = `{ articles { documentId body summary bodyRendered(format: HTML) md: bodyRendered(format: MARKDOWN)
    txt: bodyRendered(format: TEXT) bodyResolved bodyBlocks bodyDigest bodyAgent
    sections { text textRendered textDigest } zone { ... on ComponentBlocksNote { body bodyRendered } } } }`;
  for (const who of CALLERS) {
    const response = await gql(who, query);
    assert.equal(response.status, 200, who);
    assert.equal(response.body.errors, undefined, JSON.stringify(response.body.errors));
    noLeak(response, `${who} graphql`);
    const gated = response.body.data.articles.find((article) => article.documentId === ids.gated);
    assert.equal(gated.body.paywall.gated, true);
    assert.match(gated.bodyRendered, /mex-teaser/);
    assert.equal(gated.bodyAgent.access.status, 'locked');
    assert.equal(gated.bodyDigest.agentic.access.status, 'locked');
  }
  for (const who of ENTITLED) hasAll(await gql(who, query), `${who} graphql`);
  const draft = await gql('anonymous', '{ articles(status: DRAFT) { body bodyRendered } }');
  noLeak(draft, 'graphql draft');
  const de = await gql('free user', '{ articles(locale: "de") { body bodyDigest } }');
  noLeak(de, 'graphql de');
  const filter = await gql(
    'anonymous',
    '{ articles(filters: { body: { containsi: "SECRET" } }) { documentId } }'
  );
  assert.ok(filter.body.errors && filter.body.errors.length, 'GraphQL filter refused');
  noLeak(filter, 'graphql filter');
});

test('the isEntitled hook opens free entries and fails closed', async () => {
  const free = await as('anonymous', `/api/articles/${ids.free}`);
  assert.match(free.text, /OPENPART/, 'free entry');
  const failing = await as('premium user', `/api/articles/${ids.gated}`, {
    headers: { 'x-mex-test-hook': 'throw' },
  });
  assert.equal(failing.status, 200);
  noLeak(failing, 'hook failure');
});

test('the Content Manager (admin) keeps full access', async () => {
  const register = await api('POST', '/admin/register-admin', {
    body: {
      firstname: 'Pay',
      lastname: 'Wall',
      email: 'paywall-owner@example.test',
      password: `Mx1!${randomBytes(12).toString('base64url')}`,
    },
  });
  assert.ok([200, 201].includes(register.status));
  const response = await api('GET', `/content-manager/collection-types/${UID}/${ids.gated}?locale=en`, {
    token: register.body.data.token,
  });
  assert.equal(response.status, 200);
  hasAll(response, 'content manager');
});
