/**
 * 2.26 editor side of the agentic layer: the paywall break's offer select, the block menu's hints
 * for AI agents (`agenticTune`), the Content-Type Builder inputs of the agentic field options and
 * "Agent preview" in More tools > View (StrictMode harness, real Editor.js in jsdom). Synthetic
 * data only.
 */
import './editor-layout.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { Form } from '@strapi/strapi/admin';
import { checkStrictEntry, network } from './harness/index.jsx';
import {
  ALL,
  DOCUMENT_ID,
  EDIT_PATH,
  EDIT_ROUTE,
  FIELD,
  VALUE,
  contentManagerRoutes,
  editorConfig,
  editorRoutes,
  fieldRoutes,
  waitFor,
} from './fixtures.mjs';
import { liveEditors } from './fakes/editorjs.mjs';
import { resetEditorConfigCache } from '../../admin/src/hooks/useEditorConfig';
import { resetOffersCache } from '../../admin/src/editor/offers-store';
import EditorField from '../../admin/src/components/EditorField';
import { formAttributes } from '../../admin/src/components/EditorField/AgentPreviewDialog';
import { AgenticSwitchInput, PaywallOfferInput } from '../../admin/src/components/AgenticOptionInputs';
import { PaywallTool } from '../../admin/src/editor/tools/paywall.js';
import {
  ACTION_LABELS,
  AGENTIC_TUNE_GROUPS,
  AgenticTune,
  PRESENTATION_LABELS,
} from '../../admin/src/editor/tools/tunes.js';
import { applyPreset, buildTools } from '../../admin/src/editor/tools/index.js';
import { BUTTON_ACTIONS, TUNE_PRESENTATIONS } from '../../shared/agentic/constants.mjs';
import { sanitizeTunes } from '../../shared/sanitize-policy.mjs';
import { resolveFieldPreset } from '../../shared/presets.mjs';

const OFFERS = [
  { id: 'monthly-pass', title: 'Monthly pass', state: 'active' },
  { id: 'old-pass', title: 'Old pass', state: 'expired' },
];

