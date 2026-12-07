import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  renderDigest,
  renderMarkdown,
  renderText,
  renderHtml,
  DIGEST_VERSION,
} from '../shared/render/index.mjs';
import { renderResolved } from '../shared/resolve-references.mjs';
import { STRICT_TIMING } from './helpers/perf-strict.mjs';

/**
 * 2.16: agent-ready digest (`renderDigest`, `?mex=digest`, GraphQL `<field>Digest`).
 */

const require = createRequire(import.meta.url);
const { plannedFields } = require('../server/src/graphql.js');
const ALL = JSON.parse(
  readFileSync(new URL('./fixtures/editor-2x-all-blocks.json', import.meta.url), 'utf8')
);

const doc = (blocks) => ({ time: 1, version: '2.31.7', blocks });

test('the digest reuses the Markdown and text renderers and is deterministic', () => {
  const digest = renderDigest(ALL);
  assert.equal(digest.version, DIGEST_VERSION);
  assert.equal(digest.markdown, renderMarkdown(ALL));
  assert.equal(digest.text, renderText(ALL));
  assert.deepEqual(renderDigest(ALL), digest);
  assert.equal(digest.stats.blocks > 0, true);
  assert.equal(digest.stats.approxTokens, Math.ceil(digest.markdown.length / 4));
});

test('the outline anchors match the ids renderHtml writes with headingIds', () => {
  const value = doc([
    { id: 'intro', type: 'header', data: { text: 'Intro <b>part</b>', level: 2 } },
    { id: 'p', type: 'paragraph', data: { text: 'Text' } },
    { id: 'dup', type: 'header', data: { text: 'Intro part', level: 3 } },
  ]);
  const digest = renderDigest(value);
  assert.deepEqual(digest.outline, [
    { level: 2, text: 'Intro part', blockId: 'intro', anchor: 'mex-h-intro', slug: 'intro-part' },
    { level: 3, text: 'Intro part', blockId: 'dup', anchor: 'mex-h-dup', slug: 'intro-part-1' },
  ]);
  const html = renderHtml(value, { headingIds: true });
  for (const heading of digest.outline) assert.ok(html.includes(`id="${heading.anchor}"`));
});

test('links and media come from the validated render output, de-duplicated, unsafe URLs dropped', () => {
  const value = doc([
    {
      id: 'p1',
      type: 'paragraph',
      data: {
        text: '<a href="javascript:alert(1)">bad</a> <a href="https://example.test/a">A</a> <a href="https://example.test/a">again</a> <a href="#top">top</a> <a href="/docs">docs</a>',
      },
    },
    {
      id: 'i1',
      type: 'image',
      data: {
        file: { url: 'https://cdn.example.test/a.png', alt: 'Alt <script>x</script>', width: 10, height: 5 },
      },
    },
    { id: 'i2', type: 'image', data: { file: { url: 'data:image/png;base64,AAAA', alt: 'x' } } },
    { id: 'v1', type: 'video', data: { file: { url: 'https://cdn.example.test/v.mp4' }, title: 'Clip' } },
  ]);
  const digest = renderDigest(value);
  assert.deepEqual(
    digest.links.map((item) => [item.href, item.kind]),
    [
      ['https://example.test/a', 'external'],
      ['#top', 'fragment'],
      ['/docs', 'relative'],
    ]
  );
  assert.ok(!JSON.stringify(digest).includes('javascript:'));
  assert.ok(!JSON.stringify(digest).includes('data:image'));
  const image = digest.media.find((item) => item.type === 'image');
  assert.equal(image.url, 'https://cdn.example.test/a.png');
  assert.equal(image.decorative, false);
  assert.equal(image.width, 10);
  assert.ok(
    digest.media.some((item) => item.type === 'video' && item.url === 'https://cdn.example.test/v.mp4')
  );
  // The fallback link inside the player is not listed as a content link.
  assert.ok(!digest.links.some((item) => item.href.endsWith('v.mp4')));
  assert.equal(digest.structuredData.article.image.length, 1);
  assert.equal(digest.structuredData.article.image[0]['@type'], 'ImageObject');
});

