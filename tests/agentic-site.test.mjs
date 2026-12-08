// The MAW reference front end (examples/agentic-site) with its synthetic fixtures: content
// negotiation, headers, discovery files and the paywalled article. Serializer-level tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as agentic from '../shared/agentic/index.mjs';
import * as render from '../shared/render/index.mjs';
import { createSite } from '../examples/agentic-site/site.mjs';

const BASE = 'https://www.example.test';
const { entries } = JSON.parse(
  readFileSync(new URL('../examples/agentic-site/fixtures/articles.json', import.meta.url), 'utf8')
);
const { handle } = createSite({ agentic, render, entries, baseUrl: BASE });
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
