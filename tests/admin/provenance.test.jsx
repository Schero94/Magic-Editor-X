/**
 * 2.30 "AI labelling" (More tools > Review): the dialog, the entry in the field, the value it
 * hands to the form, the automatic mark of the hook, and nothing at all while the feature is off
 * (StrictMode harness, real Editor.js in jsdom). Synthetic data only.
 */
import './editor-layout.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act, useLayoutEffect, useRef, useState } from 'react';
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
import EditorField from '../../admin/src/components/EditorField';
import { ProvenanceDialog } from '../../admin/src/components/EditorField/ProvenanceDialog';
import { useProvenance } from '../../admin/src/components/EditorField/useProvenance';
import { DEFAULT_PROVENANCE_LABELS } from '../../shared/provenance.mjs';

const t = (id, text, values) =>
  values
    ? String(text).replace(/\{(\w+)\}/g, (_, name) => (name in values ? values[name] : `{${name}}`))
    : text;
const TOASTS = [{ match: /document:visibilitychange lib:sonner\//, reason: 'admin toasts (sonner)' }];
const dialog = () => document.querySelector('[data-testid="mex-provenance-dialog"]');
const radio = (label, root = document) =>
  [...root.querySelectorAll('[role="radio"]')].find((el) => el.parentElement.textContent.includes(label));
const click = (el) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
  });

test('dialog: a choice with review, the site label preview and the applied choice', async () => {
  const applied = [];
  await checkStrictEntry(
    <ProvenanceDialog
      t={t}
      record={null}
      label={{ enabled: true, text: {} }}
      locale="de"
      readOnly={false}
      onApply={(choice) => applied.push(choice)}
      onClose={() => {}}
    />,
    {
      permissions: ALL,
      whileMounted: async () => {
        await waitFor(() => dialog(), 'the AI labelling dialog');
        assert.equal(radio('Written by people').getAttribute('aria-checked'), 'true');
        // Written by people: no review checkbox, no label.
        assert.equal(dialog().querySelector('[data-testid="mex-provenance-reviewed"]'), null);
        assert.match(
          dialog().querySelector('[data-testid="mex-provenance-preview"]').textContent,
          /No label: the text is written by people\./
        );
        await click(radio('AI-generated'));
        await waitFor(
          () => dialog().querySelector('[data-testid="mex-provenance-reviewed"]'),
          'the review box'
        );
        assert.equal(
          dialog().querySelector('[data-testid="mex-provenance-preview"]').textContent,
          DEFAULT_PROVENANCE_LABELS.aiGenerated
        );
        await click(dialog().querySelector('[data-testid="mex-provenance-reviewed"]'));
        assert.equal(
          dialog().querySelector('[data-testid="mex-provenance-preview"]').textContent,
          DEFAULT_PROVENANCE_LABELS.aiGeneratedReviewed
        );
        await click(dialog().querySelector('[data-testid="mex-provenance-apply"]'));
      },
    }
  );
  assert.deepEqual(applied.at(-1), { origin: 'ai-generated', editoriallyReviewed: true });
});

test('dialog: lowering is said out loud, the stored review date is shown, the site label off is explained', async () => {
  const applied = [];
  await checkStrictEntry(
    <ProvenanceDialog
      t={t}
      record={{ origin: 'ai-assisted', editoriallyReviewed: true, reviewedAt: '2026-12-09' }}
      label={{ enabled: false }}
      locale="en"
      readOnly={false}
      onApply={(choice) => applied.push(choice)}
      onClose={() => {}}
    />,
    {
      permissions: ALL,
      whileMounted: async () => {
        await waitFor(() => dialog(), 'the AI labelling dialog');
        assert.equal(radio('AI-assisted').getAttribute('aria-checked'), 'true');
        assert.equal(
          dialog().querySelector('[data-testid="mex-provenance-reviewed"]').getAttribute('aria-checked'),
          'true'
        );
        assert.match(dialog().textContent, /Reviewed on .*2026/);
        assert.match(dialog().textContent, /your site does not show one/);
        // Unchanged: nothing to apply.
        assert.equal(dialog().querySelector('[data-testid="mex-provenance-apply"]').disabled, true);
        assert.equal(dialog().querySelector('[data-testid="mex-provenance-lowering"]'), null);
        await click(radio('Written by people'));
        await waitFor(
          () => dialog().querySelector('[data-testid="mex-provenance-lowering"]'),
          'the lowering notice'
        );
        assert.equal(
          dialog().querySelector('[data-testid="mex-provenance-lowering"]').getAttribute('role'),
          'status'
        );
        await click(dialog().querySelector('[data-testid="mex-provenance-apply"]'));
      },
    }
  );
  assert.deepEqual(applied.at(-1), { origin: 'human', editoriallyReviewed: false });
});