/**
 * Lets pending promise callbacks run.
 * @returns {Promise<void>} Settled.
 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('paywall break: offer select with the field default, states and a stored id that is not configured', async () => {
  const changes = [];
  const tool = new PaywallTool({
    data: { offer: 'gone-pass', _mex: 1 },
    config: { loadOffers: async () => OFFERS, hasOffers: true },
    block: { dispatchChange: () => changes.push('change') },
  });
  const node = tool.render();
  // The divider keeps its separator role; the select sits outside it.
  assert.equal(node.querySelector('[role="separator"]').getAttribute('aria-label'), 'Free preview ends here');
  assert.equal(node.querySelector('[role="separator"] select'), null);
  await flush();
  const control = node.querySelector('[data-testid="mex-paywall-offer"]');
  assert.deepEqual(
    [...control.options].map((option) => [option.value, option.textContent]),
    [
      ['', 'Field default'],
      ['monthly-pass', 'Monthly pass'],
      ['old-pass', 'Old pass (expired)'],
      ['gone-pass', 'gone-pass (not configured)'],
    ]
  );
  assert.equal(control.value, 'gone-pass');
  assert.match(node.textContent, /not in the plugin configuration/);
  assert.equal(node.querySelector('label').textContent, 'Offer shown to readers');

  control.value = 'old-pass';
  control.dispatchEvent(new window.Event('change'));
  assert.deepEqual(tool.save(), { offer: 'old-pass' });
  assert.match(node.textContent, /This offer has ended/);
  control.value = 'monthly-pass';
  control.dispatchEvent(new window.Event('change'));
  assert.deepEqual(tool.save(), { offer: 'monthly-pass' });
  assert.equal(node.querySelector('.mex-paywall__offer-note').textContent, '');
  control.value = '';
  control.dispatchEvent(new window.Event('change'));
  assert.deepEqual(tool.save(), {});
  assert.equal(changes.length, 3);
});

test('paywall break: no select without offers, a failed load keeps the stored offer, read-only shows its title', async () => {
  // No loader (offers unknown to the editor): the 2.21 divider, unchanged.
  assert.equal(new PaywallTool({ data: { _mex: 1 }, config: {} }).render().querySelector('select'), null);
  // No offers configured and none stored: nothing to choose.
  const none = new PaywallTool({
    data: { _mex: 1 },
    config: { loadOffers: async () => [], hasOffers: false },
  });
  assert.equal(none.render().querySelector('select'), null);
  // No offers configured but one stored earlier: the select appears so it can be cleared.
  const stale = new PaywallTool({
    data: { offer: 'gone-pass', _mex: 1 },
    config: { loadOffers: async () => [], hasOffers: false },
  });
  const staleNode = stale.render();
  await flush();
  assert.ok(staleNode.querySelector('select'));
  assert.match(staleNode.textContent, /gone-pass \(not configured\)/);

  const failing = new PaywallTool({
    data: { offer: 'monthly-pass', _mex: 1 },
    config: { loadOffers: () => Promise.reject(new Error('offline')), hasOffers: true },
  });
  const failingNode = failing.render();
  await flush();
  assert.match(failingNode.textContent, /could not be loaded/);
  assert.deepEqual(failing.save(), { offer: 'monthly-pass' });

  const readOnly = new PaywallTool({
    data: { offer: 'monthly-pass', _mex: 1 },
    config: { loadOffers: async () => OFFERS, hasOffers: true },
    readOnly: true,
  });
  const readOnlyNode = readOnly.render();
  assert.equal(readOnlyNode.querySelector('select'), null);
  await flush();
  assert.match(readOnlyNode.textContent, /Offer: Monthly pass/);
});

test('agent hints: every choosable presentation and action has a label', () => {
  for (const values of Object.values(TUNE_PRESENTATIONS))
    for (const value of values) assert.ok(PRESENTATION_LABELS[value], value);
  for (const value of BUTTON_ACTIONS) assert.ok(ACTION_LABELS[value], value);
  for (const group of Object.values(AGENTIC_TUNE_GROUPS)) assert.ok(TUNE_PRESENTATIONS[group], group);
});

test('agent hints: the default stores nothing, a choice stores a clean hint, buttons also get an action', () => {
  const changes = [];
  const block = { name: 'table', dispatchChange: () => changes.push('change') };
  const tune = new AgenticTune({ data: {}, config: {}, block });
  const [entry, ...rest] = tune.render();
  assert.equal(rest.length, 0);
  assert.equal(entry.title, 'Show to AI agents as');
  assert.deepEqual(
    entry.children.items.map((item) => item.title),
    ['Table (default)', 'Comparison', 'Chart', 'Pricing table', 'Timeline']
  );
  assert.equal(entry.children.items[0].isActive(), true);
  assert.deepEqual(tune.save(), {});
  // `{}` is the tune's default value: the sanitiser drops it, so untouched blocks keep their data.
  assert.equal(sanitizeTunes({ agenticTune: tune.save() }), undefined);

  entry.children.items[1].onActivate();
  assert.deepEqual(tune.save(), { presentation: 'comparison' });
  assert.equal(entry.children.items[1].isActive(), true);
  entry.children.items[0].onActivate();
  assert.deepEqual(tune.save(), {});
  assert.equal(changes.length, 2);

  const button = new AgenticTune({
    data: { presentation: 'card', action: 'drop_tables' },
    config: {},
    block: { name: 'button' },
  });
  assert.deepEqual(button.save(), { presentation: 'card' });
  const entries = button.render();
  assert.deepEqual(
    entries.map((item) => item.title),
    ['Show to AI agents as', 'Action for AI agents']
  );
  assert.equal(entries[1].children.items[0].title, 'Learn more (default)');
  entries[1].children.items.find((item) => item.name === 'mex-agentic-action-book').onActivate();
  assert.deepEqual(button.save(), { presentation: 'card', action: 'book' });

  // Block types without a choice get no entry.
  assert.deepEqual(new AgenticTune({ data: {}, config: {}, block: { name: 'paragraph' } }).render(), []);
});

test('agent hints: registered for the blocks with a choice only while the agentic output is on', () => {
  const off = buildTools({ t: (_id, fallback) => fallback });
  assert.equal('agenticTune' in off, false);
  const on = buildTools({ t: (_id, fallback) => fallback, agentic: true });
  assert.equal(on.agenticTune.class, AgenticTune);
  for (const name of Object.keys(AGENTIC_TUNE_GROUPS))
    if (on[name]) assert.ok(on[name].tunes.includes('agenticTune'), name);
  assert.equal(on.paragraph.tunes.includes('agenticTune'), false);
  // Presets keep the tune (it is not a block).
  const restricted = applyPreset(on, resolveFieldPreset({ preset: 'basic' }));
  assert.ok(restricted.agenticTune);
  // The paywall break gets the offer loader and whether offers exist.
  const loadOffers = async () => OFFERS;
  const withOffers = buildTools({ t: (_id, fallback) => fallback, loadOffers, offerCount: 2 });
  assert.equal(withOffers.paywall.config.loadOffers, loadOffers);
  assert.equal(withOffers.paywall.config.hasOffers, true);
  assert.equal(off.paywall.config.loadOffers, null);
});

test('agent preview: only plain string form values are sent', () => {
  assert.deepEqual(
    formAttributes({
      title: 'Synthetic title',
      slug: 'synthetic',
      count: 3,
      author: { id: 1 },
      'bad key': 'x',
      long: 'x'.repeat(2001),
    }),
    { title: 'Synthetic title', slug: 'synthetic' }
  );
  assert.deepEqual(formAttributes(null), {});
});

/**
 * Content-Type Builder inputs inside a tiny form state.
 * @returns {JSX.Element} Inputs.
 */
