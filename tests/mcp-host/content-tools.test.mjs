// MCP content tools (2.17) end to end on a real Strapi: boots the installed @strapi/strapi with the
// built plugin (tests/mcp-host/host.mjs: SQLite, random secrets, loopback only), creates admin
// tokens with different permissions through the admin API and calls every tool with the official
// MCP client (@modelcontextprotocol/client, Streamable HTTP) against Strapi's /mcp endpoint, the
// way an AI client does. Covers the permission-denied paths, the write guards (revision, open
// entry, rate limit, field rules) and that writes reach the draft only. CI job `mcp-host`.
// Needs `npm run build` and a built better-sqlite3 (`npm rebuild better-sqlite3`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { startHost, apiClient, registerAdmin } from './host.mjs';

const require = createRequire(import.meta.url);
const strapiVersion = require('@strapi/strapi/package.json').version;

const UID = 'api::article.article';
const SECRET = 'Synthetic secret sentence';
const READ_TOOLS = [
  'mex_from_html',
  'mex_from_markdown',
  'mex_list_fields',
  'mex_read_field',
  'mex_render',
  'mex_suggest_edits',
  'mex_validate',
];
const P = (action, subject = null, properties = {}) => ({ action, subject, properties, conditions: [] });
const MCP_USE = P('plugin::magic-editor-x.mcp.use');
const MCP_WRITE = P('plugin::magic-editor-x.mcp.write');
const SUGGEST = P('plugin::magic-editor-x.suggestions.create');
const CM_READ = P('plugin::content-manager.explorer.read', UID);
const CM_UPDATE = P('plugin::content-manager.explorer.update', UID);

const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const value = (...blocks) => ({ time: 1, version: '2.31.7', blocks });

let host;
let api;
let adminJwt;
const keys = {};
let runId = 0;

/**
 * Creates an admin token owned by the Super Admin with the given permissions.
 * @param {string} name - Name.
 * @param {Array<object>} permissions - Admin permissions.
 * @returns {Promise<string>} Access key.
 */
const adminToken = async (name, permissions) => {
  runId += 1;
  const response = await api('POST', '/admin/admin-tokens', {
    token: adminJwt,
    body: {
      name: `mex-${name}-${runId}`,
      description: 'mcp-host test',
      lifespan: null,
      adminPermissions: permissions,
    },
  });
  assert.equal(response.status, 201, JSON.stringify(response.body).slice(0, 300));
  return response.body.data.accessKey;
};

/**
 * Connects the official MCP client with a bearer token.
 * @param {string|null} key - Admin token (null: none).
 * @returns {Promise<Client>} Connected client.
 */
const connect = async (key) => {
  const client = new Client({ name: 'mex-mcp-host-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${host.baseUrl}/mcp`), {
    requestInit: key ? { headers: { Authorization: `Bearer ${key}` } } : {},
  });
  await client.connect(transport);
  return client;
};

const clients = new Map();
/**
 * Cached client per token.
 * @param {string} key - Token.
 * @returns {Promise<Client>} Client.
 */
const clientFor = async (key) => {
  if (!clients.has(key)) clients.set(key, await connect(key));
  return clients.get(key);
};

/**
 * Calls a tool and returns the result (tool errors are results with `isError`).
 * @param {string} key - Token.
 * @param {string} name - Tool name.
 * @param {object} args - Arguments.
 * @returns {Promise<object>} Result.
 */
const call = async (key, name, args) => (await clientFor(key)).callTool({ name, arguments: args });

/**
 * The error code of a failed tool result.
 * @param {object} result - Tool result.
 * @returns {string} Code (`NOT_FOUND`, ...).
 */
const codeOf = (result) => {
  assert.equal(result.isError, true, `expected a tool error, got ${JSON.stringify(result).slice(0, 300)}`);
  return String(result.content[0].text).split(':')[0];
};

/**
 * Creates an article draft with the Document Service (synthetic content).
 * @param {object} data - Fields.
 * @returns {Promise<string>} documentId.
 */
const createArticle = async (data) =>
  (await host.app.documents(UID).create({ data: { title: 'Synthetic', ...data } })).documentId;

/**
 * Reads the draft (or published) version with every component populated.
 * @param {string} documentId - Document.
 * @param {'draft'|'published'} [status='draft'] - Version.
 * @returns {Promise<object|null>} Document.
 */
