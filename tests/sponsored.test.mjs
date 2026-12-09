// Sponsored Content block (2.23): the disclosure is in every output, inactive, scheduled and
// expired campaigns render as nothing, links carry rel="sponsored", private campaign fields are
// never stored or rendered, malicious URLs and HTML are rejected, and nothing invents ratings or
// reviews. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { renderHtml, renderMarkdown, renderText, renderDigest } from '../shared/render/index.mjs';
import { renderStrapiBlocks } from '../shared/convert/to-strapi-blocks.mjs';
import { renderAgentic, validateAgentic } from '../shared/agentic/index.mjs';
import { BLOCK_POLICIES, isBuiltInBlock } from '../shared/sanitize-policy.mjs';
import {
  sponsoredState,
  sponsoredPriceLine,
  DEFAULT_DISCLOSURE,
  SPONSORED_KEYS,
} from '../shared/agentic/sponsored.mjs';
import { MARKED_BLOCKS } from '../shared/built-in-marker.mjs';

const require = createRequire(import.meta.url);
const { cleanEditorValue } = require('../server/src/utils/sanitizer.js');

const NOW = Date.parse('2026-06-15T12:00:00Z');
const BASE = 'https://www.example.test';

/**
 * A sponsored block with sensible defaults.
 * @param {object} [extra] - Overrides.
 * @param {string} [id] - Block id.
 * @returns {object} Block.
 */
const ad = (extra = {}, id = 'ad1') => ({
  id,
  type: 'sponsored',
  data: {
    _mex: 1,
    campaignId: 'spring-cloud',
    advertiser: 'Example Hosting',
    headline: 'European cloud hosting',
    description: 'Managed infrastructure for businesses.',
    url: 'https://hosting.example.test/cloud',
    cta: 'Learn more',
    status: 'active',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2026-12-31T23:59:59Z',
    topics: ['cloud hosting'],
    ...extra,
  },
});
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const doc = (...blocks) => ({ time: 1, version: '2.31.7', blocks });
const opts = { now: NOW };
const agentOpts = {
  now: NOW,
  baseUrl: BASE,
  document: { id: 'doc1', title: 'Hosting guide', canonicalUrl: `${BASE}/guide` },
};

/** Every public output of a value as one string per format. */
const outputs = (value, extra = {}) => {
  const o = { ...opts, ...extra };
  return {
    html: renderHtml(value, o),
    markdown: renderMarkdown(value, o),
    text: renderText(value, o),
    digest: JSON.stringify(renderDigest(value, o)),
    agent: JSON.stringify(renderAgentic(value, { ...agentOpts, ...extra })),
    blocks: JSON.stringify(renderStrapiBlocks(value, o)),
  };
};

test('the disclosure is in HTML, Markdown, text, digest, Strapi Blocks and MAW', () => {
  const value = doc(para('p1', 'Intro.'), ad());
  const out = outputs(value);
  for (const [format, text] of Object.entries(out)) {
    assert.ok(text.includes(DEFAULT_DISCLOSURE), `${format}: disclosure`);
    assert.ok(text.includes('Example Hosting'), `${format}: advertiser`);
    assert.ok(text.includes('European cloud hosting'), `${format}: headline`);
  }
  // HTML: visible disclosure first, sponsored link attributes, labelled landmark.
  assert.match(
    out.html,
    /<aside class="mex-sponsored" aria-label="Sponsored" data-mex-sponsored><p class="mex-sponsored-disclosure"><strong>Sponsored<\/strong> · Example Hosting<\/p>/
  );
  assert.match(
    out.html,
    /<a href="https:\/\/hosting\.example\.test\/cloud" rel="sponsored noopener">Learn more<\/a>/
  );
  // Markdown and text start the block with the disclosure line.
  assert.match(out.markdown, /\*\*Sponsored\*\* · Example Hosting\n\n\*\*European cloud hosting\*\*/);
  assert.match(out.text, /Sponsored · Example Hosting\nEuropean cloud hosting/);
  // Digest: the sponsored list and the link flag.
  const digest = renderDigest(value, opts);
  assert.deepEqual(digest.sponsored, [
    {
      blockId: 'ad1',
      disclosure: 'Sponsored',
      advertiser: 'Example Hosting',
      campaignId: 'spring-cloud',
      headline: 'European cloud hosting',
      url: 'https://hosting.example.test/cloud',
    },
  ]);
  assert.equal(digest.links.find((link) => link.href.includes('hosting.example.test')).sponsored, true);
});