test('only toggles titled as questions become FAQ entries and a FAQPage node', () => {
  const value = doc([
    { id: 't1', type: 'toggle', data: { text: 'How do I reset it?', status: 'closed', items: 1 } },
    { id: 'a1', type: 'paragraph', data: { text: 'Hold the <b>button</b>.' } },
    { id: 't2', type: 'toggle', data: { text: 'Details', status: 'closed', items: 1 } },
    { id: 'a2', type: 'paragraph', data: { text: 'Not a question.' } },
  ]);
  const digest = renderDigest(value);
  assert.deepEqual(digest.faq, [
    { question: 'How do I reset it?', answer: 'Hold the button.', blockId: 't1' },
  ]);
  assert.deepEqual(digest.structuredData.faqPage, {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: 'How do I reset it?',
        acceptedAnswer: { '@type': 'Answer', text: 'Hold the button.' },
      },
    ],
  });
  assert.equal(renderDigest(doc([])).structuredData.faqPage, null);
});

test('reading time and word counts', () => {
  const words = Array.from({ length: 460 }, (_, i) => `word${i}`).join(' ');
  const digest = renderDigest(doc([{ id: 'p', type: 'paragraph', data: { text: words } }]));
  assert.equal(digest.stats.words, 460);
  assert.equal(digest.stats.readingMinutes, 2);
  assert.equal(digest.structuredData.article.timeRequired, 'PT2M');
  assert.equal(digest.structuredData.article.wordCount, 460);
  assert.equal(
    renderDigest(doc([{ id: 'p', type: 'paragraph', data: { text: words } }]), { wordsPerMinute: 100 }).stats
      .readingMinutes,
    5
  );
  // Invalid reading speeds fall back to the default.
  assert.equal(
    renderDigest(doc([{ id: 'p', type: 'paragraph', data: { text: words } }]), { wordsPerMinute: 0 }).stats
      .readingMinutes,
    2
  );
});

test('empty and invalid values give an empty digest', () => {
  for (const input of [null, undefined, 42, { blocks: 'x' }, doc([])]) {
    const digest = renderDigest(input);
    assert.equal(digest.markdown, '');
    assert.equal(digest.text, '');
    assert.deepEqual(digest.outline, []);
    assert.deepEqual(digest.stats, {
      blocks: 0,
      words: 0,
      characters: 0,
      readingMinutes: 0,
      approxTokens: 0,
    });
    assert.deepEqual(digest.structuredData, { article: {}, faqPage: null });
  }
  assert.equal(renderResolved(null, 'digest').stats.words, 0);
});

test('lists are capped and a large document stays fast', () => {
  const blocks = [];
  for (let i = 0; i < 2000; i += 1) {
    blocks.push({ id: `h${i}`, type: 'header', data: { text: `Heading ${i}`, level: 2 } });
    blocks.push({
      id: `p${i}`,
      type: 'paragraph',
      data: { text: `<a href="https://example.test/${i}">link ${i}</a>` },
    });
  }
  const started = Date.now();
  const digest = renderDigest(doc(blocks));
  if (STRICT_TIMING) assert.ok(Date.now() - started < 3000, 'renders 4000 blocks in under 3 s');
  assert.equal(digest.outline.length, 200);
  assert.equal(digest.links.length, 200);
});

test('GraphQL plans a <field>Digest field unless the name is taken', () => {
  const RICH = { type: 'customField', customField: 'plugin::magic-editor-x.richtext' };
  const strapi = {
    contentTypes: {
      'api::a.a': {
        uid: 'api::a.a',
        attributes: { body: RICH, intro: RICH, introDigest: { type: 'string' } },
      },
    },
    components: {},
    plugin: () => ({
      service: (name) =>
        name === 'utils'
          ? { naming: { getTypeName: () => 'A', getComponentName: () => 'C' } }
          : { shadowCRUD: () => ({ field: () => ({ hasOutputEnabled: () => true }) }) },
    }),
  };
  const fields = plannedFields(strapi, { has: () => true });
  assert.deepEqual(
    fields.map((field) => [field.attribute, field.digest]),
    [
      ['body', 'bodyDigest'],
      ['intro', null],
    ]
  );
});

test('the table of contents and footnotes do not add outline entries or links', () => {
  const value = doc([
    { id: 'toc', type: 'toc', data: { title: 'Contents', minLevel: 2, maxLevel: 3, style: 'unordered' } },
    {
      id: 'h',
      type: 'header',
      data: { text: 'Part<sup data-mex-footnote="n1" data-mex-note="A note">1</sup>', level: 2 },
    },
  ]);
  const digest = renderDigest(value);
  assert.deepEqual(
    digest.outline.map((item) => item.text),
    ['Part']
  );
  assert.deepEqual(digest.links, []);
});