/**
 * Renders the hook and exposes it.
 * @param {{ enabled: boolean, value: unknown, out: object }} props - Props.
 * @returns {JSX.Element} Probe.
 */
const HookProbe = ({ enabled, value, out }) => {
  const ref = useRef(null);
  const lastEmittedValueRef = useRef(undefined);
  const [marks, setMarks] = useState([]);
  const state = useProvenance({
    enabled,
    value,
    ref,
    lastEmittedValueRef,
    onAutoMark: (result) => setMarks((list) => [...list, result]),
  });
  // Handed out after each render (the rules of React: no ref is read while rendering).
  useLayoutEffect(() => {
    Object.assign(out, { ...state, ref, marks });
  });
  return <p data-testid="probe">{state.record ? state.record.origin : 'none'}</p>;
};

test('hook: an AI change marks the field and resets a review only while the feature is on', async () => {
  const on = {};
  const reviewed = {
    ...VALUE,
    provenance: { origin: 'ai-assisted', editoriallyReviewed: true, reviewedAt: '2026-12-09' },
  };
  await checkStrictEntry(<HookProbe enabled value={reviewed} out={on} />, {
    permissions: ALL,
    whileMounted: async () => {
      await waitFor(() => on.ref.current, 'the record in the ref');
      assert.equal(on.ref.current.editoriallyReviewed, true);
      await act(async () => {
        on.markAi('agent');
      });
      assert.equal(on.ref.current.origin, 'ai-assisted');
      assert.equal(on.ref.current.editoriallyReviewed, false);
      assert.equal(on.ref.current.updatedBy, 'agent');
      assert.equal(on.marks.at(-1).reviewReset, true);
    },
  });
  const off = {};
  await checkStrictEntry(<HookProbe enabled={false} value={VALUE} out={off} />, {
    permissions: ALL,
    whileMounted: async () => {
      await act(async () => {
        assert.equal(off.markAi('ai'), null);
      });
      assert.equal(off.ref.current, null);
      assert.equal(off.marks.length, 0);
    },
  });
});

const ATTRIBUTE = { type: 'json', customField: 'plugin::magic-editor-x.richtext', options: {} };
const PROVENANCE_CONFIG = editorConfig({
  lazyInit: { enabled: false, marginPx: 800 },
  agentic: { enabled: true, offers: 0 },
  provenance: { enabled: true, label: { enabled: true, position: 'start', text: {} } },
});

/**
 * The field inside the Content Manager form; `changes` collects what it hands to the form.
 * @param {{ changes: Array<unknown>, value?: object }} props - Props.
 * @returns {JSX.Element} Field.
 */
const Field = ({ changes, value = VALUE }) => (
  <Form method="PUT" initialValues={{ documentId: DOCUMENT_ID, title: 'Harness article', [FIELD]: value }}>
    <EditorField
      name={FIELD}
      value={value}
      onChange={(_name, next) => changes.push(next)}
      attribute={ATTRIBUTE}
      label="Body"
    />
  </Form>
);

/**
 * Opens the More tools menu.
 * @returns {Promise<void>}
 */
const openMenu = async () => {
  const trigger = document.querySelector('[data-testid="mex-tools-menu"]');
  await act(async () => {
    trigger.dispatchEvent(
      new window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
    );
  });
  await waitFor(() => document.querySelector('[role="menu"]'), 'the More tools menu');
};

test('field: More tools > AI labelling shows the state and hands the record to the form', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: PROVENANCE_CONFIG });
  fieldRoutes();
  const changes = [];
  await checkStrictEntry(<Field changes={changes} />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    allowLeaks: TOASTS,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openMenu();
      const item = document.querySelector('[data-testid="mex-tool-provenance"]');
      assert.ok(item, 'the AI labelling entry');
      assert.match(item.textContent, /AI labelling/);
      assert.match(item.textContent, /Not recorded yet/);
      await act(async () => {
        item.click();
      });
      await waitFor(() => dialog(), 'the AI labelling dialog');
      await click(radio('AI-assisted', dialog()));
      await click(dialog().querySelector('[data-testid="mex-provenance-apply"]'));
      await waitFor(() => changes.some((value) => value && value.provenance), 'the value with the record');
    },
  });
  const value = changes.filter((item) => item && item.provenance).at(-1);
  assert.equal(value.blocks.length, 2, 'the content travels with the record');
  assert.equal(value.provenance.origin, 'ai-assisted');
  assert.equal(value.provenance.editoriallyReviewed, false);
  assert.equal(value.provenance.updatedBy, 'editor');
  assert.match(value.provenance.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(value.provenance).sort(), [
    'editoriallyReviewed',
    'origin',
    'updatedAt',
    'updatedBy',
  ]);
  assert.equal(liveEditors.size, 0);
});

