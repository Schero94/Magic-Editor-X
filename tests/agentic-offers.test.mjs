// Paywall offers (MAW 1.0, 2.21): definitions, the public form a teaser carries, rendering in
// every format, the MAW document and Schema.org, and the server wiring. Serializer-level tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  cleanOfferDefinition,
  publicOffer,
  cleanPublicOffer,
  offerState,
  offerPriceText,
  offerJsonLd,
  agenticOffer,
} from '../shared/agentic/offers.mjs';
import { validateAgentic, renderAgentic } from '../shared/agentic/index.mjs';
import { teaserValue, teaserMetaOf } from '../shared/paywall.mjs';
import { renderHtml, renderMarkdown, renderText, renderDigest } from '../shared/render/index.mjs';
import { BLOCK_POLICIES } from '../shared/sanitize-policy.mjs';

const require = createRequire(import.meta.url);
const config = require('../server/src/config/index.js');
const createPaywall = require('../server/src/services/paywall.js');

const BASE = 'https://www.example.test';
const MONTHLY = {
  id: 'monthly-pass',
  title: 'Monthly pass',
  description: 'All articles, cancel any time.',
  billingModel: 'subscription',
  billingInterval: { unit: 'month', count: 1 },
  price: { amount: '4.99', currency: 'EUR' },
  url: '/subscribe?plan=monthly',
  termsUrl: 'https://www.example.test/terms',
  tax: { included: true },
};
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const gated = (offer) => ({
  time: 1,
  version: '2.31.7',
  blocks: [
    para('p1', 'Free intro.'),
    { id: 'pw', type: 'paywall', data: { _mex: 1, ...(offer ? { offer } : {}) } },
    para('s1', 'SECRET body'),
  ],
});
const resolver = (definitions) => {
  const map = new Map(definitions.map((input) => [input.id, cleanOfferDefinition(input).offer]));
  return (id) => publicOffer(map.get(id) || null, { now: Date.parse('2026-12-01T00:00:00Z') });
};

test('definitions: prices in minor units per currency, problems name the field', () => {
  const { offer, problems } = cleanOfferDefinition(MONTHLY);
  assert.deepEqual(problems, []);
  assert.deepEqual(offer.price, { amountMinor: 499, currency: 'EUR' });
  assert.deepEqual(offer.billingInterval, { unit: 'month', count: 1 });
  assert.equal(offer.url, '/subscribe?plan=monthly');
  assert.equal(
    cleanOfferDefinition({ ...MONTHLY, price: { amountMinor: 120000, currency: 'JPY' } }).offer.price
      .amountMinor,
    120000
  );
  const bad = cleanOfferDefinition({
    id: 'Bad Id',
    billingModel: 'subscription',
    price: { amount: '4.999', currency: 'EUR' },
    url: 'javascript:alert(1)',
    termsUrl: 'http://evil.example.test/terms',
    validFrom: '2026-12-10',
    validUntil: '2026-12-01',
  });
  assert.equal(bad.offer, null);
  assert.deepEqual(
    bad.problems.map((item) => `${item.field}:${item.code}`).sort(),
    [
      'billingInterval.unit:required',
      'id:invalid',
      'price.amount:invalid',
      'termsUrl:protocol',
      'title:required',
      'url:invalid',
      'validUntil:before_start',
    ].sort()
  );
  // Prices are required where something is charged; a free registration needs none.
  assert.deepEqual(
    cleanOfferDefinition({ id: 'x', title: 'X', billingModel: 'one_time', url: '/buy' }).problems,
    [{ field: 'price', code: 'required' }]
  );
  const free = cleanOfferDefinition({
    id: 'free',
    title: 'Free account',
    billingModel: 'free_registration',
    url: '/register',
  });
  assert.deepEqual(free.problems, []);
  // The host allowlist applies to absolute URLs; site-relative paths always stay on the site.
  const hosts = ['pay.example.test', 'www.example.test'];
  assert.deepEqual(
    cleanOfferDefinition({ ...MONTHLY, url: 'https://evil.example.test/c' }, { hosts }).problems,
    [{ field: 'url', code: 'host' }]
  );
  assert.equal(cleanOfferDefinition({ ...MONTHLY, url: '//evil.example.test/c' }).offer, null);
});

