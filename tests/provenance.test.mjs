/**
 * 2.30 AI provenance: the record (shared/provenance.mjs), its place in stored values, the save
 * guard, the config, every output (HTML, Markdown, text, digest, MAW, JSON-LD, WebMCP) and the
 * rule that nothing changes while the feature is off or a value has no record. Synthetic data only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  cleanProvenance,
  provenanceOfValue,
  markAiChange,
  editorChoice,
  resolveProvenance,
  provenanceLabel,
  describeProvenance,
  compareOrigins,
  isValidLabelText,
  DEFAULT_PROVENANCE_LABELS,
  DIGITAL_SOURCE_TYPES,
} from '../shared/provenance.mjs';
import { normalizeEditorData } from '../shared/editor-data.mjs';
import { renderHtml, renderMarkdown, renderText, renderTree, renderDigest } from '../shared/render/index.mjs';
import { renderResolved } from '../shared/resolve-references.mjs';
import { renderAgentic } from '../shared/agentic/document.mjs';
import { buildAgenticSchema } from '../shared/agentic/schema.mjs';
import { buildEditorSchema } from '../shared/schema.mjs';
import { validate } from './helpers/json-schema.mjs';
import { webMcpArticleTools } from '../shared/webmcp/index.mjs';
import { teaserValue } from '../shared/paywall.mjs';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const {
  provenanceSettings,
  outputProvenance,
  guardProvenance,
} = require('../server/src/utils/provenance.js');

const VALUE = {
  time: 1765270800000,
  version: '2.31.7',
  blocks: [
    { id: 'h1', type: 'header', data: { text: 'Harbour opens', level: 2 } },
    { id: 'p1', type: 'paragraph', data: { text: 'The harbour of Example Town opens on Monday.' } },
  ],
};
const ASSISTED = {
  origin: 'ai-assisted',
  editoriallyReviewed: true,
  reviewedAt: '2026-12-09',
  updatedAt: '2026-12-09T10:00:00.000Z',
  updatedBy: 'editor',
};
const NOW = new Date('2026-12-09T12:00:00.000Z');

test('cleanProvenance keeps known keys only, valid dates and no personal data', () => {
  assert.deepEqual(cleanProvenance(ASSISTED), ASSISTED);
  assert.deepEqual(
    cleanProvenance({
      origin: 'ai-generated',
      editoriallyReviewed: true,
      reviewedAt: '2026-02-30',
      updatedAt: '2026-12-09 10:00',
      updatedBy: 'Jane Doe',
      reviewer: 'Jane Doe',
      email: 'editor@example.test',
    }),
    { origin: 'ai-generated', editoriallyReviewed: true }
  );
  // A review date without a review is dropped; anything but `true` is not reviewed.
  assert.deepEqual(
    cleanProvenance({ origin: 'human', editoriallyReviewed: 'yes', reviewedAt: '2026-12-09' }),
    {
      origin: 'human',
      editoriallyReviewed: false,
    }
  );
  for (const bad of [null, 'ai-assisted', [], { origin: 'robot' }, { origin: 'AI-ASSISTED' }])
    assert.equal(cleanProvenance(bad), null);
  assert.deepEqual(provenanceOfValue(JSON.stringify({ ...VALUE, provenance: ASSISTED })), ASSISTED);
  assert.deepEqual(
    provenanceOfValue(JSON.stringify(JSON.stringify({ ...VALUE, provenance: ASSISTED }))),
    ASSISTED
  );
  assert.equal(provenanceOfValue('{"blocks":[]}'), null);
  assert.equal(provenanceOfValue('{broken "provenance"'), null);
});

test('normalizeEditorData keeps a clean record and leaves values without one unchanged', () => {
  const plain = normalizeEditorData(VALUE);
  assert.equal(Object.prototype.hasOwnProperty.call(plain, 'provenance'), false);
  assert.equal(JSON.stringify(plain), JSON.stringify(normalizeEditorData(JSON.stringify(VALUE))));
  const marked = normalizeEditorData({
    ...VALUE,
    provenance: { ...ASSISTED, extra: 'x', __proto__: { a: 1 } },
  });
  assert.deepEqual(marked.provenance, ASSISTED);
  assert.equal(normalizeEditorData({ ...VALUE, provenance: { origin: 'unknown' } }).provenance, undefined);
  // The value schema describes the record and refuses unknown keys in it.
  const schema = buildEditorSchema();
  assert.deepEqual(validate(schema, schema, marked), []);
  assert.notDeepEqual(
    validate(schema, schema, { ...marked, provenance: { ...ASSISTED, reviewer: 'x' } }),
    []
  );
});

test('an accepted AI or agent change raises the origin, resets a review and never lowers it', () => {
  const first = markAiChange(null, { now: NOW });
  assert.deepEqual(first, {
    record: {
      origin: 'ai-assisted',
      editoriallyReviewed: false,
      updatedAt: '2026-12-09T12:00:00.000Z',
      updatedBy: 'ai',
    },
    raised: true,
    reviewReset: false,
  });
  const fromHuman = markAiChange({ origin: 'human', editoriallyReviewed: false }, { by: 'agent', now: NOW });
  assert.equal(fromHuman.record.origin, 'ai-assisted');
  assert.equal(fromHuman.record.updatedBy, 'agent');
  assert.equal(fromHuman.raised, true);
  const afterReview = markAiChange(ASSISTED, { now: NOW });
  assert.equal(afterReview.record.origin, 'ai-assisted');
  assert.equal(afterReview.record.editoriallyReviewed, false);
  assert.equal(afterReview.record.reviewedAt, undefined);
  assert.equal(afterReview.raised, false);
  assert.equal(afterReview.reviewReset, true);
  const generated = markAiChange({ origin: 'ai-generated', editoriallyReviewed: false }, { now: NOW });
  assert.equal(generated.record.origin, 'ai-generated');
  assert.equal(generated.raised, false);
  assert.ok(compareOrigins('ai-generated', 'ai-assisted') > 0);
  assert.ok(compareOrigins(undefined, 'ai-assisted') < 0);
});

test("the editor's choice: today's date for a new review, the date kept while it stays reviewed", () => {
  const reviewed = editorChoice(null, { origin: 'ai-generated', editoriallyReviewed: true, now: NOW });
  assert.equal(reviewed.origin, 'ai-generated');
  assert.equal(reviewed.editoriallyReviewed, true);
  assert.match(reviewed.reviewedAt, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(reviewed.updatedBy, 'editor');
  const kept = editorChoice(ASSISTED, { origin: 'ai-generated', editoriallyReviewed: true, now: NOW });
  assert.equal(kept.reviewedAt, '2026-12-09');
  // Written by people has no review; an unknown origin is no choice.
  assert.deepEqual(editorChoice(ASSISTED, { origin: 'human', editoriallyReviewed: true, now: NOW }), {
    origin: 'human',
    editoriallyReviewed: false,
    updatedAt: '2026-12-09T12:00:00.000Z',
    updatedBy: 'editor',
  });
  assert.equal(editorChoice(ASSISTED, { origin: 'robot' }), null);
});

test('the save guard keeps the stored record unless the write carries a newer decision', () => {
  const stored = { ...ASSISTED };
  assert.deepEqual(resolveProvenance(undefined, stored), { record: stored, kept: true });
  const older = { origin: 'human', editoriallyReviewed: false, updatedAt: '2026-12-08T10:00:00.000Z' };
  assert.deepEqual(resolveProvenance(older, stored), { record: stored, kept: true });
  assert.deepEqual(resolveProvenance({ origin: 'human', editoriallyReviewed: false }, stored).kept, true);
  const newer = { origin: 'human', editoriallyReviewed: false, updatedAt: '2026-12-09T11:00:00.000Z' };
  assert.deepEqual(resolveProvenance(newer, stored), { record: newer, kept: false });
  // The same statement round-tripped (another time stamp) is kept as written; no stored record: as written.
  const same = { ...ASSISTED, updatedAt: '2026-12-01T00:00:00.000Z' };
  assert.deepEqual(resolveProvenance(same, stored), { record: same, kept: false });
  assert.deepEqual(resolveProvenance(older, null), { record: older, kept: false });
});

test('a decision made from a record is always newer than it, even when its time is ahead of this clock', () => {
  // A stored time in the future (another device's clock, an API client) must not lock the record.
  const ahead = { origin: 'ai-generated', editoriallyReviewed: false, updatedAt: '2027-03-01T00:00:00.000Z' };
  const choice = editorChoice(ahead, { origin: 'ai-assisted', editoriallyReviewed: true, now: NOW });
  assert.equal(choice.updatedAt, '2027-03-01T00:00:00.001Z');
  assert.deepEqual(resolveProvenance(choice, ahead), { record: choice, kept: false });
  const mark = markAiChange(choice, { by: 'agent', now: NOW });
  assert.equal(mark.record.updatedAt, '2027-03-01T00:00:00.002Z');
  assert.deepEqual(resolveProvenance(mark.record, choice), { record: mark.record, kept: false });
  // A copy of the record from before the decision (a stale tab) still loses.
  assert.deepEqual(resolveProvenance(ahead, mark.record).kept, true);
  // Normal clocks: the current time.
  assert.equal(editorChoice(ASSISTED, { origin: 'human', now: NOW }).updatedAt, new Date(NOW).toISOString());
});

test('labels: defaults, per-locale texts with language and English fallback, none for people', () => {
  assert.equal(
    provenanceLabel({ origin: 'ai-assisted', editoriallyReviewed: false }),
    DEFAULT_PROVENANCE_LABELS.aiAssisted
  );
  assert.equal(
    provenanceLabel({ origin: 'ai-generated', editoriallyReviewed: true }),
    DEFAULT_PROVENANCE_LABELS.aiGeneratedReviewed
  );
  const text = {
    aiAssistedReviewed: { de: 'Mit KI erstellt, redaktionell geprüft', en: 'Created with AI, reviewed' },
    aiAssisted: 'Created with AI.',
  };
  const reviewed = { origin: 'ai-assisted', editoriallyReviewed: true };
  assert.equal(provenanceLabel(reviewed, { text, locale: 'de-AT' }), 'Mit KI erstellt, redaktionell geprüft');
  assert.equal(provenanceLabel(reviewed, { text, locale: 'fr' }), 'Created with AI, reviewed');
  assert.equal(
    provenanceLabel({ origin: 'ai-assisted', editoriallyReviewed: false }, { text, locale: 'de' }),
    'Created with AI.'
  );
  assert.equal(provenanceLabel({ origin: 'human', editoriallyReviewed: false }, { text }), '');
  assert.equal(provenanceLabel(null), '');
  assert.equal(isValidLabelText('x'.repeat(200)), true);
  assert.equal(isValidLabelText('x'.repeat(201)), false);
  assert.equal(isValidLabelText({ 'not a locale': 'x' }), false);
  assert.equal(isValidLabelText({}), false);
});

test('describeProvenance: IPTC term per origin, the label only when shown', () => {
  assert.deepEqual(describeProvenance({ origin: 'human', editoriallyReviewed: false }), {
    origin: 'human',
    editoriallyReviewed: false,
  });
  assert.deepEqual(describeProvenance(ASSISTED), {
    origin: 'ai-assisted',
    editoriallyReviewed: true,
    reviewedAt: '2026-12-09',
    digitalSourceType: DIGITAL_SOURCE_TYPES['ai-assisted'].iptc,
  });
  const shown = describeProvenance(
    { origin: 'ai-generated', editoriallyReviewed: false },
    { label: true, position: 'end' }
  );
  assert.equal(shown.label, 'Generated with AI.');
  assert.equal(shown.position, 'end');
  assert.equal(
    shown.digitalSourceType,
    'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia'
  );
  assert.equal(describeProvenance(null, { label: true }), null);
});

const LABEL = { label: 'Mit KI erstellt, redaktionell geprüft', origin: 'ai-assisted' };

test('renderers: the label above or below the text, escaped, nothing without the option or content', () => {
  const html = renderHtml(VALUE);
  assert.equal(renderHtml(VALUE, { provenance: undefined }), html);
  assert.equal(
    renderHtml(VALUE, { provenance: LABEL }),
    `<p class="mex-provenance" data-mex-provenance="ai-assisted">Mit KI erstellt, redaktionell geprüft</p>\n${html}`
  );
  assert.equal(
    renderHtml(VALUE, { provenance: { ...LABEL, position: 'end' } }),
    `${html}\n<p class="mex-provenance" data-mex-provenance="ai-assisted">Mit KI erstellt, redaktionell geprüft</p>`
  );
  assert.match(
    renderHtml(VALUE, {
      provenance: { label: '<img src=x onerror=alert(1)> & *AI*', origin: 'ai-generated' },
    }),
    /^<p class="mex-provenance" data-mex-provenance="ai-generated">&lt;img src=x onerror=alert\(1\)&gt; &amp; \*AI\*<\/p>/
  );
  assert.equal(renderTree(VALUE, { provenance: LABEL })[0].attrs.class, 'mex-provenance');
  const markdown = renderMarkdown(VALUE);
  assert.equal(
    renderMarkdown(VALUE, { provenance: LABEL }),
    `*Mit KI erstellt, redaktionell geprüft*\n\n${markdown}`
  );
  assert.equal(
    renderMarkdown(VALUE, { provenance: { label: 'AI *wrote* [this](x)', position: 'end' } }),
    `${markdown}\n\n*AI \\*wrote\\* \\[this\\](x)*`
  );
  assert.equal(
    renderText(VALUE, { provenance: { ...LABEL, position: 'end' } }),
    `${renderText(VALUE)}\n\nMit KI erstellt, redaktionell geprüft`
  );
  // No content, no label; an empty or oversized label is ignored.
  assert.equal(renderHtml({ blocks: [] }, { provenance: LABEL }), '');
  assert.equal(renderMarkdown(null, { provenance: LABEL }), '');
  assert.equal(renderHtml(VALUE, { provenance: { label: '   ' } }), html);
  assert.equal(renderHtml(VALUE, { provenance: { label: 'x'.repeat(201) } }), html);
});

test('digest and MAW: provenance key, schema.org digitalSourceType, counts and block texts without the label', () => {
  const description = describeProvenance(ASSISTED, {
    label: true,
    locale: 'de',
    text: { aiAssistedReviewed: { de: LABEL.label } },
  });
  const plain = renderDigest(VALUE);
  const digest = renderDigest(VALUE, { provenance: description });
  assert.equal(Object.prototype.hasOwnProperty.call(plain, 'provenance'), false);
  assert.equal(plain.structuredData.article.digitalSourceType, undefined);
  assert.deepEqual(digest.provenance, {
    origin: 'ai-assisted',
    editoriallyReviewed: true,
    reviewedAt: '2026-12-09',
    digitalSourceType: DIGITAL_SOURCE_TYPES['ai-assisted'].iptc,
    label: LABEL.label,
  });
  assert.equal(
    digest.structuredData.article.digitalSourceType,
    'https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource'
  );
  // Counts leave the label out; the token estimate follows the Markdown that is delivered.
  assert.deepEqual({ ...digest.stats, approxTokens: 0 }, { ...plain.stats, approxTokens: 0 });
  assert.equal(digest.stats.approxTokens, Math.ceil(digest.markdown.length / 4));
  assert.deepEqual(digest.outline, plain.outline);
  assert.ok(digest.markdown.startsWith(`*${LABEL.label}*\n\n`));
  // Data without a visible label: the label key is absent, the outputs unchanged.
  const quiet = renderDigest(VALUE, { provenance: describeProvenance(ASSISTED) });
  assert.equal(quiet.markdown, plain.markdown);
  assert.equal(quiet.provenance.label, undefined);

  const identity = {
    document: { title: 'Harbour opens', canonicalUrl: 'https://news.example.test/harbour' },
  };
  const maw = renderAgentic(VALUE, { ...identity, provenance: description });
  const plainMaw = renderAgentic(VALUE, identity);
  assert.equal(Object.prototype.hasOwnProperty.call(plainMaw, 'provenance'), false);
  assert.deepEqual(maw.provenance, digest.provenance);
  assert.equal(maw.structuredData[0].digitalSourceType, digest.structuredData.article.digitalSourceType);
  assert.deepEqual(
    maw.blocks.map((block) => block.text),
    plainMaw.blocks.map((block) => block.text)
  );
  assert.ok(maw.fallback.text.startsWith(`${LABEL.label}\n\n`));
  const schema = buildAgenticSchema();
  assert.deepEqual(validate(schema, schema, maw), []);
  assert.deepEqual(validate(schema, schema, plainMaw), []);
  assert.notDeepEqual(
    validate(schema, schema, { ...maw, provenance: { origin: 'robot', editoriallyReviewed: false } }),
    []
  );
});

test('a paywall teaser keeps the record, and its outputs carry the label', () => {
  const gated = {
    ...VALUE,
    provenance: ASSISTED,
    blocks: [
      ...VALUE.blocks,
      { id: 'pw', type: 'paywall', data: { _mex: 1 } },
      { id: 'p2', type: 'paragraph', data: { text: 'Paid part.' } },
    ],
  };
  const cut = teaserValue(gated, { marker: '…' });
  assert.deepEqual(cut.value.provenance, ASSISTED);
  const html = renderResolved(cut.value, 'html', {
    provenance: { label: 'Created with AI.', origin: 'ai-assisted' },
  });
  assert.match(html, /^<p class="mex-provenance"/);
  assert.doesNotMatch(html, /Paid part/);
});

test('config: off by default, label texts validated, settings read safely', () => {
  assert.deepEqual(config.default.provenance, {
    enabled: false,
    label: { enabled: false, position: 'start', text: {} },
  });
  config.validator(config.default);
  config.validator({
    ...config.default,
    provenance: {
      enabled: true,
      label: {
        enabled: true,
        position: 'end',
        text: { aiAssistedReviewed: { de: LABEL.label, 'pt-BR': 'Criado com IA' } },
      },
    },
  });
  for (const provenance of [
    { enabled: 'yes' },
    { label: { position: 'middle' } },
    { label: { text: { aiAssisted: '' } } },
    { label: { text: { unknownKey: 'x' } } },
  ])
    assert.throws(() => config.validator({ ...config.default, provenance }), /provenance/);
  const strapiWith = (value) => ({
    config: { get: (key) => (key === 'plugin::magic-editor-x.provenance' ? value : undefined) },
  });
  assert.deepEqual(provenanceSettings(strapiWith(undefined)), {
    enabled: false,
    label: false,
    position: 'start',
    text: {},
  });
  // The label needs the feature itself.
  assert.equal(provenanceSettings(strapiWith({ enabled: false, label: { enabled: true } })).label, false);
  const settings = provenanceSettings(
    strapiWith({ enabled: true, label: { enabled: true, text: { aiAssisted: 'KI' } } })
  );
  assert.deepEqual(
    outputProvenance(
      settings,
      { ...VALUE, provenance: { origin: 'ai-assisted', editoriallyReviewed: false } },
      'de'
    ),
    {
      origin: 'ai-assisted',
      editoriallyReviewed: false,
      digitalSourceType: DIGITAL_SOURCE_TYPES['ai-assisted'].iptc,
      label: 'KI',
      position: 'start',
    }
  );
  assert.equal(outputProvenance(settings, VALUE, 'de'), undefined);
  assert.equal(
    outputProvenance(provenanceSettings(strapiWith(undefined)), { ...VALUE, provenance: ASSISTED }, 'de'),
    undefined
  );
});

/**
 * A Strapi double with one top-level field and one inside a repeatable component.
 * @param {object} stored - Stored draft document.
 * @param {object|undefined} provenance - `provenance` config.
 * @returns {{ strapi: object, reads: Array<object> }} Double and the draft reads it served.
 */
