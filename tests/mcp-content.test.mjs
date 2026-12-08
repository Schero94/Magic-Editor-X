import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyEdits, editsToSuggestions, revisionOf, AgentEditError } from '../shared/agent-edits.mjs';
import { blockHash } from '../shared/suggestions.mjs';

/**
 * 2.17: MCP tools that read and change fields of entries (`server/src/utils/mcp-content.js`) and the
 * pure edit helpers (`shared/agent-edits.mjs`), with fake Strapi services. The real permission
 * checks run against a live host in tests/integration/mcp.test.mjs.
 */

const require = createRequire(import.meta.url);
const content = require('../server/src/utils/mcp-content.js');
const tools = require('../server/src/utils/mcp-tools.js');

const UID = 'api::article.article';
const SECRET = 'Synthetic secret sentence';
const doc = (blocks) => ({ time: 1, version: '2.31.7', blocks });
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
let counter = 0;
const newId = () => `n${(counter += 1)}`;

test('revisionOf changes with content, ids and order but not with time', () => {
  const a = doc([para('a', 'One'), para('b', 'Two')]);
  assert.match(revisionOf(a), /^r[a-f0-9]{14}$/);
  assert.equal(revisionOf(a), revisionOf({ ...a, time: 99 }));
  assert.notEqual(revisionOf(a), revisionOf(doc([para('a', 'One'), para('b', 'Two!')])));
  assert.notEqual(revisionOf(a), revisionOf(doc([para('b', 'Two'), para('a', 'One')])));
  assert.equal(revisionOf(null), revisionOf(doc([])));
});

test('applyEdits replaces (keeping the id), inserts and deletes in order', () => {
  counter = 0;
  const blocks = [para('a', 'A'), para('b', 'B'), para('c', 'C')];
  const result = applyEdits(
    blocks,
    [
      { op: 'replace', blockId: 'a', blocks: [para('x', 'A1'), para('y', 'A2')] },
      { op: 'insert', after: null, blocks: [para('z', 'Start')] },
      { op: 'insert', blocks: [para('z', 'End')] },
      { op: 'insert', after: 'b', blocks: [para('z', 'After B')] },
      { op: 'delete', blockId: 'c' },
    ],
    { newId }
  );
  assert.deepEqual(
    result.blocks.map((block) => `${block.id}:${block.data.text}`),
    ['n2:Start', 'a:A1', 'n1:A2', 'b:B', 'n4:After B', 'n3:End'].map((item) => item)
  );
  assert.deepEqual(result.counts, { replaced: 1, inserted: 4, deleted: 1 });
  assert.ok(result.blockIds.includes('c'));
  assert.equal(blocks.length, 3, 'input not changed');
  assert.throws(
    () => applyEdits(blocks, [{ op: 'delete', blockId: 'nope' }], { newId }),
    (error) =>
      error instanceof AgentEditError && error.code === 'BLOCK_NOT_FOUND' && error.details.index === 0
  );
  assert.throws(
    () =>
      applyEdits(
        blocks,
        [
          { op: 'replaceAll', blocks: [] },
          { op: 'delete', blockId: 'a' },
        ],
        { newId }
      ),
    (error) => error.code === 'REPLACE_ALL_ALONE'
  );
  const all = applyEdits(blocks, [{ op: 'replaceAll', blocks: [para('q', 'Only')] }], { newId });
  assert.deepEqual(
    all.blocks.map((block) => block.data.text),
    ['Only']
  );
  assert.ok(!['a', 'b', 'c', 'q'].includes(all.blocks[0].id), 'replaceAll gives new ids');
  // Generated ids never collide with existing ones.
  let calls = 0;
  const clash = applyEdits(blocks, [{ op: 'insert', blocks: [para('z', 'X')] }], {
    newId: () => (calls++ === 0 ? 'a' : 'fresh'),
  });
  assert.equal(clash.blocks[3].id, 'fresh');
});

