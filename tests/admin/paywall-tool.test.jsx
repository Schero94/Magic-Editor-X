/**
 * Paywall break tool (2.21): opening and saving a break in the editor keeps its offer id (config
 * `paywall.offers`), drops anything that is not an offer id, and stays a plain divider.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PaywallTool } from '../../admin/src/editor/tools/paywall.js';

test('the break keeps a valid offer id through render and save', () => {
  const tool = new PaywallTool({ data: { offer: 'monthly-pass', _mex: 1 }, config: {}, readOnly: false });
  const node = tool.render();
  // 2.26: the separator role sits on the line, so the offer select below it is not inside a separator.
  assert.equal(node.querySelector('.mex-paywall__line').getAttribute('role'), 'separator');
  assert.deepEqual(tool.save(), { offer: 'monthly-pass' });
});

test('a break without an offer, or with an invalid one, saves no offer', () => {
  assert.deepEqual(new PaywallTool({ data: { _mex: 1 }, config: {} }).save(), {});
  assert.deepEqual(new PaywallTool({ data: { offer: '<script>' }, config: {} }).save(), {});
  assert.deepEqual(new PaywallTool({ config: {} }).save(), {});
});