test('a custom disclosure replaces the wording, an empty one falls back to "Sponsored"', () => {
  const custom = outputs(doc(ad({ disclosure: 'Anzeige' })));
  for (const [format, text] of Object.entries(custom)) assert.ok(text.includes('Anzeige'), format);
  const blank = outputs(doc(ad({ disclosure: '   ' })));
  for (const [format, text] of Object.entries(blank)) assert.ok(text.includes('Sponsored'), format);
});

test('inactive, scheduled, expired and incomplete campaigns render as nothing in every format', () => {
  const cases = {
    inactive: ad({ status: 'inactive' }),
    'missing status': ad({ status: undefined }),
    scheduled: ad({ startsAt: '2026-07-01T00:00:00Z' }),
    expired: ad({ endsAt: '2026-06-15T11:59:59Z' }),
    'ends exactly now': ad({ endsAt: '2026-06-15T12:00:00Z' }),
    'no advertiser': ad({ advertiser: '' }),
    'no headline': ad({ headline: '' }),
  };
  for (const [name, block] of Object.entries(cases)) {
    const out = outputs(doc(para('p1', 'Editorial text.'), block));
    for (const [format, text] of Object.entries(out)) {
      assert.ok(!text.includes('European cloud hosting'), `${name}: ${format} shows the campaign`);
      assert.ok(!text.includes('hosting.example.test'), `${name}: ${format} links the campaign`);
      assert.ok(text.includes('Editorial text.'), `${name}: ${format} keeps the content`);
    }
    const agent = renderAgentic(doc(block), agentOpts);
    assert.deepEqual(agent.sponsorships, [], name);
    assert.deepEqual(agent.actions, [], name);
  }
  // Starting exactly now is active; the default `now` is the current time.
  assert.equal(
    sponsoredState(BLOCK_POLICIES.sponsored(ad({ startsAt: '2026-06-15T12:00:00Z' }).data), NOW),
    'active'
  );
  assert.ok(!renderHtml(doc(ad({ endsAt: '2020-01-01T00:00:00Z' }))).includes('European'));
  assert.ok(renderHtml(doc(ad({ startsAt: '', endsAt: '' }))).includes('European'));
});

test('budgets, targeting and billing are never stored and never rendered', () => {
  const secret = {
    budget: { amountMinor: 900000, currency: 'EUR' },
    targeting: { segments: ['PRIVATE-SEGMENT'] },
    billing: { contact: 'PRIVATE-BILLING' },
    internalNote: 'PRIVATE-NOTE',
  };
  const value = doc(ad(secret));
  const stored = cleanEditorValue(value, { rawHtml: 'sanitize' });
  const data = stored.blocks[0].data;
  for (const key of Object.keys(secret)) assert.ok(!(key in data), `stored ${key}`);
  assert.deepEqual(
    Object.keys(data)
      .filter((key) => key !== '_mex')
      .sort(),
    [...SPONSORED_KEYS].filter((key) => key in data).sort()
  );
  for (const [format, text] of Object.entries(outputs(value)))
    assert.ok(!/PRIVATE|900000|budget|targeting/i.test(text), `${format} leaks a private field`);
  // Strapi Blocks extension nodes carry policy-cleaned data only.
  const extended = JSON.stringify(renderStrapiBlocks(value, { ...opts, extensions: true }));
  assert.ok(extended.includes('magic-editor-x/sponsored'));
  assert.ok(!/PRIVATE|budget|targeting/i.test(extended));
});

