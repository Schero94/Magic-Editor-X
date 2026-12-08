// Paywall (2.20): the shared cut, the renderers' teaser and full modes, the digest's
// structured data, Strapi Blocks output, presets, the entitlement service and the filter guard.
// Every gated text holds the word SECRET; no teaser output may contain it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import React from 'react';
import ReactDOMServer from 'react-dom/server';
import { h, createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import {
  planPaywall,
  teaserValue,
  isGatedValue,
  isPaywallBlock,
  paywallFallbackOf,
  paywallModeOf,
  blockWords,
  teaserMetaOf,
  PAYWALL_LIMITS,
} from '../shared/paywall.mjs';
import {
  renderHtml,
  renderMarkdown,
  renderText,
  renderDigest,
  renderStrapiBlocks,
  renderTree,
} from '../shared/render/index.mjs';
import { resolveFieldPreset, isBlockAllowed, isBlockOffered, checkPreset } from '../shared/presets.mjs';
import { MagicEditorXContent as ReactContent } from '../shared/frameworks/react.mjs';
import { MagicEditorXContent as VueContent } from '../shared/frameworks/vue.mjs';

const require = createRequire(import.meta.url);
const paywallService = require('../server/src/services/paywall.js');
const {
  gatedFilterField,
  gatedSortField,
  gatedPopulateField,
  createPaywallFilterGuard,
} = require('../server/src/utils/paywall-filters.js');
const config = require('../server/src/config/index.js');

const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const head = (id, text) => ({ id, type: 'header', data: { text, level: 2 } });
const BREAK = { id: 'pw', type: 'paywall', data: { _mex: 1 } };
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });
const GATED = value(
  head('h1', 'Free heading'),
  para('p1', 'Free <b>intro</b> text.'),
  BREAK,
  head('h2', 'SECRET heading'),
  para('p2', 'SECRET body <a href="https://secret.example/x">SECRET link</a>'),
  {
    id: 'i1',
    type: 'image',
    data: { file: { url: 'https://secret.example/i.png' }, caption: 'SECRET image' },
  }
);
const noSecret = (text, label) => assert.ok(!/SECRET|secret\.example/.test(text), `${label} leaked`);

test('the break: built-in data only; custom block data named paywall is not a break', () => {
  assert.equal(isPaywallBlock(BREAK), true);
  assert.equal(isPaywallBlock({ type: 'paywall', data: {} }), true);
  assert.equal(
    isPaywallBlock({ type: 'paywall', data: { content: 'x', blockType: 'simple', blockName: 'p' } }),
    false
  );
  assert.equal(isPaywallBlock({ type: 'delimiter', data: {} }), false);
});

test('field options: mode and fallback with bounds and defaults', () => {
  assert.equal(paywallModeOf({}), 'off');
  assert.equal(paywallModeOf({ paywall: 'nonsense' }), 'off');
  assert.equal(paywallFallbackOf({ paywall: 'break' }), null);
  assert.deepEqual(paywallFallbackOf({ paywall: 'blocks' }), { blocks: 3 });
  assert.deepEqual(paywallFallbackOf({ paywall: 'words', paywallPreview: '40' }), { words: 40 });
  assert.deepEqual(paywallFallbackOf({ paywall: 'blocks', paywallPreview: 99999 }), {
    blocks: PAYWALL_LIMITS.blocks,
  });
  assert.deepEqual(paywallFallbackOf({ paywall: 'words', paywallPreview: -1 }), { words: 150 });
});