test('editsToSuggestions maps edits onto suggestions of the stored blocks', () => {
  counter = 0;
  const blocks = [para('a', 'A'), para('b', 'B')];
  const items = editsToSuggestions(
    blocks,
    [
      { op: 'replace', blockId: 'a', blocks: [para('x', 'A1'), para('y', 'A2')] },
      { op: 'insert', after: 'a', blocks: [para('x', 'After A')] },
      { op: 'insert', blocks: [para('x', 'End')] },
      { op: 'insert', after: null, blocks: [para('x', 'S1'), para('x', 'S2')] },
      { op: 'delete', blockId: 'b' },
    ],
    { newId }
  );
  assert.deepEqual(
    items.map((item) => [item.op, item.blockId, item.afterBlockId === undefined ? '-' : item.afterBlockId]),
    [
      ['update', 'a', '-'],
      ['insert', 'n1', 'a'],
      ['insert', 'n2', 'n1'],
      ['insert', 'n3', 'b'],
      ['insert', 'n4', null],
      ['insert', 'n5', 'n4'],
      ['delete', 'b', '-'],
    ]
  );
  assert.equal(items[0].baseHash, blockHash(blocks[0]));
  assert.equal(items[0].proposed.id, 'a');
  assert.equal(items[6].baseHash, blockHash(blocks[1]));
  assert.throws(
    () =>
      editsToSuggestions(
        blocks,
        [
          { op: 'delete', blockId: 'a' },
          { op: 'delete', blockId: 'a' },
        ],
        { newId }
      ),
    (error) => error.code === 'DUPLICATE_TARGET'
  );
  assert.throws(
    () => editsToSuggestions(blocks, [{ op: 'replaceAll', blocks: [] }], { newId }),
    (error) => error.code === 'REPLACE_ALL_NOT_ALLOWED'
  );
  assert.throws(
    () => editsToSuggestions(blocks, [{ op: 'insert', after: 'zz', blocks: [para('x', 'x')] }], { newId }),
    (error) => error.code === 'BLOCK_NOT_FOUND'
  );
});

/**
 * Fake Strapi with the services the content tools use.
 * @param {object} [options] - Abilities, stored value, presence, failures.
 * @returns {object} Fake and recorders.
 */