const strapiDouble = (stored, provenance = { enabled: true }) => {
  const reads = [];
  const editor = { type: 'json', customField: 'plugin::magic-editor-x.richtext' };
  return {
    reads,
    strapi: {
      config: { get: (key) => (key === 'plugin::magic-editor-x.provenance' ? provenance : undefined) },
      contentType: () => ({
        attributes: {
          body: editor,
          sections: { type: 'component', repeatable: true, component: 'news.section' },
        },
      }),
      components: { 'news.section': { attributes: { body: editor } } },
      documents: () => ({
        findOne: async (params) => {
          reads.push(params);
          return stored;
        },
      }),
    },
  };
};
const logger = { warn: () => {} };
const ctxOf = (action = 'update') => ({
  action,
  uid: 'api::article.article',
  params: { documentId: 'doc1', locale: 'en' },
});

test('save guard: a write without the record or with an older one keeps the stored record', async () => {
  const stored = {
    documentId: 'doc1',
    body: { ...VALUE, provenance: ASSISTED },
    sections: [
      {
        id: 7,
        body: {
          ...VALUE,
          fieldKey: 'key-section-0001',
          provenance: {
            origin: 'ai-generated',
            editoriallyReviewed: false,
            updatedAt: '2026-12-09T09:00:00.000Z',
          },
        },
      },
    ],
  };
  const { strapi, reads } = strapiDouble(stored);
  const items = [
    { path: 'body', value: { ...VALUE } },
    {
      path: 'sections.0.body',
      value: {
        ...VALUE,
        fieldKey: 'key-section-0001',
        provenance: { origin: 'human', editoriallyReviewed: false, updatedAt: '2026-12-01T00:00:00.000Z' },
      },
    },
  ];
  assert.equal(await guardProvenance(strapi, ctxOf(), items, logger), 2);
  assert.deepEqual(items[0].value.provenance, ASSISTED);
  assert.equal(items[1].value.provenance.origin, 'ai-generated');
  assert.deepEqual(
    reads.map((read) => read.status),
    ['draft', 'draft']
  );
  // An explicit, newer decision is stored as written.
  const newer = {
    origin: 'human',
    editoriallyReviewed: false,
    updatedAt: '2026-12-09T11:00:00.000Z',
    updatedBy: 'editor',
  };
  const explicit = [{ path: 'body', value: { ...VALUE, provenance: newer } }];
  assert.equal(await guardProvenance(strapi, ctxOf(), explicit, logger), 0);
  assert.deepEqual(explicit[0].value.provenance, newer);
});