const readArticle = (documentId, status = 'draft') =>
  host.app.documents(UID).findOne({
    documentId,
    status,
    populate: {
      box: true,
      sections: { populate: { items: true } },
      zone: { on: { 'blocks.note': true, 'blocks.quote': true } },
    },
  });

test.before(async () => {
  host = await startHost();
  api = apiClient(host.baseUrl);
  adminJwt = await registerAdmin(api);
  keys.reader = await adminToken('reader', [MCP_USE, CM_READ]);
  keys.suggester = await adminToken('suggester', [MCP_USE, SUGGEST, CM_READ]);
  keys.writer = await adminToken('writer', [MCP_USE, MCP_WRITE, SUGGEST, CM_READ, CM_UPDATE]);
  keys.writerReadOnly = await adminToken('writer-read-only', [MCP_USE, MCP_WRITE, CM_READ]);
  keys.noCm = await adminToken('no-cm', [MCP_USE, MCP_WRITE, SUGGEST]);
  keys.cmOnly = await adminToken('cm-only', [CM_READ]);
  keys.fieldLimited = await adminToken('field-limited', [
    MCP_USE,
    MCP_WRITE,
    P('plugin::content-manager.explorer.read', UID, { fields: ['title', 'body'] }),
    P('plugin::content-manager.explorer.update', UID, { fields: ['title', 'body'] }),
  ]);
  const contentApi = await api('POST', '/admin/api-tokens', {
    token: adminJwt,
    body: { name: 'mex-content-api', type: 'full-access', lifespan: null, description: 'mcp-host test' },
  });
  assert.equal(contentApi.status, 201);
  keys.contentApi = contentApi.body.data.accessKey;
});

test.after(async () => {
  for (const client of clients.values()) await client.close().catch(() => {});
  if (host) await host.destroy();
});

test(`Strapi ${strapiVersion}: no token, an invalid token and a Content API token are refused`, async () => {
  for (const key of [null, 'not-a-token', keys.contentApi]) {
    await assert.rejects(
      connect(key),
      (error) => error.status === 401 || /401|Authentication/.test(error.message)
    );
  }
});

test('tools are listed by permission: mcp.use, mcp.write, neither', async () => {
  const names = async (key) => (await (await clientFor(key)).listTools()).tools.map((tool) => tool.name);
  const reader = (await names(keys.reader)).filter((name) => name.startsWith('mex_')).sort();
  assert.deepEqual(reader, READ_TOOLS);
  assert.ok((await names(keys.writer)).includes('mex_edit_field'));
  const cmOnly = await names(keys.cmOnly);
  assert.ok(cmOnly.length > 0, 'the Content Manager tools of the token are listed');
  assert.ok(cmOnly.every((name) => !name.startsWith('mex_')));
  await assert.rejects((await clientFor(keys.cmOnly)).callTool({ name: 'mex_list_fields', arguments: {} }));
  await assert.rejects(
    (await clientFor(keys.reader)).callTool({
      name: 'mex_edit_field',
      arguments: { uid: UID, documentId: 'x', field: 'body', revision: 'r00000000000000', edits: [] },
    })
  );
});

test('mex_list_fields lists the readable fields and the token rights', async () => {
  const result = (await call(keys.writer, 'mex_list_fields', {})).structuredContent;
  const article = result.types.find((type) => type.uid === UID);
  assert.deepEqual(
    article.fields.map((field) => field.name),
    ['body', 'summary']
  );
  assert.equal(article.fields[1].preset.name, 'minimal');
  assert.equal(result.canWrite, true);
  assert.equal(result.canSuggest, true);
  const reader = (await call(keys.reader, 'mex_list_fields', {})).structuredContent;
  assert.equal(reader.canWrite, false);
  assert.equal(reader.canSuggest, false);
  const limited = (await call(keys.fieldLimited, 'mex_list_fields', {})).structuredContent;
  assert.deepEqual(
    limited.types[0].fields.map((field) => field.name),
    ['body']
  );
  assert.deepEqual((await call(keys.noCm, 'mex_list_fields', {})).structuredContent.types, []);
});