const fakeStrapi = ({
  actions = ['plugin::magic-editor-x.mcp.use'],
  canRead = true,
  canUpdate = true,
  value = doc([para('a', 'Alpha'), para('b', 'Beta')]),
  editing = false,
  suggestionsEnabled = true,
  owner = { id: 7, firstname: 'Ada', lastname: 'Agent', isActive: true },
  writesPerMinute = 30,
  fieldUpdatable = true,
  readable = ['body'],
} = {}) => {
  const state = { value, updates: [], suggestions: [], audits: [], versions: [], hits: 0, leases: new Map() };
  const attribute = { type: 'customField', customField: 'plugin::magic-editor-x.richtext', options: {} };
  const contentType = {
    uid: UID,
    kind: 'collectionType',
    info: { displayName: 'Article' },
    options: { draftAndPublish: true },
    pluginOptions: { i18n: { localized: true } },
    attributes: {
      title: { type: 'string' },
      body: attribute,
      sections: { type: 'dynamiczone', components: ['blocks.text'] },
    },
  };
  const ability = { can: (action) => actions.includes(action) };
  const values = {
    'plugin::magic-editor-x.rawHtml': 'sanitize',
    'plugin::magic-editor-x.suggestions.enabled': suggestionsEnabled,
    'plugin::magic-editor-x.mcp.writesPerMinute': writesPerMinute,
  };
  const checker = {
    cannot: Object.assign(() => false, {
      read: (_entity, field) =>
        !canRead || (field !== undefined && field !== null && !readable.includes(field)),
      update: (_entity, field) => !canUpdate || (field === 'body' && !fieldUpdatable),
    }),
    sanitizeUpdateInput: () => async (data) => (fieldUpdatable ? { ...data } : {}),
  };
  checker.cannot.read = (entity, field) =>
    !canRead || (field !== undefined && field !== null && !readable.includes(field));
  checker.cannot.update = (entity, field) => !canUpdate || (field === 'body' && !fieldUpdatable);
  const services = {
    access: {
      async checkField({ uid, field, documentId }) {
        if (!canRead || uid !== UID || documentId !== 'doc1') {
          const error = new Error('Not found');
          error.name = 'NotFoundError';
          throw error;
        }
        return { canRead: true, canUpdate, locale: 'en', positional: field.includes('.'), fieldName: field };
      },
    },
    store: {
      async hit() {
        state.hits += 1;
        return { count: state.hits };
      },
      async listDocumentPresence() {
        return editing ? [{ id: 'x' }] : [];
      },
      async acquire(key, holder) {
        if (state.leases.has(key)) return false;
        state.leases.set(key, holder);
        return true;
      },
      async release(key) {
        state.leases.delete(key);
      },
    },
    suggestions: {
      async create(target, input, user, options) {
        state.suggestions.push({ target, input, user, options });
        return {
          created: input.suggestions.length,
          updated: 0,
          suggestions: input.suggestions.map((item, index) => ({
            id: `s${index}`,
            op: item.op,
            blockId: item.blockId,
          })),
        };
      },
    },
    history: {
      async create(target, stored, options) {
        state.versions.push({ target, stored, options });
        return { created: true, snapshot: { version: 4 } };
      },
    },
    audit: { record: async (input) => state.audits.push(input) },
  };
  const cmServices = {
    'permission-checker': { create: () => checker },
    'document-manager': {
      async findOne() {
        return { documentId: 'doc1', body: state.value };
      },
      async update(documentId, uid, opts) {
        state.updates.push({ documentId, uid, opts });
        state.value = opts.data.body;
        return {};
      },
    },
  };
  const strapi = {
    contentTypes: { [UID]: contentType },
    components: { 'blocks.text': { attributes: { body: attribute } } },
    contentType: (uid) => (uid === UID ? contentType : undefined),
    config: { get: (key) => values[key] },
    plugin: (name) => ({
      service: (service) => (name === 'content-manager' ? cmServices : services)[service],
    }),
    documents: () => ({
      findOne: async ({ documentId }) => (documentId === 'doc1' ? { body: state.value } : null),
    }),
    db: {
      query: () => ({ findOne: async ({ where }) => (owner && where.id === owner.id ? owner : null) }),
    },
  };
  const toolHandlers = tools.createHandlers({ rawHtml: () => 'sanitize' });
  const runner = { run: async (key, args) => toolHandlers[key](args) };
  const handlers = content.createContentHandlers({ strapi, runner, logger: { warn: () => {} } });
  const context = { userAbility: ability, user: owner ? { id: owner.id } : undefined };
  /**
   * Calls a tool like the MCP SDK: parse the input, run, check the advertised output.
   * @param {string} key - Tool key.
   * @param {object} args - Raw arguments.
   * @returns {Promise<object>} Result.
   */
  const call = async (key, args) => {
    const result = await handlers[key](content.INPUT_SCHEMAS[key].parse(args), context);
    if (!result.isError) content.OUTPUT_SCHEMAS[key].parse(result.structuredContent);
    return result;
  };
  return { strapi, state, call };
};

const target = { uid: UID, documentId: 'doc1', field: 'body' };

test('mex_list_fields lists readable top-level fields with their preset and the token rights', async () => {
  const { call } = fakeStrapi({
    actions: ['plugin::magic-editor-x.mcp.use', 'plugin::magic-editor-x.suggestions.create'],
  });
  const result = (await call('listFields', {})).structuredContent;
  assert.equal(result.types.length, 1);
  assert.equal(result.types[0].uid, UID);
  assert.deepEqual(
    result.types[0].fields.map((field) => field.name),
    ['body']
  );
  // The dynamic zone is not readable for this token, so its paths are not listed (2.19).
  assert.equal(result.types[0].componentFields, 0);
  assert.deepEqual(result.types[0].componentPaths, []);
  const zone = fakeStrapi({ readable: ['body', 'sections'] });
  const zoneTypes = (await zone.call('listFields', {})).structuredContent.types;
  assert.deepEqual(zoneTypes[0].componentPaths, [
    {
      path: 'sections.{index}.body',
      component: 'blocks.text',
      repeatable: true,
      preset: zoneTypes[0].fields[0].preset,
      canUpdate: true,
    },
  ]);
  assert.equal(zoneTypes[0].componentFields, 1);
  assert.match((await zone.call('listFields', { documentId: 'doc1' })).content[0].text, /^UID_REQUIRED/);
  assert.equal(result.types[0].fields[0].preset.name, 'full');
  assert.equal(result.canSuggest, true);
  assert.equal(result.canWrite, false);
  const none = fakeStrapi({ canRead: false });
  assert.deepEqual((await none.call('listFields', {})).structuredContent.types, []);
});