test('plan: break, block and word fallbacks, short values are not gated', () => {
  assert.deepEqual(planPaywall(GATED.blocks), { cut: 2, reason: 'break', partial: null });
  const plain = [para('a', 'one two'), para('b', 'three four five'), para('c', 'six')];
  assert.equal(planPaywall(plain, null), null);
  assert.equal(planPaywall(plain, { blocks: 3 }), null);
  assert.deepEqual(planPaywall(plain, { blocks: 1 }), { cut: 1, reason: 'blocks', partial: null });
  assert.deepEqual(planPaywall(plain, { words: 3 }), {
    cut: 1,
    reason: 'words',
    partial: { index: 1, words: 1 },
  });
  assert.equal(planPaywall(plain, { words: 6 }), null);
  // The break wins over the fallback.
  assert.equal(planPaywall([para('a', 'x'), BREAK, para('b', 'y')], { blocks: 50 }).cut, 1);
});

test('a cut inside a toggle gates the whole toggle', () => {
  const blocks = [
    para('a', 'Free'),
    { id: 't', type: 'toggle', data: { text: 'Question?', items: 2 } },
    para('b', 'inside one'),
    BREAK,
    para('c', 'SECRET after'),
  ];
  assert.equal(planPaywall(blocks).cut, 1);
  const { value: teaser } = teaserValue(value(...blocks));
  assert.deepEqual(
    teaser.blocks.map((block) => block.id),
    ['a']
  );
});

test('teaser value: preview blocks, word cut, metadata; ungated values unchanged', () => {
  const { value: teaser, info } = teaserValue(GATED, { continueUrl: '/a/x', marker: '...' });
  assert.deepEqual(
    teaser.blocks.map((block) => block.id),
    ['h1', 'p1']
  );
  assert.deepEqual(info, {
    gated: true,
    marker: '...',
    preview: { blocks: 2, words: 5 },
    continueUrl: '/a/x',
  });
  noSecret(JSON.stringify(teaser), 'teaser value');
  const words = teaserValue(value(para('a', 'one <b>two</b> three, four'), para('b', 'SECRET')), {
    fallback: { words: 2 },
  });
  assert.deepEqual(words.value.blocks, [{ id: 'a', type: 'paragraph', data: { text: 'one two' } }]);
  const plain = value(para('a', 'open'));
  assert.equal(teaserValue(plain).value, plain);
  assert.equal(teaserValue(plain).info, null);
  assert.equal(isGatedValue(plain), false);
  assert.equal(isGatedValue(GATED), true);
  // A teaser stays a teaser (no second cut).
  assert.equal(teaserValue(teaser).value, teaser);
  // Inline markup in a word cut is escaped plain text.
  const escaped = teaserValue(value(para('a', '&lt;script&gt; one two three')), { fallback: { words: 2 } });
  assert.equal(escaped.value.blocks[0].data.text, '&lt;script&gt; one');
});