const CtbInputs = ({ record }) => (
  <>
    <PaywallOfferInput
      name="options.paywallOffer"
      value="old-pass"
      onChange={(event) => record.push(event.target)}
      intlLabel={{ id: 'paywallOffer', defaultMessage: 'Default offer' }}
    />
    <AgenticSwitchInput
      name="options.agentic"
      value={undefined}
      onChange={(event) => record.push(event.target)}
      intlLabel={{ id: 'agentic', defaultMessage: 'Include this field in the output for AI agents' }}
    />
    <AgenticSwitchInput
      name="options.agenticActions"
      value={false}
      onChange={(event) => record.push(event.target)}
      intlLabel={{ id: 'agenticActions', defaultMessage: 'Offer links as actions' }}
    />
  </>
);

test('Content-Type Builder inputs: one offer read, inactive offer marked, switches show the server default', async () => {
  resetOffersCache();
  network.on('GET', '/magic-editor-x/agentic/offers', { data: OFFERS });
  const record = [];
  const result = await checkStrictEntry(<CtbInputs record={record} />, {
    path: '/',
    permissions: ALL,
    async whileMounted(handle) {
      await waitFor(
        () => handle.container.querySelector('[data-testid="mex-paywall-offer-state"]'),
        'the inactive offer note'
      );
      assert.match(handle.container.textContent, /Old pass \(expired\)/);
      const boxes = [...handle.container.querySelectorAll('button[role="checkbox"]')];
      assert.deepEqual(
        boxes.map((box) => box.getAttribute('aria-checked')),
        ['true', 'false'],
        'no value means on; agenticActions false means off'
      );
      await act(async () => {
        boxes[0].click();
        boxes[1].click();
      });
    },
  });
  assert.deepEqual(record, [
    { name: 'options.agentic', value: 'off' },
    { name: 'options.agenticActions', value: true },
  ]);
  const reads = result.calls.filter((call) => call.pathname === '/magic-editor-x/agentic/offers');
  assert.equal(reads.length, 1, 'the offers are read once (shared, cached)');
});

const AGENTIC_CONFIG = editorConfig({
  lazyInit: { enabled: false, marginPx: 800 },
  agentic: { enabled: true, offers: 0 },
});
const ATTRIBUTE = { type: 'json', customField: 'plugin::magic-editor-x.richtext', options: {} };
const PREVIEW = {
  gated: true,
  agentic: true,
  fieldOptedOut: false,
  formats: {
    html: '<p class="mex-paragraph">Synthetic free part.</p>',
    markdown: 'Synthetic free part.',
    text: 'Synthetic free part.',
    agent: { schemaVersion: '1.0', title: 'Harness article', blocks: [] },
  },
};

/**
 * The field inside the Content Manager form.
 * @returns {JSX.Element} Field.
 */
const Field = () => (
  <Form method="PUT" initialValues={{ documentId: DOCUMENT_ID, title: 'Harness article', [FIELD]: VALUE }}>
    <EditorField name={FIELD} value={VALUE} onChange={() => {}} attribute={ATTRIBUTE} label="Body" />
  </Form>
);