test('mex_read_field returns blocks with ids, Markdown, digest or JSON and a revision', async () => {
  const { call, state } = fakeStrapi();
  const blocks = (await call('readField', target)).structuredContent;
  assert.equal(blocks.format, 'blocks');
  assert.deepEqual(blocks.content, [
    { id: 'a', type: 'paragraph', markdown: 'Alpha' },
    { id: 'b', type: 'paragraph', markdown: 'Beta' },
  ]);
  assert.equal(blocks.revision, revisionOf(state.value));
  assert.equal(blocks.canEdit, false, 'no mcp.write');
  assert.equal(blocks.locale, 'en');
  assert.equal(
    (await call('readField', { ...target, format: 'markdown' })).structuredContent.content,
    'Alpha\n\nBeta'
  );
  assert.equal(
    (await call('readField', { ...target, format: 'digest' })).structuredContent.content.stats.words,
    2
  );
  assert.deepEqual(
    (await call('readField', { ...target, format: 'json' })).structuredContent.content.blocks[0].id,
    'a'
  );
});

test('mex_read_field answers NOT_FOUND for denied or missing entries; paths inside components are accepted', async () => {
  const { call } = fakeStrapi({ canRead: false });
  const denied = await call('readField', target);
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /^NOT_FOUND: /);
  const other = fakeStrapi();
  assert.match(
    (await other.call('readField', { ...target, documentId: 'nope' })).content[0].text,
    /^NOT_FOUND/
  );
  assert.match((await other.call('readField', { ...target, field: 'title' })).content[0].text, /^NOT_FOUND/);
  // 2.19: paths inside components and dynamic zones, with an optional fieldKey; bounded and strict.
  for (const field of ['seo.body', 'sections.0.body', 'zone.12.items.3.text'])
    assert.doesNotThrow(() => content.INPUT_SCHEMAS.readField.parse({ ...target, field }), field);
  for (const field of [
    '0.body',
    'sections..body',
    'sections.0.',
    'a.b-c',
    `a.${'b'.repeat(200)}`,
    'a.1.b.2.c.3.d.4.e.5',
  ])
    assert.throws(() => content.INPUT_SCHEMAS.readField.parse({ ...target, field }), field);
  assert.doesNotThrow(() =>
    content.INPUT_SCHEMAS.editField.parse({
      ...target,
      field: 'sections.0.body',
      fieldKey: 'AbCdEfGhIjKlMnOpQrStUv',
      revision: 'r00000000000000',
      edits: [{ op: 'delete', blockId: 'a' }],
    })
  );
  assert.throws(() => content.INPUT_SCHEMAS.readField.parse({ ...target, fieldKey: 'short' }));
  assert.throws(() => content.INPUT_SCHEMAS.listFields.parse({ documentId: 'x', extra: 1 }));
  assert.throws(() =>
    content.INPUT_SCHEMAS.readField.parse({ ...target, uid: 'plugin::users-permissions.user' })
  );
  assert.throws(() => content.INPUT_SCHEMAS.readField.parse({ ...target, extra: true }), 'strict input');
});