test('save guard: nothing is read while the feature is off, on create, or without values', async () => {
  const { strapi, reads } = strapiDouble({ body: { ...VALUE, provenance: ASSISTED } }, { enabled: false });
  const items = [{ path: 'body', value: { ...VALUE } }];
  assert.equal(await guardProvenance(strapi, ctxOf(), items, logger), 0);
  const on = strapiDouble({ body: { ...VALUE, provenance: ASSISTED } });
  assert.equal(await guardProvenance(on.strapi, ctxOf('create'), items, logger), 0);
  assert.equal(await guardProvenance(on.strapi, ctxOf(), [{ path: 'body', value: null }], logger), 0);
  assert.equal(reads.length + on.reads.length, 0);
  assert.equal(items[0].value.provenance, undefined);
  // A failed read never blocks the save.
  const failing = strapiDouble(null);
  failing.strapi.documents = () => ({
    findOne: async () => {
      throw Object.assign(new Error('db down'), { code: 'E_DB' });
    },
  });
  assert.equal(
    await guardProvenance(failing.strapi, ctxOf(), [{ path: 'body', value: { ...VALUE } }], logger),
    0
  );
});

test('WebMCP: every answer of an article with recorded provenance carries it, others are unchanged', async () => {
  const description = describeProvenance(ASSISTED, { label: true });
  const identity = {
    document: { title: 'Harbour opens', canonicalUrl: 'https://news.example.test/harbour' },
  };
  const read = async (doc) => {
    const tool = webMcpArticleTools(doc).find((item) => item.name === 'read-article');
    return tool.execute({});
  };
  const plain = await read(renderAgentic(VALUE, identity));
  assert.equal(Object.prototype.hasOwnProperty.call(plain, 'provenance'), false);
  const marked = await read(renderAgentic(VALUE, { ...identity, provenance: description }));
  assert.deepEqual(marked.provenance, {
    origin: 'ai-assisted',
    editoriallyReviewed: true,
    reviewedAt: '2026-12-09',
    label: DEFAULT_PROVENANCE_LABELS.aiAssistedReviewed,
  });
  assert.ok(marked.content.startsWith(`*${DEFAULT_PROVENANCE_LABELS.aiAssistedReviewed}*`));
  // A broken record from a page is dropped, not passed on.
  const broken = await read({ ...renderAgentic(VALUE, identity), provenance: { origin: 'robot' } });
  assert.equal(broken.provenance, undefined);
});

