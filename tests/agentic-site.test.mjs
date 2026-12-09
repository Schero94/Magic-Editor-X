// The MAW reference front end (examples/agentic-site) with its synthetic fixtures: content
// negotiation, headers, discovery files and the paywalled article. Serializer-level tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as agentic from '../shared/agentic/index.mjs';
import * as render from '../shared/render/index.mjs';
import { createSite } from '../examples/agentic-site/site.mjs';

const BASE = 'https://www.example.test';
const { entries, offers } = JSON.parse(
  readFileSync(new URL('../examples/agentic-site/fixtures/articles.json', import.meta.url), 'utf8')
);
const events = [];
const { handle } = createSite({
  agentic,
  render,
  entries,
  offers,
  baseUrl: BASE,
  onEvent: (event) => events.push(event),
  now: () => Date.parse('2026-12-01T12:00:00Z'),
});
const get = (url, accept) => handle({ method: 'GET', url, headers: accept ? { accept } : {} });

test('every fixture article produces a valid MAW document', () => {
  for (const entry of entries) {
    const answer = get(`/articles/${entry.slug}.agent.json`);
    assert.equal(answer.status, 200);
    assert.deepEqual(agentic.validateAgentic(JSON.parse(answer.body)), [], entry.slug);
  }
});

test('the article URL negotiates HTML, Markdown and MAW JSON; every answer varies by Accept', () => {
  const html = get('/articles/harbour-history', 'text/html,*/*;q=0.8');
  assert.match(html.headers['content-type'], /^text\/html/);
  assert.match(
    html.body,
    /<link rel="alternate" type="text\/markdown" href="\/articles\/harbour-history\.md"/
  );
  assert.match(html.body, /<script type="application\/ld\+json">/);
  assert.match(
    html.headers.link,
    /<\/articles\/harbour-history\.md>; rel="alternate"; type="text\/markdown"/
  );
  const markdown = get('/articles/harbour-history', 'text/markdown');
  assert.match(markdown.headers['content-type'], /^text\/markdown/);
  assert.match(markdown.body, /^## Two moves in two centuries/);
  assert.equal(markdown.body, get('/articles/harbour-history.md').body);
  const json = get('/articles/harbour-history', 'application/vnd.mex-agentic+json');
  assert.equal(JSON.parse(json.body).title, 'A short history of the example harbour');
  for (const answer of [html, markdown, json]) {
    assert.match(answer.headers.vary, /Accept/);
    assert.equal(answer.headers['cache-control'], 'public, max-age=300');
  }
});

test('the comparison article keeps its presentation hints and the booking action', () => {
  const doc = JSON.parse(get('/articles/harbour-tours.agent.json').body);
  assert.deepEqual(
    doc.blocks.filter((block) => block.type === 'table').map((block) => block.presentation.preferred),
    ['comparison', 'chart']
  );
  assert.deepEqual(
    doc.actions.map((action) => [action.type, action.url]),
    [
      ['book', `${BASE}/tours/book`],
      ['download', 'https://cdn.example.test/uploads/tour-map.pdf'],
    ]
  );
});

test('the paywalled article: locked, private, nothing after the break, a real continue link', () => {
  for (const url of [
    '/articles/container-logistics',
    '/articles/container-logistics.md',
    '/articles/container-logistics.agent.json',
  ]) {
    const answer = get(url);
    assert.equal(answer.headers['cache-control'], 'private, no-cache');
    assert.match(answer.headers.vary, /Authorization, Cookie/);
    assert.doesNotMatch(answer.body, /full walk-through|Heavy boxes|Fewer moves/);
  }
  const doc = JSON.parse(get('/articles/container-logistics.agent.json').body);
  assert.equal(doc.access.status, 'locked');
  assert.equal(doc.type, 'premiumContent');
  assert.equal(doc.actions[0].url, `${BASE}/articles/container-logistics`);
});

test('discovery files, unknown routes and methods', () => {
  const llms = get('/llms.txt');
  assert.match(llms.body, /^# Example Harbour\n/);
  assert.match(llms.body, /\(https:\/\/www\.example\.test\/articles\/harbour-tours\.md\)/);
  assert.match(
    get('/sitemap.xml').body,
    /<loc>https:\/\/www\.example\.test\/articles\/harbour-history<\/loc>/
  );
  const manifest = JSON.parse(get('/.well-known/mex-agentic.json').body);
  assert.deepEqual(agentic.validateAgentic(manifest, 'manifest'), []);
  assert.equal(get('/articles/missing').status, 404);
  assert.equal(get('/articles/../etc/passwd').status, 404);
  assert.equal(handle({ method: 'POST', url: '/articles/harbour-history', headers: {} }).status, 405);
});

test('2.24: calculator, booking and sponsored blocks map to actions; the ended campaign is gone', () => {
  const doc = JSON.parse(get('/articles/harbour-pass.agent.json').body);
  assert.deepEqual(agentic.validateAgentic(doc), []);
  assert.deepEqual(
    doc.actions.filter((action) => !action.sponsored).map((action) => [action.type, action.url]),
    [
      ['use_tool', `${BASE}/tools/fare-calculator`],
      ['book', `${BASE}/berths/book`],
    ]
  );
  assert.deepEqual(
    doc.sponsorships.map((item) => item.campaignId),
    ['ferry-app-2026']
  );
  assert.equal(doc.fallback.actionUrl, `${BASE}/tools/fare-calculator`, 'a sponsored link is never primary');
  const html = get('/articles/harbour-pass').body;
  assert.match(html, /rel="sponsored noopener"/);
  assert.match(html, /<strong>Sponsored<\/strong>/);
  assert.doesNotMatch(html, /Last year's promotion/);
  assert.match(get('/articles/harbour-pass.md').body, /\*\*Sponsored\*\* · Example Ferry App/);
});

test('2.24: offer and sponsored feeds are valid, public and disclosed; the manifest lists them', () => {
  const offerFeed = JSON.parse(get('/feeds/offers.json').body);
  assert.deepEqual(agentic.validateAgentic(offerFeed, 'feed'), []);
  assert.deepEqual(
    offerFeed.items.map((offer) => [offer.id, offer.url]),
    [['harbour-pass', `${BASE}/passes/day`]]
  );
  const sponsoredFeed = JSON.parse(get('/feeds/sponsored.json').body);
  assert.deepEqual(agentic.validateAgentic(sponsoredFeed, 'feed'), []);
  assert.deepEqual(
    sponsoredFeed.items.map((item) => [
      item.sponsorship.campaignId,
      item.sponsorship.disclosure,
      item.source.url,
    ]),
    [['ferry-app-2026', 'Sponsored', `${BASE}/articles/harbour-pass`]]
  );
  assert.doesNotMatch(get('/feeds/sponsored.json').body, /old-ferry-promo|full walk-through/);
  const manifest = JSON.parse(get('/.well-known/mex-agentic.json').body);
  assert.deepEqual(agentic.validateAgentic(manifest, 'manifest'), []);
  assert.equal(manifest.feeds.sponsored, `${BASE}/feeds/sponsored.json`);
  assert.equal(manifest.policies.advertising, `${BASE}/advertising`);
});

test('2.24: click routes count known targets only and never redirect anywhere else', () => {
  events.length = 0;
  const ad = get('/go/sponsored/ferry-app-2026');
  assert.equal(ad.status, 302);
  assert.equal(ad.headers.location, 'https://ferry-app.example.test/download');
  assert.equal(ad.headers['cache-control'], 'no-store');
  const offer = get('/go/offer/harbour-pass');
  assert.equal(offer.headers.location, `${BASE}/passes/day`);
  assert.equal(get('/go/sponsored/old-ferry-promo').status, 404);
  assert.equal(get('/go/sponsored/https:evil.example').status, 404);
  assert.equal(get('/go/offer/unknown').status, 404);
  assert.equal(handle({ method: 'HEAD', url: '/go/offer/harbour-pass', headers: {} }).status, 302);
  assert.deepEqual(events, [
    { type: 'sponsored_click', campaign: 'ferry-app-2026' },
    { type: 'offer_click', offer: 'harbour-pass' },
  ]);
});