test('mex_suggest_edits needs suggestions.create, converts Markdown and stores agent suggestions', async () => {
  const denied = fakeStrapi();
  assert.match(
    (await denied.call('suggestEdits', { ...target, edits: [{ op: 'delete', blockId: 'a' }] })).content[0]
      .text,
    /^FORBIDDEN/
  );
  const off = fakeStrapi({
    actions: ['plugin::magic-editor-x.mcp.use', 'plugin::magic-editor-x.suggestions.create'],
    suggestionsEnabled: false,
  });
  assert.match(
    (await off.call('suggestEdits', { ...target, edits: [{ op: 'delete', blockId: 'a' }] })).content[0].text,
    /^SUGGESTIONS_OFF/
  );
  const { call, state } = fakeStrapi({
    actions: ['plugin::magic-editor-x.mcp.use', 'plugin::magic-editor-x.suggestions.create'],
  });
  const result = await call('suggestEdits', {
    ...target,
    revision: revisionOf(state.value),
    note: 'Tighter intro',
    edits: [
      { op: 'replace', blockId: 'a', markdown: `## New title\n\n${SECRET} <script>x</script>` },
      { op: 'delete', blockId: 'b' },
    ],
  });
  assert.equal(result.isError, undefined);
  const [stored] = state.suggestions;
  assert.equal(stored.options.origin, 'agent:mcp');
  assert.equal(stored.user.id, 7);
  assert.equal(stored.target.field, 'body');
  assert.deepEqual(
    stored.input.suggestions.map((item) => item.op),
    ['update', 'insert', 'delete']
  );
  assert.equal(stored.input.suggestions[0].proposed.type, 'header');
  assert.doesNotMatch(JSON.stringify(stored.input), /<script/);
  const audit = state.audits.find((entry) => entry.event === 'agent.suggest');
  assert.equal(audit.actor.via, 'mcp');
  assert.ok(!JSON.stringify(state.audits).includes(SECRET), 'no content in the audit trail');
  assert.equal(state.value.blocks[0].data.text, 'Alpha', 'the entry is not changed');
  const stale = await call('suggestEdits', {
    ...target,
    revision: 'r00000000000000',
    edits: [{ op: 'delete', blockId: 'a' }],
  });
  assert.match(stale.content[0].text, /^REVISION_MISMATCH/);
});

const WRITER = ['plugin::magic-editor-x.mcp.use', 'plugin::magic-editor-x.mcp.write'];

test('mex_edit_field writes the draft through the Content Manager after a version, and never publishes', async () => {
  const { call, state } = fakeStrapi({ actions: WRITER });
  const before = state.value;
  const revision = revisionOf(before);
  const preview = (
    await call('editField', {
      ...target,
      revision,
      dryRun: true,
      edits: [{ op: 'insert', markdown: 'Gamma' }],
    })
  ).structuredContent;
  assert.equal(preview.saved, false);
  assert.equal(preview.markdown, 'Alpha\n\nBeta\n\nGamma');
  assert.equal(state.updates.length, 0, 'dry run saves nothing');

  const result = (
    await call('editField', {
      ...target,
      revision,
      edits: [
        { op: 'replace', blockId: 'a', markdown: 'Alpha **two**' },
        { op: 'insert', after: 'a', blocks: [{ type: 'delimiter', data: {} }] },
      ],
    })
  ).structuredContent;
  assert.equal(result.saved, true);
  assert.equal(result.version, 4);
  assert.deepEqual(result.counts, { replaced: 1, inserted: 1, deleted: 0, blocks: 3 });
  assert.equal(state.versions[0].options.trigger, 'agent');
  assert.deepEqual(state.versions[0].stored, before, 'the version holds the content before the edit');
  const [update] = state.updates;
  assert.equal(update.opts.locale, 'en');
  assert.equal(update.opts.data.updatedBy, 7);
  assert.equal(update.opts.data.publishedAt, undefined);
  assert.equal(state.value.blocks[0].id, 'a');
  assert.equal(state.value.blocks[0].data.text, 'Alpha <b>two</b>');
  assert.equal(state.value.blocks[1].type, 'delimiter');
  assert.equal(result.revision, revisionOf(state.value));
  const audit = state.audits.find((entry) => entry.event === 'agent.edit');
  assert.deepEqual(audit.counts, { replaced: 1, inserted: 1, deleted: 0, blocks: 3 });
  assert.equal(state.leases.size, 0, 'the lease is released');

  const again = await call('editField', { ...target, revision, edits: [{ op: 'delete', blockId: 'a' }] });
  assert.match(again.content[0].text, /^REVISION_MISMATCH/);
});

