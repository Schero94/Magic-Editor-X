// 2.26 editor side of the agentic layer on a fake Strapi with the real services: the offer list
// for the break block's picker (GET /agentic/offers, id/title/state only) and the agent preview
// (POST /agentic/preview): RBAC `access`, a strict bounded body, Content Manager access to the
// field, the paywall cut for an anonymous reader without access (also when `isEntitled` would let
// someone in), no reference resolved, and the MAW output only while `agentic.enabled`.
// Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const createAgentic = require('../server/src/services/agentic.js');
const createPaywall = require('../server/src/services/paywall.js');
const createReferences = require('../server/src/services/references.js');
const createEditor = require('../server/src/services/agentic-editor.js');
const createController = require('../server/src/controllers/agentic.js');
const createConfigController = require('../server/src/controllers/config.js');
const routes = require('../server/src/routes/index.js');
const { ACTIONS } = require('../server/src/permissions.js');

const EDITOR = 'plugin::magic-editor-x.richtext';
const ARTICLE = 'api::article.article';
const BASE = 'https://www.example.test';
const NOW = Date.parse('2026-12-09T12:00:00Z');

const OFFERS = [
  {
    id: 'monthly-pass',
    title: 'Monthly pass',
    billingModel: 'subscription',
    billingInterval: { unit: 'month', count: 1 },
    price: { amount: '4.99', currency: 'EUR' },
    url: '/subscribe?plan=monthly-synthetic-path',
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

const VALUE = {
  time: 1,
  version: '2.31.7',
  blocks: [
    { id: 'a1', type: 'paragraph', data: { text: 'Free part of the synthetic article.' } },
    { id: 'pw', type: 'paywall', data: { _mex: 1 } },
    { id: 'a2', type: 'paragraph', data: { text: 'Paid part that only subscribers read.' } },
    {
      id: 'a3',
      type: 'paragraph',
      data: {
        text: 'A <a href="/x" data-mex-uid="api::article.article" data-mex-document-id="other1">link</a>.',
      },
    },
  ],
};

const OPEN_VALUE = {
  time: 1,
  version: '2.31.7',
  blocks: [
    { id: 'b1', type: 'paragraph', data: { text: 'Open text.' } },
    {
      id: 'b2',
      type: 'paragraph',
      data: {
        text: 'See <a href="/articles/other" data-mex-uid="api::article.article" data-mex-document-id="other1">the other article</a>.',
      },
    },
  ],
};

/**
 * Fake Strapi wired to the real paywall, agentic, references and editor services.
 * @param {{ agentic?: object, paywall?: object, can?: { read?: boolean, create?: boolean, field?: boolean }, checkField?: Function }} [overrides] - Config and permissions.
 * @returns {{ strapi: object, services: object, calls: object }} Fake.
 */
const makeStrapi = ({ agentic = {}, paywall = {}, can = {}, checkField, provenance } = {}) => {
  const plugin = {
    ...config.default,
    ...(provenance ? { provenance } : {}),
    agentic: { ...config.default.agentic, ...agentic },
    paywall: { ...config.default.paywall, ...paywall },
    links: { ...config.default.links, urlPattern: '/articles/{slug}' },
  };
  const calls = { checkField: [], verify: 0, documents: 0, isEntitled: 0 };
  const article = {
    uid: ARTICLE,
    kind: 'collectionType',
    info: { singularName: 'article', pluralName: 'articles' },
    attributes: {
      title: { type: 'string' },
      summary: { type: 'text' },
      slug: { type: 'uid' },
      secret: { type: 'json' },
      body: {
        type: 'json',
        customField: EDITOR,
        options: { paywall: 'break', paywallOffer: 'monthly-pass' },
      },
      open: { type: 'json', customField: EDITOR, options: {} },
      notes: { type: 'json', customField: EDITOR, options: { agentic: 'off' } },
    },
  };
  const services = {};
  const permissions = { read: true, create: true, field: true, ...can };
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
    contentTypes: { [ARTICLE]: article },
    components: {},
    contentType: (uid) => (uid === ARTICLE ? article : undefined),
    getModel: (uid) => (uid === ARTICLE ? article : undefined),
    // Reference lookups must never run in the preview (no Content API auth).
    auth: {
      verify: async () => {
        calls.verify += 1;
      },
    },
    documents: () => ({
      findMany: async () => {
        calls.documents += 1;
        return [{ documentId: 'other1', title: 'Other', slug: 'other', publishedAt: '2026-01-01' }];
      },
    }),
    contentAPI: { sanitize: { output: async (row) => row } },
    plugin: (name) => {
      if (name === 'magic-editor-x') return { service: (id) => services[id] };
      if (name === 'content-manager')
        return {
          service: () => ({
            create: () => ({
              cannot: {
                read: (_entity, field) => !permissions.read || (field !== undefined && !permissions.field),
                create: (_entity, field) =>
                  !permissions.create || (field !== undefined && !permissions.field),
              },
            }),
          }),
        };
      return null;
    },
  };
  services.agentic = createAgentic({ strapi });
  services.paywall = createPaywall({ strapi });
  services.references = createReferences({ strapi });
  services.templates = { syncedSources: async () => new Map() };
  services.access = {
    checkField: async (input) => {
      calls.checkField.push(input);
      if (checkField) return checkField(input);
      return { canRead: true, locale: null };
    },
  };
  services['agentic-editor'] = createEditor({ strapi });
  return { strapi, services, calls };
};

const ABILITY = { can: () => true };

test('routes: GET /agentic/offers and POST /agentic/preview need plugin access', () => {
  for (const [method, path, handler] of [
    ['GET', '/agentic/offers', 'agentic.offerChoices'],
    ['POST', '/agentic/preview', 'agentic.preview'],
  ]) {
    const route = routes.admin.routes.find((entry) => entry.path === path && entry.method === method);
    assert.ok(route, path);
    assert.equal(route.handler, handler);
    assert.equal(route.config.policies[0], 'admin::isAuthenticatedAdmin');
    assert.deepEqual(route.config.policies[1].config.actions, [ACTIONS.access]);
  }
});

test('offers: id, title and state in config order; no price, URL or terms', () => {
  const { services } = makeStrapi({ paywall: { offers: OFFERS } });
  const list = services['agentic-editor'].offers({ now: NOW });
  assert.deepEqual(list, [
    { id: 'monthly-pass', title: 'Monthly pass', state: 'active' },
    { id: 'old-pass', title: 'Old pass', state: 'expired' },
  ]);
  const text = JSON.stringify(list);
  for (const secret of ['4.99', 'EUR', 'synthetic-path', '/old']) assert.equal(text.includes(secret), false);
  assert.deepEqual(makeStrapi().services['agentic-editor'].offers(), []);
});

test('offers controller: { data } and a strict query', async () => {
  const { strapi } = makeStrapi({ paywall: { offers: OFFERS } });
  const controller = createController({ strapi });
  const ctx = { query: {} };
  await controller.offerChoices(ctx);
  assert.deepEqual(
    ctx.body.data.map((offer) => offer.id),
    ['monthly-pass', 'old-pass']
  );
  await assert.rejects(controller.offerChoices({ query: { all: 'true' } }), { name: 'ValidationError' });
});

test('preview: the paywall cuts the value for an anonymous reader, isEntitled is not asked', async () => {
  const { services, calls } = makeStrapi({
    paywall: {
      offers: OFFERS,
      continueUrl: '/articles/{slug}',
      // Would let everyone in on a real request; the preview shows the cut anyway.
      isEntitled: () => {
        calls.isEntitled += 1;
        return true;
      },
    },
  });
  const result = await services['agentic-editor'].preview({
    userAbility: ABILITY,
    uid: ARTICLE,
    field: 'body',
    value: VALUE,
    attributes: { title: 'Synthetic title', slug: 'synthetic-article' },
  });
  assert.equal(result.gated, true);
  assert.equal(result.agentic, false);
  assert.equal(result.fieldOptedOut, false);
  assert.deepEqual(Object.keys(result.formats), ['html', 'markdown', 'text']);
  for (const format of ['html', 'markdown', 'text']) {
    const output = String(result.formats[format]);
    assert.match(output, /Free part of the synthetic article/, format);
    assert.equal(output.includes('Paid part'), false, format);
    assert.equal(output.includes('A link'), false, format);
    // The field's default offer (field option `paywallOffer`) and the continue link.
    assert.match(output, /Monthly pass/, format);
  }
  assert.equal(calls.isEntitled, 0);
  assert.equal(calls.verify, 0);
  assert.equal(calls.documents, 0);
});

test('preview: a saved entry gets its continue link from the form values (no offers configured)', async () => {
  const { services } = makeStrapi({ paywall: { continueUrl: '/articles/{slug}' } });
  const result = await services['agentic-editor'].preview({
    userAbility: ABILITY,
    uid: ARTICLE,
    field: 'body',
    documentId: 'abc123',
    value: VALUE,
    attributes: { slug: 'synthetic-article' },
  });
  assert.equal(result.gated, true);
  assert.match(result.formats.html, /href="\/articles\/synthetic-article"/);
  assert.equal(result.formats.html.includes('Paid part'), false);
});

test('preview: references stay unresolved; the MAW output follows agentic.enabled and the field option', async () => {
  const off = makeStrapi();
  const plain = await off.services['agentic-editor'].preview({
    userAbility: ABILITY,
    uid: ARTICLE,
    field: 'open',
    value: OPEN_VALUE,
  });
  assert.equal(plain.gated, false);
  assert.equal('agent' in plain.formats, false);
  assert.match(plain.formats.html, /the other article/);
  assert.equal(plain.formats.html.includes('href'), false);
  assert.equal(off.calls.verify + off.calls.documents, 0);

  const on = makeStrapi({ agentic: { enabled: true, publicUrl: BASE } });
  const agentic = await on.services['agentic-editor'].preview({
    userAbility: ABILITY,
    uid: ARTICLE,
    field: 'open',
    value: OPEN_VALUE,
    attributes: { title: 'Synthetic title', summary: 'Short synthetic summary', secret: 'never' },
  });
  assert.equal(agentic.agentic, true);
  assert.deepEqual(Object.keys(agentic.formats), ['html', 'markdown', 'text', 'agent']);
  const doc = agentic.formats.agent;
  assert.equal(doc.schemaVersion, '1.0');
  assert.equal(doc.title, 'Synthetic title');
  assert.equal(doc.description, 'Short synthetic summary');
  assert.equal(JSON.stringify(doc).includes('never'), false);

  const optedOut = await on.services['agentic-editor'].preview({
    userAbility: ABILITY,
    uid: ARTICLE,
    field: 'notes',
    value: OPEN_VALUE,
  });
  assert.equal(optedOut.fieldOptedOut, true);
  assert.equal(optedOut.formats.agent, null);
});

test('preview: Content Manager access to the document or, for a new entry, to the type and field', async () => {
  // Saved entry: access.checkField decides (404 when denied).
  const saved = makeStrapi({
    checkField: () => {
      const error = new Error('Not found');
      error.name = 'NotFoundError';
      throw error;
    },
  });
  await assert.rejects(
    saved.services['agentic-editor'].preview({
      userAbility: ABILITY,
      uid: ARTICLE,
      field: 'body',
      documentId: 'abc123',
      locale: 'en',
      value: VALUE,
    }),
    { name: 'NotFoundError' }
  );
  assert.deepEqual(saved.calls.checkField[0], {
    userAbility: ABILITY,
    uid: ARTICLE,
    documentId: 'abc123',
    locale: 'en',
    field: 'body',
  });

  // New entry: read or create permission on the type and the field.
  const preview = (services, field = 'body') =>
    services['agentic-editor'].preview({ userAbility: ABILITY, uid: ARTICLE, field, value: VALUE });
  await assert.rejects(preview(makeStrapi({ can: { read: false, create: false } }).services), {
    name: 'NotFoundError',
  });
  await assert.rejects(preview(makeStrapi({ can: { field: false } }).services), { name: 'NotFoundError' });
  assert.equal((await preview(makeStrapi({ can: { read: false } }).services)).gated, true);
  // Unknown types, plugin types and fields that are not editor fields answer 404 too.
  await assert.rejects(preview(makeStrapi().services, 'title'), { name: 'NotFoundError' });
  await assert.rejects(
    makeStrapi().services['agentic-editor'].preview({
      userAbility: ABILITY,
      uid: 'api::missing.missing',
      field: 'body',
      value: VALUE,
    }),
    { name: 'NotFoundError' }
  );
  await assert.rejects(
    makeStrapi().services['agentic-editor'].preview({ uid: ARTICLE, field: 'body', value: VALUE }),
    { name: 'NotFoundError' }
  );
});

test('preview controller: strict, bounded body; the caller ability is passed on', async () => {
  const { strapi, calls } = makeStrapi();
  const controller = createController({ strapi });
  const ctx = {
    state: { userAbility: ABILITY },
    request: { body: { uid: ARTICLE, field: 'body', documentId: 'abc123', value: VALUE } },
  };
  await controller.preview(ctx);
  assert.equal(ctx.body.data.gated, true);
  assert.equal(calls.checkField[0].userAbility, ABILITY);

  const bad = [
    { uid: ARTICLE, field: 'body', value: VALUE, extra: true },
    { uid: 'plugin::users-permissions.user', field: 'body', value: VALUE },
    { uid: ARTICLE, field: 'body; drop', value: VALUE },
    { uid: ARTICLE, field: 'body', value: { blocks: 'nope' } },
    {
      uid: ARTICLE,
      field: 'body',
      value: { blocks: Array.from({ length: 5001 }, () => ({ type: 'paragraph' })) },
    },
    { uid: ARTICLE, field: 'body', documentId: 'NOT VALID', value: VALUE },
    { uid: ARTICLE, field: 'body', value: VALUE, attributes: { 'bad key': 'x' } },
    {
      uid: ARTICLE,
      field: 'body',
      value: VALUE,
      attributes: Object.fromEntries(Array.from({ length: 201 }, (_, index) => [`a${index}`, 'x'])),
    },
  ];
  for (const body of bad)
    await assert.rejects(controller.preview({ state: { userAbility: ABILITY }, request: { body } }), {
      name: 'ValidationError',
    });
});

test('config: the editor learns whether the agentic layer is on and how many offers exist', async () => {
  const { strapi, services } = makeStrapi({ agentic: { enabled: true }, paywall: { offers: OFFERS } });
  services.settings = {
    get: async () => ({
      ai: { enabled: false, actions: [] },
      languageTool: { enabled: false },
      contentChecks: {},
    }),
  };
  services.ai = { ACTIONS: [], LANGUAGES: [], TONES: [] };
  services.collaboration = { isRunning: () => false };
  services.editor = { attachmentTypes: () => [] };
  services.media = { isPrivate: async () => false };
  services['link-schedule'] = { settings: () => ({ enabled: false }) };
  services.blocks = { summaries: () => [], annotationSummaries: () => [] };
  const controller = createConfigController({ strapi });
  const ctx = { state: { userAbility: { can: () => false } } };
  await controller.get(ctx);
  assert.deepEqual(ctx.body.data.agentic, { enabled: true, offers: 2 });
});

test('preview (2.30): the AI provenance of the editor shows as agents get it while the label is on', async () => {
  const value = {
    ...OPEN_VALUE,
    provenance: { origin: 'ai-assisted', editoriallyReviewed: false, updatedBy: 'ai' },
  };
  const input = { userAbility: ABILITY, uid: ARTICLE, field: 'open', value };
  const off = await makeStrapi().services['agentic-editor'].preview(input);
  assert.equal(off.formats.html.includes('mex-provenance'), false, 'off by default');
  const on = makeStrapi({
    agentic: { enabled: true, publicUrl: BASE },
    provenance: { enabled: true, label: { enabled: true, position: 'start', text: {} } },
  });
  const result = await on.services['agentic-editor'].preview({
    ...input,
    attributes: { title: 'Synthetic title' },
  });
  assert.match(
    result.formats.html,
    /^<p class="mex-provenance" data-mex-provenance="ai-assisted">Created with AI assistance\.<\/p>/
  );
  assert.ok(result.formats.markdown.startsWith('*Created with AI assistance.*\n\n'));
  assert.equal(result.formats.agent.provenance.origin, 'ai-assisted');
  assert.equal(
    result.formats.agent.structuredData[0].digitalSourceType,
    'https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource'
  );
});
