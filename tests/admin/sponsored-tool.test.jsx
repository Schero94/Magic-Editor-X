/**
 * Sponsored content tool (2.23): the form saves policy-clean public fields only, keeps the
 * disclosure visible, starts new blocks active, stores whole-day UTC dates and drops private
 * campaign fields and unsafe links.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SponsoredTool } from '../../admin/src/editor/tools/sponsored.js';

const STORED = {
  _mex: 1,
  advertiser: 'Example Hosting',
  headline: 'European cloud hosting',
  url: 'https://hosting.example.test/cloud',
  status: 'inactive',
  budget: 5000,
  targeting: { segment: 'private' },
};

test('a stored block keeps its status and loses private fields on save', () => {
  const tool = new SponsoredTool({ data: STORED, config: {}, readOnly: false });
  const node = tool.render();
  assert.equal(node.querySelector('.mex-sponsored-tool__badge').textContent, 'Sponsored');
  assert.match(node.querySelector('.mex-sponsored-tool__state').textContent, /Off/);
  const saved = tool.save();
  assert.equal(saved.status, 'inactive');
  assert.equal(saved.advertiser, 'Example Hosting');
  assert.equal(saved.budget, undefined);
  assert.equal(saved.targeting, undefined);
  assert.equal(saved._mex, undefined, 'the marker is added by markedTool');
  assert.equal(tool.validate(saved), true);
});

test('a new block starts active and is dropped while it has no advertiser or headline', () => {
  const tool = new SponsoredTool({ config: {} });
  tool.render();
  const saved = tool.save();
  assert.equal(saved.status, 'active');
  assert.equal(tool.validate(saved), false);
});

test('typing updates the badge, stores whole-day UTC dates and refuses unsafe links', () => {
  const tool = new SponsoredTool({ data: { _mex: 1, status: 'active' }, config: {} });
  const node = tool.render();
  const inputs = [...node.querySelectorAll('input, textarea, select')];
  const set = (index, value) => {
    inputs[index].value = value;
    inputs[index].dispatchEvent(new window.Event('input'));
  };
  // Order of the short form: advertiser, headline, description, url, cta, disclosure, status, start, end.
  set(0, 'Example Hosting');
  set(1, 'Cloud');
  set(3, 'javascript:alert(1)');
  set(5, 'Anzeige');
  set(7, '2026-01-01');
  set(8, '2026-01-31');
  assert.equal(node.querySelector('.mex-sponsored-tool__badge').textContent, 'Anzeige');
  assert.notEqual(node.querySelector('.mex-tool__error').textContent, '');
  const saved = tool.save();
  assert.equal(saved.url, '');
  assert.equal(saved.disclosure, 'Anzeige');
  assert.equal(saved.startsAt, '2026-01-01T00:00:00Z');
  assert.equal(saved.endsAt, '2026-01-31T23:59:59Z');
});

test('read-only mode shows the disclosure, the headline and the advertiser', () => {
  const node = new SponsoredTool({
    data: { ...STORED, status: 'active' },
    config: {},
    readOnly: true,
  }).render();
  assert.equal(node.querySelector('.mex-sponsored-tool__badge').textContent, 'Sponsored');
  assert.match(node.textContent, /European cloud hosting/);
  assert.equal(node.querySelector('input'), null);
});
