/**
 * Core Blocks bridge (2.7): the audit trail shows the bridge switch (review item 5 of PR #22).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeSummary } from '../../admin/src/components/audit/auditText';

const t = (_id, text, values = {}) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));

test('audit: settings.update shows the Core Blocks bridge switched on or off', () => {
  const on = changeSummary(t, {
    event: 'settings.update',
    meta: { keys: ['ai', 'coreBlocks'], coreBlocks: 'on' },
  });
  const off = changeSummary(t, {
    event: 'settings.update',
    meta: { keys: ['coreBlocks'], coreBlocks: 'off' },
  });
  const none = changeSummary(t, { event: 'settings.update', meta: { keys: ['ai'] } });
  const text = (value) => (Array.isArray(value) ? value.join(' ') : String(value));
  assert.match(text(on), /Core Blocks bridge switched on/);
  assert.match(text(off), /Core Blocks bridge switched off/);
  assert.doesNotMatch(text(none), /Core Blocks/);
});

test('2.17 audit: agent events and actors', async () => {
  const { actorLabel, eventLabel } = await import('../../admin/src/components/audit/auditText');
  const text = (value) => (Array.isArray(value) ? value.join(' ') : String(value));
  assert.equal(actorLabel(t, { kind: 'agent', name: 'Anna Beispiel' }), 'Anna Beispiel (AI agent)');
  assert.equal(eventLabel(t, 'agent.edit'), 'Agent edited the draft');
  assert.equal(eventLabel(t, 'agent.suggest'), 'Agent suggested changes');
  const edit = text(
    changeSummary(t, { event: 'agent.edit', counts: { inserted: 1, replaced: 2, deleted: 0 } })
  );
  assert.match(edit, /added/);
  assert.match(edit, /changed/);
  assert.doesNotMatch(edit, /removed/);
  assert.match(text(changeSummary(t, { event: 'agent.suggest', counts: { suggestions: 3 } })), /suggestion/);
});