test('mex_read_field reads every format; denied and missing entries both answer NOT_FOUND', async () => {
  const documentId = await createArticle({
    body: value(para('a', `${SECRET} one`), { id: 'h', type: 'header', data: { text: 'Head', level: 2 } }),
  });
  const target = { uid: UID, documentId, field: 'body' };
  const blocks = (await call(keys.reader, 'mex_read_field', target)).structuredContent;
  assert.equal(blocks.status, 'draft');
  assert.match(blocks.revision, /^r[a-f0-9]{14}$/);
  assert.deepEqual(
    blocks.content.map((block) => [block.id, block.type]),
    [
      ['a', 'paragraph'],
      ['h', 'header'],
    ]
  );
  assert.equal(blocks.canEdit, false);
  const markdown = (await call(keys.reader, 'mex_read_field', { ...target, format: 'markdown' }))
    .structuredContent;
  assert.equal(markdown.content, `${SECRET} one\n\n## Head`);
  const digest = (await call(keys.reader, 'mex_read_field', { ...target, format: 'digest' }))
    .structuredContent;
  assert.equal(digest.content.outline[0].text, 'Head');
  assert.equal((await call(keys.writer, 'mex_read_field', target)).structuredContent.canEdit, true);

  const missing = await call(keys.reader, 'mex_read_field', { ...target, documentId: 'doesnotexist0000' });
  const denied = await call(keys.noCm, 'mex_read_field', target);
  const hidden = await call(keys.fieldLimited, 'mex_read_field', { ...target, field: 'summary' });
  for (const result of [missing, denied, hidden]) assert.equal(codeOf(result), 'NOT_FOUND');
  assert.equal(missing.content[0].text, denied.content[0].text, 'denied and missing look the same');
  assert.ok(!JSON.stringify(denied).includes(SECRET));
});

test('mex_suggest_edits stores agent suggestions and changes nothing in the entry', async () => {
  const documentId = await createArticle({ body: value(para('a', 'Alpha'), para('b', 'Beta')) });
  const target = { uid: UID, documentId, field: 'body' };
  const { revision } = (await call(keys.suggester, 'mex_read_field', target)).structuredContent;
  assert.equal(
    codeOf(
      await call(keys.reader, 'mex_suggest_edits', { ...target, edits: [{ op: 'delete', blockId: 'b' }] })
    ),
    'FORBIDDEN'
  );
  const result = await call(keys.suggester, 'mex_suggest_edits', {
    ...target,
    revision,
    note: 'Shorter',
    edits: [
      { op: 'replace', blockId: 'a', markdown: 'Alpha **new** <script>alert(1)</script>' },
      { op: 'delete', blockId: 'b' },
    ],
  });
  assert.equal(result.isError, undefined, JSON.stringify(result));
  assert.deepEqual(
    result.structuredContent.suggestions.map((item) => [item.op, item.blockId]),
    [
      ['update', 'a'],
      ['delete', 'b'],
    ]
  );
  const rows = await host.app.db
    .query('plugin::magic-editor-x.suggestion')
    .findMany({ where: { entryId: documentId } });
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.origin === 'agent:mcp' && row.status === 'open'));
  assert.doesNotMatch(JSON.stringify(rows), /<script/);
  const draft = await readArticle(documentId);
  assert.deepEqual(
    draft.body.blocks.map((block) => block.data.text),
    ['Alpha', 'Beta']
  );
  assert.equal(
    codeOf(
      await call(keys.suggester, 'mex_suggest_edits', {
        ...target,
        revision: 'r00000000000000',
        edits: [{ op: 'delete', blockId: 'a' }],
      })
    ),
    'REVISION_MISMATCH'
  );
});