test('price text, states and the public form', () => {
  const offer = cleanOfferDefinition(MONTHLY).offer;
  assert.equal(offerPriceText(offer), 'EUR 4.99 per month');
  assert.equal(
    offerPriceText({ ...offer, billingInterval: { unit: 'month', count: 3 } }),
    'EUR 4.99 every 3 months'
  );
  assert.equal(offerPriceText({ billingModel: 'free_registration' }), 'Free');
  assert.equal(
    offerPriceText({ billingModel: 'one_time', price: { amountMinor: 1234, currency: 'BHD' } }),
    'BHD 1.234'
  );
  const now = Date.parse('2026-12-01T00:00:00Z');
  assert.equal(offerState({ validUntil: '2026-11-30T00:00:00.000Z' }, now), 'expired');
  assert.equal(offerState({ validFrom: '2026-12-02T00:00:00.000Z' }, now), 'scheduled');
  assert.equal(offerState({ availability: 'sold_out' }, now), 'unavailable');
  assert.equal(publicOffer({ ...offer, validUntil: '2026-11-30T00:00:00.000Z' }, { now }), null);
  const pub = publicOffer(offer, { now });
  assert.equal(pub.summary, 'Monthly pass: EUR 4.99 per month (incl. tax)');
  assert.equal(pub.actionLabel, 'Subscribe');
  assert.deepEqual(pub.price, {
    amountMinor: 499,
    currency: 'EUR',
    decimal: '4.99',
    text: 'EUR 4.99 per month',
  });
  assert.deepEqual(cleanPublicOffer(pub), pub);
  // Anything not shaped like a public offer is dropped when a teaser is read back.
  assert.equal(cleanPublicOffer({ ...pub, id: '../x' }), null);
  assert.equal(cleanPublicOffer({ ...pub, url: 'javascript:alert(1)' }).url, undefined);
  assert.equal(cleanPublicOffer({ ...pub, price: { amountMinor: 4.99, currency: 'EUR' } }).price, undefined);
});

test('a break names an offer; the field option is the default; unknown or expired offers show nothing', () => {
  const offers = resolver([MONTHLY, { ...MONTHLY, id: 'old', validUntil: '2026-01-01' }]);
  const named = teaserValue(gated('monthly-pass'), { offers, continueUrl: '/articles/x' });
  assert.equal(named.info.offer.id, 'monthly-pass');
  assert.equal(teaserMetaOf(named.value).offer.id, 'monthly-pass');
  assert.ok(!JSON.stringify(named.value).includes('SECRET'));
  assert.equal(teaserValue(gated(), { offers, offer: 'monthly-pass' }).info.offer.id, 'monthly-pass');
  assert.equal(teaserValue(gated('old'), { offers }).info.offer, undefined);
  assert.equal(teaserValue(gated('missing'), { offers }).info.offer, undefined);
  assert.equal(teaserValue(gated('monthly-pass')).info.offer, undefined, 'no resolver, no offer');
  // The stored break keeps a valid id only.
  assert.deepEqual(BLOCK_POLICIES.paywall({ offer: 'monthly-pass' }), { offer: 'monthly-pass', _mex: 1 });
  assert.deepEqual(BLOCK_POLICIES.paywall({ offer: '<x>' }), { _mex: 1 });
});

test('every format shows the offer as configured, escaped, without the gated part', () => {
  const offers = resolver([
    { ...MONTHLY, title: 'Pass <b>"x"</b> & more', description: '*Bold* [link](javascript:x)' },
  ]);
  const { value } = teaserValue(gated('monthly-pass'), { offers, continueUrl: '/articles/x' });
  const html = renderHtml(value);
  assert.match(
    html,
    /<div class="mex-offer"><p class="mex-offer-title"><strong>Pass &lt;b&gt;&quot;x&quot;&lt;\/b&gt; &amp; more<\/strong><\/p>/
  );
  assert.match(html, /<p class="mex-offer-price">EUR 4\.99 per month \(incl\. tax\)<\/p>/);
  assert.match(html, /<a href="\/subscribe\?plan=monthly" rel="nofollow">Subscribe<\/a>/);
  assert.match(html, /<a href="https:\/\/www\.example\.test\/terms" rel="nofollow">Terms<\/a>/);
  assert.match(html, /<a href="\/articles\/x">Continue reading<\/a>/);
  const markdown = renderMarkdown(value);
  assert.ok(markdown.includes('**Pass \\<b\\>"x"\\</b\\> \\& more**: EUR 4.99 per month (incl. tax)'));
  assert.ok(markdown.includes('\\*Bold\\* \\[link\\](javascript:x)'), 'the description is escaped text');
  assert.match(
    markdown,
    /\[Subscribe\]\(\/subscribe\?plan=monthly\) · \[Terms\]\(https:\/\/www\.example\.test\/terms\)/
  );
  assert.doesNotMatch(markdown, /(?<!\\)\]\(javascript/);
  const text = renderText(value);
  assert.match(text, /Subscribe: \/subscribe\?plan=monthly\nTerms: https:\/\/www\.example\.test\/terms/);
  for (const output of [html, markdown, text, JSON.stringify(renderDigest(value))])
    assert.doesNotMatch(output, /SECRET/);
  assert.equal(renderDigest(value).paywall.offer.id, 'monthly-pass');
  // The renderer option `teaser` takes a public offer too (front ends that cut themselves).
  const own = renderHtml(gated(), { teaser: { offer: offers('monthly-pass') } });
  assert.match(own, /mex-offer/);
  assert.doesNotMatch(own, /SECRET/);
});