test('malicious URLs are dropped and HTML tags in text fields are removed', () => {
  const bad = [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/x',
    '/\\evil.example',
    'https://user:pass@evil.example/',
    ' java\tscript:alert(1)',
    'vbscript:msgbox(1)',
  ];
  for (const url of bad) {
    const value = doc(ad({ url, termsUrl: url, advertiserUrl: url, image: { url, alt: 'x' } }));
    const clean = BLOCK_POLICIES.sponsored(value.blocks[0].data);
    assert.equal(clean.url, '', url);
    assert.equal(clean.termsUrl, '', url);
    assert.equal(clean.image, undefined, url);
    const out = outputs(value);
    for (const [format, text] of Object.entries(out)) {
      assert.ok(!/javascript:|vbscript:|data:text|evil\.example/.test(text), `${format}: ${url}`);
      // The disclosure stays even without a link.
      assert.ok(text.includes('Sponsored'), `${format}: disclosure without link`);
    }
  }
  const value = doc(
    ad({
      headline: '<img src=x onerror=alert(1)>Cloud',
      advertiser: '<script>alert(1)</script>Host',
      description: '<b onclick="x()">Fast</b>',
      disclosure: 'Ad<script>',
    })
  );
  const html = renderHtml(value, opts);
  // 2.24: tags are removed from the plain-text fields; what is left is escaped text.
  assert.ok(!/<script|<img src=x|<b onclick|&lt;script|&lt;img/.test(html), html);
  assert.ok(html.includes('alert(1)Host'));
  assert.ok(html.includes('Fast'));
  const agent = JSON.stringify(renderAgentic(value, agentOpts));
  assert.ok(!/<script|<img|<b /.test(agent), 'no markup reaches agents');
  // A "<" that does not start a tag stays (prices, comparisons).
  assert.equal(
    BLOCK_POLICIES.sponsored(ad({ headline: 'Save <50% & more' }).data).headline,
    'Save <50% & more'
  );
  const markdown = renderMarkdown(value, opts);
  // Markdown escapes the brackets (a backslash before each), so no raw tag survives.
  assert.ok(!/(^|[^\\])<(script|img|b )/.test(markdown), markdown);
});

test('no ratings, reviews or product markup are invented', () => {
  const value = doc(ad({ rating: 5, reviews: [{ text: 'Great' }], aggregateRating: { ratingValue: 5 } }));
  const all = Object.values(outputs(value)).join('\n');
  assert.ok(!/rating|review|endorse|stars?\b/i.test(all), 'rating or review text');
  const agent = renderAgentic(value, agentOpts);
  const types = agent.structuredData.map((node) => node['@type']);
  assert.ok(!types.includes('Product') && !types.includes('Review') && !types.includes('AggregateRating'));
  const node = agent.structuredData.find((item) => item['@type'] === 'WebPageElement');
  assert.deepEqual(node.sponsor, { '@type': 'Organization', name: 'Example Hosting' });
});