test('mex_edit_field writes the draft only, after a version, and reports the new revision', async () => {
  const documentId = await createArticle({ body: value(para('a', 'Alpha'), para('b', 'Beta')) });
  await host.app.documents(UID).publish({ documentId });
  const target = { uid: UID, documentId, field: 'body' };
  const { revision } = (await call(keys.writer, 'mex_read_field', target)).structuredContent;
  const preview = await call(keys.writer, 'mex_edit_field', {
    ...target,
    revision,
    dryRun: true,
    edits: [{ op: 'insert', markdown: 'Gamma' }],
  });
  assert.equal(preview.structuredContent.saved, false);
  assert.equal(preview.structuredContent.markdown, 'Alpha\n\nBeta\n\nGamma');
  const saved = await call(keys.writer, 'mex_edit_field', {
    ...target,
    revision,
    edits: [
      { op: 'replace', blockId: 'a', markdown: 'Alpha **two**' },
      { op: 'insert', after: 'a', markdown: '## Added' },
    ],
  });
  assert.equal(saved.isError, undefined, JSON.stringify(saved));
  assert.equal(saved.structuredContent.saved, true);
  assert.notEqual(saved.structuredContent.revision, revision);
  assert.equal(typeof saved.structuredContent.version, 'number');
  const draft = await readArticle(documentId);
  assert.deepEqual(
    draft.body.blocks.map((block) => [block.id, block.type]),
    [
      ['a', 'paragraph'],
      [draft.body.blocks[1].id, 'header'],
      ['b', 'paragraph'],
    ]
  );
  assert.equal(draft.body.blocks[0].data.text, 'Alpha <b>two</b>');
  const published = await readArticle(documentId, 'published');
  assert.deepEqual(
    published.body.blocks.map((block) => block.data.text),
    ['Alpha', 'Beta'],
    'the published version is untouched'
  );
  const versions = await host.app
    .plugin('magic-editor-x')
    .service('history')
    .list({ uid: UID, documentId, locale: null, field: 'body' });
  assert.ok(versions.some((version) => version.trigger === 'agent'));
  assert.equal(
    codeOf(
      await call(keys.writer, 'mex_edit_field', {
        ...target,
        revision,
        edits: [{ op: 'delete', blockId: 'b' }],
      })
    ),
    'REVISION_MISMATCH'
  );
});

test('mex_edit_field guards: rights, open entry, field rules, rate limit, bounded input', async () => {
  const documentId = await createArticle({
    body: value(para('a', 'Alpha'), para('b', 'Beta')),
    summary: value(para('s', 'Short')),
  });
  const target = { uid: UID, documentId, field: 'body' };
  const { revision } = (await call(keys.writer, 'mex_read_field', target)).structuredContent;
  const edit = { ...target, revision, edits: [{ op: 'delete', blockId: 'b' }] };
  assert.equal(codeOf(await call(keys.writerReadOnly, 'mex_edit_field', edit)), 'FORBIDDEN');
  assert.equal(codeOf(await call(keys.noCm, 'mex_edit_field', edit)), 'NOT_FOUND');

  // Someone has the entry open (entry heartbeat younger than 30 s): no direct write.
  const store = host.app.plugin('magic-editor-x').service('store');
  const presence = {
    id: `p-${documentId}`,
    room: `${UID}|${documentId}|-|@entry`,
    userId: 1,
    name: 'Ed',
    color: '#000000',
    canEdit: true,
  };
  await store.upsertPresence(presence);
  assert.equal(codeOf(await call(keys.writer, 'mex_edit_field', edit)), 'ENTRY_OPEN');
  await store.removePresence(presence.id);

  // The field preset (minimal: paragraphs and lists) refuses a table; nothing is saved.
  const summary = (await call(keys.writer, 'mex_read_field', { ...target, field: 'summary' }))
    .structuredContent;
  const refused = await call(keys.writer, 'mex_edit_field', {
    ...target,
    field: 'summary',
    revision: summary.revision,
    edits: [{ op: 'insert', blocks: [{ type: 'table', data: { content: [['a']] } }] }],
  });
  assert.equal(refused.structuredContent.saved, false);
  assert.ok(refused.structuredContent.issues.some((item) => item.code === 'BLOCK_NOT_ALLOWED'));

  // Bounded input: more than 50 operations is refused before the handler.
  const tooMany = await call(keys.writer, 'mex_edit_field', {
    ...target,
    revision,
    edits: Array.from({ length: 51 }, () => ({ op: 'delete', blockId: 'b' })),
  });
  assert.equal(tooMany.isError, true);

  // Rate limit per token owner (mcp.writesPerMinute; dry runs count).
  host.app.config.set('plugin::magic-editor-x.mcp.writesPerMinute', 1);
  try {
    const limited = [];
    for (let i = 0; i < 3; i += 1)
      limited.push(await call(keys.writer, 'mex_edit_field', { ...edit, dryRun: true }));
    assert.ok(limited.some((result) => result.isError && codeOf(result) === 'RATE_LIMITED'));
  } finally {
    host.app.config.set('plugin::magic-editor-x.mcp.writesPerMinute', 1000);
  }
  const draft = await readArticle(documentId);
  assert.equal(draft.body.blocks.length, 2, 'nothing was written');
  assert.equal(draft.summary.blocks.length, 1);
});