/**
 * Opens a field tool from the "More tools" menu.
 * @param {string} id - Tool id.
 */
const openTool = async (id) => {
  const trigger = document.querySelector('[data-testid="mex-tools-menu"]');
  await act(async () => {
    trigger.dispatchEvent(
      new window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
    );
  });
  await waitFor(() => document.querySelector(`[data-testid="mex-tool-${id}"]`), `menu item ${id}`);
  await act(async () => {
    document.querySelector(`[data-testid="mex-tool-${id}"]`).click();
  });
};

test('agent preview: More tools > Agent preview posts the editor content once and shows each format', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: AGENTIC_CONFIG });
  fieldRoutes();
  const bodies = [];
  network.on('POST', '/magic-editor-x/agentic/preview', (call) => {
    bodies.push(call.json());
    return { data: PREVIEW };
  });
  await checkStrictEntry(<Field />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openTool('agentView');
      await waitFor(
        () => document.querySelector('[data-testid="mex-agent-view-output-html"]'),
        'the HTML output'
      );
      assert.match(document.body.textContent, /Anonymous reader view/);
      assert.ok(document.querySelector('[data-testid="mex-agent-view-gated"]'));
      assert.match(
        document.querySelector('[data-testid="mex-agent-view-output-html"]').textContent,
        /Synthetic free part/
      );
      const tab = document.querySelector('[data-testid="mex-agent-view-tab-agent"]');
      await act(async () => {
        tab.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
      });
      await waitFor(
        () => document.querySelector('[data-testid="mex-agent-view-output-agent"]'),
        'the MAW JSON output'
      );
      assert.match(
        document.querySelector('[data-testid="mex-agent-view-output-agent"]').textContent,
        /"schemaVersion": "1.0"/
      );
    },
  });
  assert.equal(bodies.length, 1, 'one preview request');
  assert.equal(bodies[0].uid, 'api::article.article');
  assert.equal(bodies[0].field, FIELD);
  assert.equal(bodies[0].documentId, DOCUMENT_ID);
  assert.equal(bodies[0].value.blocks.length, 2);
  assert.equal(bodies[0].attributes.title, 'Harness article');
  assert.equal(liveEditors.size, 0);
});

test('agent preview: hidden without the agentic output and without a paywall on the field', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: editorConfig({ lazyInit: { enabled: false, marginPx: 800 } }) });
  fieldRoutes();
  await checkStrictEntry(<Field />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      const trigger = document.querySelector('[data-testid="mex-tools-menu"]');
      await act(async () => {
        trigger.dispatchEvent(
          new window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
        );
      });
      await waitFor(() => document.querySelector('[role="menu"]'), 'the More tools menu');
      assert.equal(document.querySelector('[data-testid="mex-tool-agentView"]'), null);
    },
  });
});

test('agent preview: a failed request offers Try again and the second answer shows', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: AGENTIC_CONFIG });
  fieldRoutes();
  let calls = 0;
  network.on('POST', '/magic-editor-x/agentic/preview', () => {
    calls += 1;
    return calls === 1
      ? {
          status: 500,
          body: { data: null, error: { status: 500, name: 'InternalServerError', message: 'x' } },
        }
      : { data: { ...PREVIEW, gated: false, fieldOptedOut: true } };
  });
  await checkStrictEntry(<Field />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openTool('agentView');
      await waitFor(() => document.querySelector('[data-testid="mex-agent-view-error"]'), 'the error');
      const retry = [...document.querySelectorAll('[data-testid="mex-agent-view-error"] button')][0];
      await act(async () => {
        retry.click();
      });
      await waitFor(
        () => document.querySelector('[data-testid="mex-agent-view-output-html"]'),
        'the HTML output after retrying'
      );
      assert.equal(document.querySelector('[data-testid="mex-agent-view-gated"]'), null);
      const tab = document.querySelector('[data-testid="mex-agent-view-tab-agent"]');
      await act(async () => {
        tab.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
      });
      await waitFor(
        () => document.querySelector('[data-testid="mex-agent-view-opted-out"]'),
        'the opted-out note'
      );
    },
  });
  assert.equal(calls, 2);
});