test('field: More tools > Agent preview renders the content with its AI record, as agents get it', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: PROVENANCE_CONFIG });
  fieldRoutes();
  const previews = [];
  network.on('POST', '/magic-editor-x/agentic/preview', (call) => {
    previews.push(call.json());
    return {
      data: {
        gated: false,
        agentic: true,
        fieldOptedOut: false,
        formats: { html: '<p>Synthetic.</p>', markdown: 'Synthetic.', text: 'Synthetic.', agent: null },
      },
    };
  });
  const stored = {
    ...VALUE,
    provenance: {
      origin: 'ai-generated',
      editoriallyReviewed: true,
      reviewedAt: '2026-12-09',
      updatedAt: '2026-12-09T08:00:00.000Z',
      updatedBy: 'editor',
    },
  };
  await checkStrictEntry(<Field changes={[]} value={stored} />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    allowLeaks: TOASTS,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openMenu();
      const item = document.querySelector('[data-testid="mex-tool-agentView"]');
      assert.ok(item, 'the Agent preview entry');
      await act(async () => {
        item.click();
      });
      await waitFor(() => previews.length === 1, 'the Agent preview request');
    },
  });
  assert.equal(previews[0].value.blocks.length, 2, 'the content travels with the record');
  assert.deepEqual(previews[0].value.provenance, stored.provenance);
  assert.equal(liveEditors.size, 0);
});

test('field: an accepted whole-field AI translation marks the field AI-assisted and says so', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({
    config: editorConfig({
      lazyInit: { enabled: false, marginPx: 800 },
      ai: { ...editorConfig().ai, enabled: true, fieldActions: true, languages: ['German'] },
      provenance: { enabled: true, label: { enabled: false, position: 'start', text: {} } },
    }),
  });
  fieldRoutes();
  network.on('POST', '/magic-editor-x/ai/field/translate', (call) => ({
    data: {
      segments: call.json().segments.map((segment) => ({ ...segment, html: `${segment.html} (DE)` })),
    },
  }));
  const changes = [];
  await checkStrictEntry(<Field changes={changes} />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    allowLeaks: TOASTS,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openMenu();
      await act(async () => {
        document.querySelector('[data-testid="mex-tool-fieldAi"]').click();
      });
      const aiDialog = () => document.querySelector('[role="dialog"]');
      const button = (name) =>
        [...(aiDialog() || document).querySelectorAll('button')].find((el) => el.textContent.trim() === name);
      await waitFor(() => button('Generate') && !button('Generate').disabled, 'the field AI dialog');
      await click(button('Generate'));
      await waitFor(() => button('Replace field content'), 'the translation preview');
      await click(button('Replace field content'));
      await waitFor(
        () => changes.some((value) => value && value.provenance && value.provenance.origin === 'ai-assisted'),
        'the value marked AI-assisted'
      );
      await waitFor(
        () =>
          /Marked as AI-assisted\. You can change this under More tools, AI labelling\./.test(
            document.body.textContent
          ),
        'the notice about the mark'
      );
      const sent = network.calls.filter((call) => call.method === 'POST' && /\/ai\/field\//.test(call.path));
      assert.equal(sent.length, 1, 'one request');
    },
  });
  const value = changes.filter((item) => item && item.provenance).at(-1);
  assert.match(value.blocks[1].data.text, /\(DE\)$/, 'the translated content travels with the mark');
  assert.equal(value.provenance.origin, 'ai-assisted');
  assert.equal(value.provenance.editoriallyReviewed, false);
  assert.equal(value.provenance.updatedBy, 'ai');
  assert.equal(liveEditors.size, 0);
});

test('field: no AI labelling entry and no record while the feature is off', async () => {
  resetEditorConfigCache();
  contentManagerRoutes();
  editorRoutes({ config: editorConfig({ lazyInit: { enabled: false, marginPx: 800 } }) });
  fieldRoutes();
  const changes = [];
  await checkStrictEntry(<Field changes={changes} />, {
    path: EDIT_PATH,
    routePath: EDIT_ROUTE,
    permissions: ALL,
    async whileMounted(handle) {
      await waitFor(() => /2 blocks/.test(handle.container.textContent), 'Editor.js to render the value');
      await openMenu();
      assert.equal(document.querySelector('[data-testid="mex-tool-provenance"]'), null);
    },
  });
  assert.ok(changes.every((value) => !value || value.provenance === undefined));
});