test('mex_edit_field refuses without rights, while someone edits, over the rate limit and on invalid content', async () => {
  const noWrite = fakeStrapi();
  const revision = revisionOf(doc([para('a', 'Alpha'), para('b', 'Beta')]));
  const edit = { ...target, revision, edits: [{ op: 'delete', blockId: 'b' }] };
  assert.match((await noWrite.call('editField', edit)).content[0].text, /^FORBIDDEN/);
  assert.match(
    (await fakeStrapi({ actions: WRITER, canUpdate: false }).call('editField', edit)).content[0].text,
    /^FORBIDDEN/
  );
  const fieldDenied = fakeStrapi({ actions: WRITER, fieldUpdatable: false });
  assert.match((await fieldDenied.call('editField', edit)).content[0].text, /^FORBIDDEN/);
  assert.equal(fieldDenied.state.updates.length, 0);
  assert.match(
    (await fakeStrapi({ actions: WRITER, owner: null }).call('editField', edit)).content[0].text,
    /^FORBIDDEN/
  );
  const open = fakeStrapi({ actions: WRITER, editing: true });
  assert.match((await open.call('editField', edit)).content[0].text, /^ENTRY_OPEN/);
  assert.equal(open.state.updates.length, 0);
  assert.equal(open.state.versions.length, 0);
  const limited = fakeStrapi({ actions: WRITER, writesPerMinute: 1 });
  await limited.call('editField', { ...edit, dryRun: true });
  assert.match((await limited.call('editField', edit)).content[0].text, /^RATE_LIMITED/);
  const missing = fakeStrapi({ actions: WRITER });
  const unknown = await missing.call('editField', {
    ...target,
    revision,
    edits: [{ op: 'delete', blockId: 'zz' }],
  });
  assert.match(unknown.content[0].text, /^BLOCK_NOT_FOUND: .*"index":0/);
  const both = await missing.call('editField', {
    ...target,
    revision,
    edits: [{ op: 'insert', markdown: 'x', blocks: [{ type: 'paragraph', data: { text: 'y' } }] }],
  });
  assert.match(both.content[0].text, /^BOTH_CONTENTS/);
  const empty = await missing.call('editField', { ...target, revision, edits: [{ op: 'insert' }] });
  assert.match(empty.content[0].text, /^EMPTY_CONTENT/);
});

test('mex_edit_field reports preset violations of the new blocks and saves nothing', async () => {
  const fake = fakeStrapi({ actions: WRITER });
  const contentType = fake.strapi.contentType(UID);
  contentType.attributes.body.options = { preset: 'minimal' };
  const revision = revisionOf(fake.state.value);
  const result = (
    await fake.call('editField', {
      ...target,
      revision,
      edits: [{ op: 'insert', blocks: [{ type: 'table', data: { content: [['a']] } }] }],
    })
  ).structuredContent;
  assert.equal(result.saved, false);
  assert.ok(result.issues.some((item) => item.code === 'BLOCK_NOT_ALLOWED'));
  assert.equal(fake.state.updates.length, 0);
});

test('error texts never contain input', async () => {
  const fake = fakeStrapi({ actions: WRITER });
  const result = await fake.call('editField', {
    ...target,
    revision: 'r00000000000000',
    edits: [{ op: 'insert', markdown: SECRET }],
  });
  assert.ok(!result.content[0].text.includes(SECRET));
});

test('mex_edit_field saves no version when the Content Manager refuses the write', async () => {
  const fake = fakeStrapi({ actions: WRITER, fieldUpdatable: false });
  const revision = revisionOf(fake.state.value);
  const result = await fake.call('editField', {
    ...target,
    revision,
    edits: [{ op: 'delete', blockId: 'b' }],
  });
  assert.match(result.content[0].text, /^FORBIDDEN/);
  assert.equal(fake.state.versions.length, 0);
  assert.equal(fake.state.updates.length, 0);
});