test('Content API transform: label and data from the stored record while on, unchanged while off', async () => {
  const createReferences = require('../server/src/services/references.js');
  const serviceWith = (provenance) =>
    createReferences({
      strapi: {
        config: {
          get: (key, fallback) => (key === 'plugin::magic-editor-x.provenance' ? provenance : fallback),
        },
        log: { debug() {}, warn() {}, error() {}, info() {} },
        contentType: () => undefined,
        getModel: () => undefined,
      },
    });
  const stored = { ...VALUE, provenance: ASSISTED };
  const formats = ['html', 'markdown', 'text', 'digest', 'json', 'blocks'];
  const run = (service, value) =>
    Promise.all(
      formats.map(
        async (format) => (await service.transform([{ value, locale: 'de' }], { format, auth: null }))[0]
      )
    );
  const off = await run(serviceWith(undefined), stored);
  const plain = await run(serviceWith(undefined), VALUE);
  formats.forEach((format, index) => {
    if (format === 'json') assert.deepEqual(off[index].provenance, ASSISTED);
    else assert.deepEqual(off[index], plain[index], `${format} unchanged while off`);
  });
  const on = await run(
    serviceWith({
      enabled: true,
      label: { enabled: true, text: { aiAssistedReviewed: { de: LABEL.label } } },
    }),
    stored
  );
  const [html, markdown, text, digest, json, blocks] = on;
  assert.ok(
    html.startsWith(`<p class="mex-provenance" data-mex-provenance="ai-assisted">${LABEL.label}</p>`)
  );
  assert.ok(markdown.startsWith(`*${LABEL.label}*`));
  assert.ok(text.startsWith(LABEL.label));
  assert.equal(digest.provenance.label, LABEL.label);
  assert.deepEqual(json, off[4], 'json keeps the stored form');
  assert.deepEqual(blocks, plain[5], 'Strapi Blocks keep the stored form');
  // Data only (no visible label): outputs as before, the digest carries the record.
  const data = await run(serviceWith({ enabled: true }), stored);
  assert.equal(data[0], plain[0]);
  assert.equal(data[3].provenance.origin, 'ai-assisted');
  assert.equal(data[3].provenance.label, undefined);
});