test('MAW: a sponsoredContent block with its disclosure, never the primary action or a site offer', () => {
  const value = doc(
    ad({ offer: { amount: '19.00', currency: 'EUR', billingModel: 'subscription', interval: 'month' } }),
    { id: 'b1', type: 'button', data: { text: 'Read the guide', link: '/guide/full' } }
  );
  const agent = renderAgentic(value, agentOpts);
  assert.deepEqual(validateAgentic(agent), []);
  const block = agent.blocks.find((item) => item.type === 'sponsoredContent');
  assert.equal(block.sponsorship.paid, true);
  assert.equal(block.sponsorship.disclosure, 'Sponsored');
  assert.equal(block.sponsorship.advertiser, 'Example Hosting');
  assert.equal(block.presentation.preferred, 'sponsored_card');
  assert.ok(block.text.startsWith('Sponsored · Example Hosting'));
  assert.deepEqual(block.actions, [
    {
      type: 'visit_website',
      label: 'Learn more',
      url: 'https://hosting.example.test/cloud',
      method: 'GET',
      requiresUserInteraction: true,
      sponsored: true,
    },
  ]);
  assert.equal(block.offer.price.amountMinor, 1900);
  assert.equal(block.offer.price.text, 'EUR 19.00 per month');
  assert.deepEqual(agent.offers, [], 'the advertiser offer is not a site offer');
  assert.deepEqual(agent.sponsorships, [{ blockId: 'ad1', ...block.sponsorship }]);
  // The primary action (fallback) is the editorial button, not the sponsored link.
  assert.equal(agent.fallback.actionUrl, `${BASE}/guide/full`);
  assert.ok(agent.fallback.text.includes('Sponsored · Example Hosting'));
  // Without any other action there is no primary action at all.
  assert.equal(renderAgentic(doc(ad()), agentOpts).fallback.actionUrl, undefined);
});

test('prices use integer minor units and the currency precision', () => {
  const price = (offer) => sponsoredPriceLine(BLOCK_POLICIES.sponsored({ offer }));
  assert.equal(price({ amount: '4.99', currency: 'EUR', billingModel: 'one_time' }), 'EUR 4.99');
  assert.equal(price({ amount: '500', currency: 'JPY', billingModel: 'one_time' }), 'JPY 500');
  assert.equal(price({ amount: '4.999', currency: 'EUR', billingModel: 'one_time' }), '');
  assert.equal(price({ amount: '-1', currency: 'EUR', billingModel: 'one_time' }), '');
  assert.equal(price({ amount: '1e3', currency: 'EUR', billingModel: 'one_time' }), '');
  assert.equal(price({ amount: '9', currency: 'XXX1', billingModel: 'one_time' }), '');
  assert.match(renderText(doc(ad({ offer: { amount: '9.5', currency: 'EUR' } })), opts), /Price: EUR 9\.50/);
});

test('a sponsored block after a paywall break is not in the teaser', () => {
  const value = doc(para('p1', 'Free intro.'), { id: 'pw', type: 'paywall', data: { _mex: 1 } }, ad());
  for (const [format, text] of Object.entries(outputs(value, { teaser: true })))
    assert.ok(!text.includes('European cloud hosting'), format);
  assert.ok(renderHtml(value, opts).includes('European cloud hosting'), 'full output keeps it');
});

test('the built-in marker tells the block apart from a custom block named "sponsored"', () => {
  const legacy = { type: 'sponsored', data: { content: 'x', blockType: 'simple', blockName: 'sponsored' } };
  assert.equal(isBuiltInBlock(legacy), false);
  assert.equal(isBuiltInBlock(ad()), true);
  assert.equal(isBuiltInBlock({ type: 'sponsored', data: { headline: 'H', advertiser: 'A' } }), true);
  assert.deepEqual([...MARKED_BLOCKS.sponsored.keys].sort(), [...SPONSORED_KEYS].sort());
  // Legacy custom data is rendered as custom content, without sponsored semantics.
  const legacyHtml = renderHtml(doc({ id: 'c1', ...legacy }), opts);
  assert.ok(!legacyHtml.includes('data-mex-sponsored') && !legacyHtml.includes('rel="sponsored'));
});

test('agentic options leave out sponsored actions when public actions are off', () => {
  const agent = renderAgentic(doc(ad()), { ...agentOpts, publicActions: false });
  const block = agent.blocks[0];
  assert.equal(block.actions, undefined);
  assert.equal(block.sponsorship.disclosure, 'Sponsored');
  // A host allowlist without the advertiser's host drops the link, not the disclosure.
  const listed = renderAgentic(doc(ad()), { ...agentOpts, actionHosts: ['shop.example.test'] });
  assert.equal(listed.blocks[0].url, undefined);
  assert.equal(listed.blocks[0].sponsorship.paid, true);
});