test('the MAW document: access type, absolute action, Schema.org offer, valid', () => {
  const offers = resolver([MONTHLY]);
  const { value } = teaserValue(gated('monthly-pass'), { offers, continueUrl: '/articles/x' });
  const doc = renderAgentic(value, { baseUrl: BASE, document: { title: 'X', canonicalUrl: '/articles/x' } });
  assert.deepEqual(validateAgentic(doc), []);
  assert.equal(doc.access.type, 'subscription_required');
  assert.equal(doc.offers[0].url, `${BASE}/subscribe?plan=monthly`);
  assert.deepEqual(doc.actions[0], {
    type: 'subscribe',
    label: 'Subscribe',
    url: `${BASE}/subscribe?plan=monthly`,
    method: 'GET',
    requiresUserInteraction: true,
    offerId: 'monthly-pass',
  });
  assert.equal(doc.actions[1].type, 'read');
  assert.match(
    doc.fallback.text,
    /This is premium content\. Monthly pass: EUR 4\.99 per month \(incl\. tax\)$/
  );
  assert.match(doc.fallback.markdown, /\[Subscribe\]/);
  const article = doc.structuredData[0];
  assert.equal(article.isAccessibleForFree, false);
  assert.deepEqual(article.offers, [
    {
      '@type': 'Offer',
      name: 'Monthly pass',
      description: 'All articles, cancel any time.',
      url: `${BASE}/subscribe?plan=monthly`,
      price: '4.99',
      priceCurrency: 'EUR',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: '4.99',
        priceCurrency: 'EUR',
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
        valueAddedTaxIncluded: true,
      },
      availability: 'https://schema.org/InStock',
    },
  ]);
  // Without a public URL a relative checkout cannot be used by an agent: no offer action, no URL.
  const relative = renderAgentic(value);
  assert.equal(relative.offers[0].url, undefined);
  assert.equal(relative.actions.length, 0);
  assert.deepEqual(validateAgentic(relative), []);
  assert.equal(
    agenticOffer(offers('monthly-pass'), { baseUrl: '' }).termsUrl,
    'https://www.example.test/terms'
  );
  assert.equal(
    offerJsonLd({ ...doc.offers[0], billingModel: 'free_registration', price: undefined }).price,
    '0'
  );
});

test('server: config validator, gate settings and field default', async () => {
  assert.doesNotThrow(() =>
    config.validator({ ...config.default, paywall: { ...config.default.paywall, offers: [MONTHLY] } })
  );
  assert.throws(
    () =>
      config.validator({
        ...config.default,
        paywall: { ...config.default.paywall, offers: [MONTHLY, MONTHLY] },
      }),
    /offers/
  );
  assert.throws(
    () =>
      config.validator({
        ...config.default,
        paywall: { ...config.default.paywall, offers: [{ ...MONTHLY, url: 'javascript:x' }] },
      }),
    (error) => /offers/.test(error.message) && !error.message.includes('javascript')
  );
  const values = {
    'plugin::magic-editor-x.paywall': { offers: [MONTHLY] },
    'plugin::magic-editor-x.agentic': {},
  };
  const strapi = {
    config: { get: (key) => values[key] },
    log: { warn() {}, error() {}, info() {}, debug() {} },
    getModel: () => null,
  };
  const service = createPaywall({ strapi });
  const gate = service.createGate({ auth: undefined });
  const settings = await gate.teaserFor({
    value: gated(),
    options: { paywall: 'break', paywallOffer: 'monthly-pass' },
    entry: { uid: null, documentId: 'abc', locale: null, attributes: {} },
    field: 'body',
  });
  assert.equal(settings.offer, 'monthly-pass');
  const teaser = service.teaser(gated(), settings);
  assert.equal(teaser.paywall.offer.title, 'Monthly pass');
  assert.ok(!JSON.stringify(teaser).includes('SECRET'));
});