test('renderers: full output wraps the gated part; teaser output ends with the marker', () => {
  const full = renderHtml(GATED);
  assert.match(full, /<div class="mex-paywalled"><h2 class="mex-header">SECRET heading<\/h2>/);
  const teaser = renderHtml(GATED, { teaser: { continueUrl: '/articles/x' } });
  noSecret(teaser, 'html teaser');
  assert.match(
    teaser,
    /<div class="mex-teaser"><p class="mex-teaser-marker">…<\/p><p class="mex-teaser-continue"><a href="\/articles\/x">Continue reading<\/a><\/p><\/div>$/
  );
  const md = renderMarkdown(GATED, { teaser: { continueUrl: '/articles/x', continueLabel: 'Weiterlesen' } });
  assert.equal(md, '## Free heading\n\nFree **intro** text.\n\n…\n\n[Weiterlesen](/articles/x)');
  assert.equal(renderText(GATED, { teaser: true }), 'Free heading\n\nFree intro text.\n\n…');
  // Full Markdown and text keep everything and write nothing for the break.
  assert.match(renderMarkdown(GATED), /SECRET body/);
  assert.doesNotMatch(renderMarkdown(GATED), /…/);
  // A server teaser value renders as a teaser without options.
  const { value: cut } = teaserValue(GATED, { continueUrl: 'https://example.test/a' });
  assert.match(renderHtml(cut), /mex-teaser-continue"><a href="https:\/\/example.test\/a">/);
  noSecret(renderTree(cut).length ? JSON.stringify(renderTree(cut)) : '', 'tree');
  // Unsafe continue links are dropped, the marker stays.
  assert.doesNotMatch(
    renderHtml(GATED, { teaser: { continueUrl: 'javascript:alert(1)' } }),
    /javascript|mex-teaser-continue/
  );
  // Fallback in full output: a break is inserted at the cut.
  const fallback = renderHtml(value(para('a', 'one two'), para('b', 'SECRET')), { paywall: { blocks: 1 } });
  assert.match(fallback, /<div class="mex-paywalled"><p class="mex-paragraph">SECRET<\/p><\/div>/);
});

test('React and Vue render the teaser like renderHtml', async () => {
  const options = { teaser: { continueUrl: '/c' } };
  const html = renderHtml(GATED, options);
  const react = ReactDOMServer.renderToStaticMarkup(
    React.createElement(ReactContent, { value: GATED, options })
  );
  const vue = await renderToString(createSSRApp({ render: () => h(VueContent, { value: GATED, options }) }));
  const strip = (text) => text.replace(/\n/g, '').replace(/<!--.*?-->/g, '');
  assert.equal(strip(react), strip(html));
  assert.equal(strip(vue), strip(html));
  noSecret(react, 'react');
  noSecret(vue, 'vue');
});

test('digest: teaser counts, no gated outline, links or media; structured data per Google', () => {
  const teaser = renderDigest(GATED, { teaser: { continueUrl: '/c' } });
  noSecret(JSON.stringify(teaser), 'digest');
  assert.deepEqual(teaser.paywall, { gated: true, preview: { blocks: 2, words: 5 }, continueUrl: '/c' });
  assert.equal(teaser.stats.words, 5);
  assert.equal(teaser.stats.blocks, 2);
  assert.deepEqual(teaser.links, []);
  assert.deepEqual(teaser.media, []);
  assert.deepEqual(teaser.structuredData.article, {
    wordCount: 5,
    timeRequired: 'PT1M',
    isAccessibleForFree: false,
  });
  const full = renderDigest(GATED);
  assert.deepEqual(full.paywall, { gated: false });
  assert.deepEqual(full.structuredData.article.hasPart, [
    { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.mex-paywalled' },
  ]);
  assert.equal(full.stats.blocks, 5);
  assert.equal(renderDigest(value(para('a', 'open'))).paywall, null);
  assert.equal(renderDigest(value(para('a', 'open'))).structuredData.article.isAccessibleForFree, undefined);
});

test('Strapi Blocks: the break is left out; a teaser ends with the marker and the link', () => {
  const full = renderStrapiBlocks(GATED);
  assert.ok(JSON.stringify(full).includes('SECRET'));
  const { value: cut } = teaserValue(GATED, { continueUrl: '/c' });
  const blocks = renderStrapiBlocks(cut);
  noSecret(JSON.stringify(blocks), 'blocks');
  assert.deepEqual(blocks.slice(-2), [
    { type: 'paragraph', children: [{ type: 'text', text: '…' }] },
    {
      type: 'paragraph',
      children: [{ type: 'link', url: '/c', children: [{ type: 'text', text: 'Continue reading' }] }],
    },
  ]);
});

test('presets: the break belongs to fields with the paywall option', () => {
  const off = resolveFieldPreset({ preset: 'full' });
  const on = resolveFieldPreset({ preset: 'simple', paywall: 'break' });
  assert.equal(isBlockAllowed(off, 'paywall'), false);
  assert.equal(isBlockOffered(off, 'paywall'), false);
  assert.equal(isBlockAllowed(on, 'paywall'), true);
  assert.equal(isBlockOffered(on, 'paywall'), true);
  assert.equal(on.restricted, resolveFieldPreset({ preset: 'simple' }).restricted);
  assert.equal(checkPreset(value(para('a', 'x'), BREAK), off)[0].code, 'BLOCK_NOT_ALLOWED');
  assert.deepEqual(checkPreset(value(para('a', 'x'), BREAK), on), []);
});

test('configuration: paywall keys are validated', () => {
  const merged = (paywall) => ({ ...config.default, paywall: { ...config.default.paywall, ...paywall } });
  assert.doesNotThrow(() => config.validator(merged({ roles: ['premium'], apiTokens: ['full-access'] })));
  assert.doesNotThrow(() => config.validator(merged({ isEntitled: () => true, continueUrl: '/a/{slug}' })));
  assert.throws(() => config.validator(merged({ apiTokens: ['admin'] })), /paywall\.apiTokens/);
  assert.throws(() => config.validator(merged({ isEntitled: 'yes' })), /paywall\.isEntitled/);
  assert.throws(
    () => config.validator(merged({ continueUrl: 'javascript:alert(1)' })),
    /paywall\.continueUrl/
  );
  assert.deepEqual(config.default.paywall.roles, []);
  assert.deepEqual(config.default.paywall.apiTokens, []);
});

/**
 * Fake Strapi for the paywall service.
 * @param {object} paywall - Plugin config `paywall`.
 * @returns {object} Strapi.
 */
const fakeStrapi = (paywall = {}) => ({
  config: {
    get: (key) =>
      key === 'plugin::magic-editor-x.paywall'
        ? paywall
        : key === 'plugin::magic-editor-x.links.urlPattern'
          ? ''
          : undefined,
  },
  getModel: () => ({
    info: { pluralName: 'articles', singularName: 'article' },
    attributes: { slug: { type: 'uid' } },
  }),
  log: { warn() {}, error() {}, debug() {}, info() {} },
});
const ENTRY = {
  uid: 'api::article.article',
  documentId: 'doc1',
  locale: 'en',
  attributes: { slug: 'my-post' },
};
const up = (type) => ({
  strategy: { name: 'users-permissions' },
  credentials: type ? { role: { type } } : null,
});
const token = (type) => ({ strategy: { name: 'content-api-token' }, credentials: { type } });

test('entitlement: nobody by default; roles, token types and the hook; errors fail closed', async () => {
  const check = async (paywall, auth) =>
    paywallService({ strapi: fakeStrapi(paywall) })
      .createGate({ auth })
      .teaserFor({ value: GATED, options: { paywall: 'break' }, entry: ENTRY, field: 'body' });
  for (const auth of [undefined, up(null), up('authenticated'), token('full-access'), token('read-only')])
    assert.ok(await check({}, auth), 'default: not entitled');
  assert.equal(await check({ roles: ['premium'] }, up('premium')), null);
  assert.ok(await check({ roles: ['premium'] }, up('authenticated')));
  assert.equal(await check({ apiTokens: ['read-only'] }, token('read-only')), null);
  assert.ok(await check({ apiTokens: ['read-only'] }, token('full-access')));
  assert.ok(
    await check(
      { apiTokens: ['read-only'] },
      { strategy: { name: 'admin' }, credentials: { type: 'read-only' } }
    )
  );
  assert.equal(
    await check({ isEntitled: ({ entry }) => entry.attributes.slug === 'my-post' }, undefined),
    null
  );
  assert.ok(
    await check(
      {
        roles: ['premium'],
        isEntitled: () => {
          throw new Error('x');
        },
      },
      up('premium')
    )
  );
  assert.equal(await check({ roles: ['premium'], isEntitled: () => 'maybe' }, up('premium')), null);
  // Ungated values never call the hook.
  let calls = 0;
  const gate = paywallService({ strapi: fakeStrapi({ isEntitled: () => (calls += 1) && false }) }).createGate(
    {}
  );
  assert.equal(
    await gate.teaserFor({ value: value(para('a', 'x')), options: {}, entry: ENTRY, field: 'body' }),
    null
  );
  assert.equal(calls, 0);
  assert.equal(gate.touched(), false);
  // The teaser settings carry the continue link of the entry.
  const teaser = await paywallService({
    strapi: fakeStrapi({ continueUrl: 'https://site.test/{collection}/{slug}' }),
  })
    .createGate({})
    .teaserFor({ value: GATED, options: {}, entry: ENTRY, field: 'body' });
  assert.equal(teaser.continueUrl, 'https://site.test/articles/my-post');
  assert.equal(teaser.marker, '…');
});

test('filter guard: names of paywalled fields in filters, sorts and populate', async () => {
  const editor = (options) => ({ type: 'json', customField: 'plugin::magic-editor-x.richtext', options });
  const article = {
    uid: 'api::article.article',
    attributes: {
      body: editor({ paywall: 'break' }),
      notes: editor({}),
      sections: { type: 'component', component: 'blocks.section' },
    },
  };
  const shelf = {
    uid: 'api::shelf.shelf',
    attributes: { articles: { type: 'relation', target: 'api::article.article' } },
  };
  const strapi = {
    components: { 'blocks.section': { attributes: { text: editor({ paywall: 'words' }) } } },
    getModel: (uid) => ({ 'api::article.article': article, 'api::shelf.shelf': shelf })[uid],
  };
  assert.equal(gatedFilterField(strapi, article, { body: { $containsi: 'x' } }), 'body');
  assert.equal(
    gatedFilterField(strapi, article, { $or: [{ notes: { $null: true } }, { body: { $eq: 'x' } }] }),
    'body'
  );
  assert.equal(
    gatedFilterField(strapi, article, { sections: { text: { $containsi: 'x' } } }),
    'sections.text'
  );
  assert.equal(gatedFilterField(strapi, article, { notes: { $containsi: 'x' } }), null);
  assert.equal(gatedFilterField(strapi, shelf, { articles: { body: { $containsi: 'x' } } }), 'articles.body');
  assert.equal(gatedSortField(article, 'title:asc,body:desc'), 'body');
  assert.equal(gatedSortField(article, [{ notes: 'asc' }]), null);
  assert.equal(
    gatedPopulateField(strapi, shelf, { articles: { filters: { body: { $eq: 'x' } } } }),
    'articles.body'
  );

  let entitled = false;
  const context = {
    action: 'findMany',
    uid: 'api::article.article',
    contentType: article,
    params: { filters: { body: { $containsi: 'x' } } },
  };
  const guardStrapi = (auth) => ({
    ...strapi,
    requestContext: { get: () => ({ state: { auth } }) },
    plugin: () => ({ service: () => ({ filterAllowed: async () => entitled }) }),
  });
  const guard = createPaywallFilterGuard(guardStrapi(up(null)));
  await assert.rejects(
    guard(context, async () => 'rows'),
    { name: 'ValidationError', message: 'Invalid key body' }
  );
  entitled = true;
  assert.equal(await guard(context, async () => 'rows'), 'rows');
  entitled = false;
  // Admin requests and writes are not checked.
  assert.equal(
    await createPaywallFilterGuard(guardStrapi({ strategy: { name: 'admin' } }))(context, async () => 'rows'),
    'rows'
  );
  assert.equal(await guard({ ...context, action: 'update' }, async () => 'rows'), 'rows');
  // No request (cron, scripts): not checked.
  assert.equal(
    await createPaywallFilterGuard({ ...strapi, requestContext: { get: () => undefined } })(
      context,
      async () => 'rows'
    ),
    'rows'
  );
});

test('teaser metadata is read only from a gated paywall key', () => {
  assert.equal(teaserMetaOf({ blocks: [], paywall: { gated: false } }), null);
  assert.deepEqual(teaserMetaOf(JSON.stringify({ blocks: [], paywall: { gated: true, marker: '\u0000' } })), {
    gated: true,
    marker: '…',
  });
  assert.equal(blockWords(BREAK), 0);
});
