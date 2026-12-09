'use strict';

/**
 * MCP tools that read and change Magic Editor X fields of entries (2.17):
 * `mex_list_fields`, `mex_read_field`, `mex_suggest_edits` and
 * `mex_edit_field`. Registered with Strapi's MCP server in `server/src/mcp.js`.
 *
 * Security model (see AGENTS.md "MCP tools for AI clients"):
 * - Strapi authenticates `/mcp` with an admin token; the handler context
 *   carries the token's ability (`userAbility`, a subset of its owner's) and
 *   the owner (`user`, id only). Every tool checks the Content Manager
 *   permissions of that ability on the type, the document (with conditions),
 *   the locale and the field (`services/access.js` `checkField`), exactly as
 *   the editor's own routes do; denied and missing answer `NOT_FOUND`.
 * - Reading needs `mcp.use`. Suggesting needs `mcp.use` + `suggestions.create`
 *   (suggestions are reviewed by an editor before anything changes). Writing
 *   needs `mcp.write` + Content Manager update on the document, locale and
 *   field, a matching `revision`, and nobody editing the entry right now.
 * - Writes go to the draft through the Content Manager's document manager and
 *   permission checker (field-level input sanitising, `updatedBy`), so the
 *   Document Service middleware cleans and checks them like any save, and the
 *   audit trail records them. Nothing is published. A version "Before agent
 *   edit" (trigger `agent`) is stored first, so editors can restore it.
 * - Bounded input (strict zod), per-admin rate limit for suggest and edit,
 *   fixed error texts (never input or internal details), no content in logs.
 * - 2.19: fields inside components and dynamic zones are addressed by their
 *   path (`seo.body`, `sections.0.body`, `zone.2.body`) and, inside repeatable
 *   components and dynamic zones, optionally by their `fieldKey` (stable when
 *   entries move). Writes send only the ids of the component entries along the
 *   path and the new value (Strapi updates component rows partially), after the
 *   Content Manager's input sanitiser kept every key of that patch.
 * - Markdown is converted in the MCP worker thread with a time limit.
 */

const { randomBytes } = require('node:crypto');
const { z } = require('zod');
const { setCreatorFields } = require('@strapi/utils');
const { ACTIONS } = require('../permissions');
const { isEditorAttribute, resolveEditorField } = require('./editor-fields');
const { pathQuery, collectAt } = require('./field-identity');
const { recordAudit } = require('./audit-record');
const { createRateLimiter } = require('./rate-limit');
const { normalizeEditorDataSafe } = require('../../../shared/editor-data.mjs');
const { FIELD_KEY_PATTERN, isValidFieldKey } = require('../../../shared/field-identity.mjs');
const { resolveFieldPreset, PRESET_NAMES } = require('../../../shared/presets.mjs');
const { describePreset } = require('../../../shared/preset-schema.mjs');
const { renderMarkdown, renderDigest } = require('../../../shared/render/index.mjs');
const { renderMath } = require('../../../shared/math/index.mjs');
const { markAiChange } = require('../../../shared/provenance.mjs');
const { provenanceSettings } = require('./provenance');
const {
  MAX_SUGGESTIONS_PER_REQUEST,
  MAX_SUGGESTION_NOTE_LENGTH,
} = require('../../../shared/suggestions.mjs');
const {
  AGENT_EDIT_LIMITS,
  AgentEditError,
  applyEdits,
  editsToSuggestions,
  revisionOf,
} = require('../../../shared/agent-edits.mjs');

/** Origin of suggestions made through MCP (stored in `magic_editor_suggestions.origin`). */
const AGENT_ORIGIN = 'agent:mcp';
/** Most content types listed by `mex_list_fields`. */
const MAX_TYPES = 200;
/** Most field paths per type and field entries of one document listed by `mex_list_fields`. */
const MAX_PATHS = 200;
/** Deepest component nesting walked (Strapi's own limit for components is lower in practice). */
const MAX_DEPTH = 8;
/** Presence rows younger than this count as "someone is editing" (entry heartbeats are 15 s). */
const PRESENCE_FRESH_MS = 30000;
/** Validation codes about the whole value, reported whatever blocks an edit touched. */
const DOCUMENT_ISSUES = new Set([
  'TOO_MANY_BLOCKS',
  'PRESET_TOO_MANY_BLOCKS',
  'TOO_MANY_CHARACTERS',
  'TOO_LARGE',
  'TOO_DEEP',
]);
/** Default per-admin limit of suggest and edit calls per minute (`mcp.writesPerMinute`). */
const DEFAULT_WRITES_PER_MINUTE = 30;

const UID = z
  .string()
  .regex(/^api::[a-z0-9-]{1,60}\.[a-z0-9-]{1,60}$/)
  .describe('Content type uid, e.g. "api::article.article" (see mex_list_fields).');
const DOCUMENT_ID = z
  .string()
  .regex(/^[a-z0-9]{1,64}$/)
  .describe('documentId of the entry.');
const FIELD = z
  .string()
  .max(200)
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,79}(\.(\d{1,4}|[A-Za-z_][A-Za-z0-9_]{0,79})){0,8}$/)
  .describe(
    'Path of a Magic Editor X field: "body" (top level), "seo.body" (single component), "sections.0.body" or "zone.2.body" (repeatable component or dynamic zone entry, 0-based). See mex_list_fields.'
  );
const FIELD_KEY = z
  .string()
  .regex(FIELD_KEY_PATTERN)
  .optional()
  .describe(
    'fieldKey of an entry inside a repeatable component or dynamic zone (from mex_list_fields or mex_read_field). The call fails with FIELD_MOVED when that entry is no longer at the given path.'
  );
const LOCALE = z
  .string()
  .regex(/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/)
  .optional()
  .describe('Locale code for localized types; defaults to the default locale. Ignored otherwise.');
const BLOCK_ID = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const REVISION = z
  .string()
  .regex(/^r[a-f0-9]{14}$/)
  .describe(
    'The revision mex_read_field returned; the call fails with REVISION_MISMATCH when the field changed since.'
  );

/** An Editor.js block written by hand (cleaned and checked on save like any block). */
const blockInput = z
  .looseObject({
    type: z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/),
    data: z.record(z.string(), z.unknown()),
    tunes: z.record(z.string(), z.unknown()).optional(),
  })
  .describe('Editor.js block { type, data, tunes? } (ids are assigned by the tool).');

/** New content of an operation: Markdown (preferred) or Editor.js blocks. */
const contentShape = {
  markdown: z
    .string()
    .min(1)
    .max(AGENT_EDIT_LIMITS.maxMarkdown)
    .optional()
    .describe('New content as Markdown (GitHub flavoured); converted with the field preset.'),
  blocks: z
    .array(blockInput)
    .min(1)
    .max(AGENT_EDIT_LIMITS.maxBlocksPerOperation)
    .optional()
    .describe(
      'New content as Editor.js blocks, for blocks Markdown cannot express. Send markdown or blocks.'
    ),
};

const operation = (withReplaceAll) => {
  const ops = [
    z.strictObject({ op: z.literal('replace'), blockId: BLOCK_ID, ...contentShape }),
    z.strictObject({
      op: z.literal('insert'),
      after: BLOCK_ID.nullable()
        .optional()
        .describe('Insert after this block id; null = at the start; omitted = at the end.'),
      ...contentShape,
    }),
    z.strictObject({ op: z.literal('delete'), blockId: BLOCK_ID }),
  ];
  if (withReplaceAll) ops.push(z.strictObject({ op: z.literal('replaceAll'), ...contentShape }));
  return z.discriminatedUnion('op', ops);
};

const targetShape = { uid: UID, documentId: DOCUMENT_ID, field: FIELD, fieldKey: FIELD_KEY, locale: LOCALE };

const INPUT_SCHEMAS = Object.freeze({
  listFields: z.strictObject({
    uid: UID.optional().describe('Only this content type.'),
    documentId: DOCUMENT_ID.optional().describe(
      'With uid: also list the fields of this entry (draft) with their exact paths, fieldKey and block count, including every entry of repeatable components and dynamic zones.'
    ),
    locale: LOCALE,
  }),
  readField: z.strictObject({
    ...targetShape,
    status: z
      .enum(['draft', 'published'])
      .optional()
      .describe('Version to read for Draft & Publish types (default draft, the version edits change).'),
    format: z
      .enum(['blocks', 'markdown', 'digest', 'json'])
      .optional()
      .describe(
        'blocks (default): every top-level block with its id, type and Markdown, for editing by block id. markdown: the whole field. digest: outline, stats, links, media. json: the stored Editor.js value.'
      ),
  }),
  suggestEdits: z.strictObject({
    ...targetShape,
    revision: REVISION.optional(),
    note: z.string().max(MAX_SUGGESTION_NOTE_LENGTH).optional().describe('Note shown to the reviewer.'),
    edits: z.array(operation(false)).min(1).max(AGENT_EDIT_LIMITS.maxOperations),
  }),
  editField: z.strictObject({
    ...targetShape,
    revision: REVISION,
    edits: z.array(operation(true)).min(1).max(AGENT_EDIT_LIMITS.maxOperations),
    dryRun: z.boolean().optional().describe('Check and preview only; nothing is saved.'),
  }),
});

const presetSummary = z.object({
  name: z.string(),
  blocks: z.array(z.string()).nullable(),
  headingLevels: z.array(z.number()),
  maxBlocks: z.number().nullable(),
  maxCharacters: z.number().nullable(),
  requireAlt: z.boolean(),
  linkTargets: z.string(),
});

const issue = z.object({ code: z.string(), message: z.string(), blockId: z.string().nullable().optional() });

const OUTPUT_SCHEMAS = Object.freeze({
  listFields: z.object({
    types: z.array(
      z.object({
        uid: z.string(),
        displayName: z.string(),
        kind: z.string(),
        localized: z.boolean(),
        draftAndPublish: z.boolean(),
        fields: z.array(z.object({ name: z.string(), preset: presetSummary, canUpdate: z.boolean() })),
        componentFields: z.number(),
        componentPaths: z.array(
          z.object({
            path: z.string(),
            component: z.string(),
            repeatable: z.boolean(),
            preset: presetSummary,
            canUpdate: z.boolean(),
          })
        ),
      })
    ),
    document: z
      .object({
        uid: z.string(),
        documentId: z.string(),
        locale: z.string().nullable(),
        canUpdate: z.boolean(),
        fields: z.array(
          z.object({
            field: z.string(),
            fieldKey: z.string().nullable(),
            component: z.string().nullable(),
            blocks: z.number(),
          })
        ),
      })
      .optional(),
    canSuggest: z.boolean(),
    canWrite: z.boolean(),
  }),
  readField: z.object({
    uid: z.string(),
    documentId: z.string(),
    field: z.string(),
    fieldKey: z.string().nullable(),
    locale: z.string().nullable(),
    status: z.enum(['draft', 'published']),
    revision: z.string(),
    format: z.string(),
    content: z.unknown(),
    preset: presetSummary,
    canSuggest: z.boolean(),
    canEdit: z.boolean(),
  }),
  suggestEdits: z.object({
    created: z.number(),
    updated: z.number(),
    suggestions: z.array(z.object({ id: z.string(), op: z.string(), blockId: z.string() })),
    notes: z.array(z.string()),
  }),
  editField: z.object({
    saved: z.boolean(),
    dryRun: z.boolean(),
    revision: z.string(),
    counts: z.object({ replaced: z.number(), inserted: z.number(), deleted: z.number(), blocks: z.number() }),
    issues: z.array(issue),
    markdown: z.string(),
    version: z.number().nullable(),
    notes: z.array(z.string()),
  }),
});

const MESSAGES = Object.freeze({
  NOT_FOUND: 'The entry, locale or field does not exist or this token may not read it.',
  FIELD_KEY_REQUIRED:
    'This component entry has no field identity yet. Save the entry once in the admin, then try again.',
  FIELD_MOVED: 'The entry with this fieldKey is now at another path (see field); read it there.',
  UID_REQUIRED: 'documentId needs uid.',
  FORBIDDEN: 'This token may not do this (needs the plugin action and Content Manager update on the field).',
  SUGGESTIONS_OFF: 'Suggestions are turned off on this server.',
  REVISION_MISMATCH: 'The field changed since it was read. Read it again and repeat the edit.',
  ENTRY_OPEN: 'Someone is editing this entry right now. Use mex_suggest_edits instead, or try again later.',
  RATE_LIMITED: 'Too many changes in a short time. Try again in a minute.',
  INVALID_CONTENT: 'The new content breaks the rules of the field; see issues.',
  CONVERSION_FAILED: 'The Markdown could not be converted.',
  NO_EDITS: 'No operation was given.',
  TOO_MANY_EDITS: 'Too many operations in one call.',
  TOO_MANY_SUGGESTIONS: `One call can create at most ${MAX_SUGGESTIONS_PER_REQUEST} suggestions.`,
  BLOCK_NOT_FOUND: 'A block id of an operation does not exist in the field (read it again).',
  DUPLICATE_TARGET: 'A block is replaced or deleted twice.',
  INVALID_BLOCK_ID: 'A block id has an invalid format.',
  EMPTY_CONTENT: 'An operation needs markdown or blocks.',
  BOTH_CONTENTS: 'Send markdown or blocks, not both.',
  TOO_MANY_BLOCKS: 'An operation produces too many blocks.',
  REPLACE_ALL_ALONE: 'replaceAll must be the only operation.',
  REPLACE_ALL_NOT_ALLOWED: 'replaceAll is not available here.',
  UNKNOWN_OP: 'Unknown operation.',
  BUSY: 'The field is being changed by another call. Try again.',
  SAVE_FAILED: 'The change could not be saved.',
  INTERNAL: 'The request could not be handled.',
});

/**
 * Tool result with text and structured content.
 * @param {object} structured - Structured content.
 * @returns {{ content: Array<{ type: 'text', text: string }>, structuredContent: object }} Result.
 */
const ok = (structured) => ({
  content: [{ type: 'text', text: JSON.stringify(structured) }],
  structuredContent: structured,
});

/**
 * Error result with a fixed text.
 * @param {string} code - Error code.
 * @param {object} [details] - Safe details (operation index, block id, issue codes).
 * @returns {{ content: Array<{ type: 'text', text: string }>, isError: true }} Result.
 */
const fail = (code, details) => ({
  content: [
    {
      type: 'text',
      text: `${code}: ${MESSAGES[code] || MESSAGES.INTERNAL}${details ? ` ${JSON.stringify(details)}` : ''}`,
    },
  ],
  isError: true,
});

/** Error thrown inside a handler and turned into `fail(code)`. */
class ToolError extends Error {
  /**
   * @param {string} code - Error code.
   * @param {object} [details] - Safe details.
   */
  constructor(code, details) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

/**
 * Field options a conversion passes to the worker (`mex_from_markdown` schema keys only).
 * @param {object} options - Attribute options.
 * @returns {{ preset?: string, fieldOptions: object }} Conversion arguments.
 */
const conversionOptions = (options = {}) => {
  const fieldOptions = {};
  if (typeof options.allowedBlocks === 'string' && options.allowedBlocks.length <= 2000)
    fieldOptions.allowedBlocks = options.allowedBlocks;
  if (typeof options.headingLevels === 'string' && options.headingLevels.length <= 100)
    fieldOptions.headingLevels = options.headingLevels;
  for (const key of ['maxBlocks', 'maxCharacters']) {
    const value = Number(options[key]);
    if (Number.isInteger(value) && value >= 0 && value <= 10000000) fieldOptions[key] = value;
  }
  if (typeof options.requireAlt === 'boolean') fieldOptions.requireAlt = options.requireAlt;
  if (['all', 'internal', 'external', 'none'].includes(options.linkTargets))
    fieldOptions.linkTargets = options.linkTargets;
  const preset = PRESET_NAMES.includes(options.preset) ? options.preset : undefined;
  return { ...(preset ? { preset } : {}), fieldOptions };
};

/**
 * Preset summary for agents.
 * @param {object} options - Attribute options.
 * @returns {object} Summary.
 */
const presetOf = (options) => {
  const summary = describePreset(resolveFieldPreset(options || {}));
  return {
    name: summary.name,
    blocks: summary.blocks,
    headingLevels: summary.headingLevels,
    maxBlocks: summary.maxBlocks,
    maxCharacters: summary.maxCharacters,
    requireAlt: summary.requireAlt,
    linkTargets: summary.linkTargets,
  };
};

/**
 * New block id (10 characters of `[A-Za-z0-9_-]`, like Editor.js' own ids).
 * @returns {string} Id.
 */
const newBlockId = () => randomBytes(8).toString('base64url').slice(0, 10);

/**
 * Creates the handlers.
 * @param {{ strapi: object, runner: { run: Function }, logger?: { warn: Function } }} deps - Strapi, the MCP worker runner and the plugin logger.
 * @returns {{ listFields: Function, readField: Function, suggestEdits: Function, editField: Function }} Handlers `(args, context) => result`.
 */
const createContentHandlers = ({ strapi, runner, logger = { warn: () => {} } }) => {
  const plugin = () => strapi.plugin('magic-editor-x');
  const access = () => plugin().service('access');
  const conf = (key, fallback) => {
    const value = strapi.config.get(`plugin::magic-editor-x.${key}`);
    return value === undefined ? fallback : value;
  };
  const rawHtml = () => conf('rawHtml', 'sanitize') || 'sanitize';
  let fallbackLimiter = null;

  /**
   * Whether the token's ability has a plugin action.
   * @param {object} ability - CASL ability.
   * @param {string} action - Action.
   * @returns {boolean} Result.
   */
  const can = (ability, action) => {
    try {
      return Boolean(ability && ability.can(action));
    } catch {
      return false;
    }
  };

  /**
   * The token owner as an admin user (name for suggestions and the audit trail), or null when gone or inactive.
   * @param {{ id?: number }|undefined} user - Context user.
   * @returns {Promise<object|null>} Admin user.
   */
  const ownerOf = async (user) => {
    if (!user || !Number.isInteger(user.id)) return null;
    const row = await strapi.db.query('admin::user').findOne({
      where: { id: user.id },
      select: ['id', 'firstname', 'lastname', 'username', 'isActive', 'blocked'],
    });
    if (!row || row.isActive === false || row.blocked === true) return null;
    return row;
  };

  /**
   * Per-admin rate limit of suggest and edit calls, shared by all processes when the store works.
   * @param {number} userId - Admin id.
   * @throws {ToolError} `RATE_LIMITED`.
   */
  const limit = async (userId) => {
    const perMinute =
      Number(conf('mcp.writesPerMinute', DEFAULT_WRITES_PER_MINUTE)) || DEFAULT_WRITES_PER_MINUTE;
    let allowed;
    try {
      const { count } = await plugin().service('store').hit(`mcp-write:${userId}`, 60000);
      allowed = count <= perMinute;
    } catch {
      if (!fallbackLimiter) fallbackLimiter = createRateLimiter({ max: perMinute, windowMs: 60000 });
      allowed = fallbackLimiter.hit(`mcp-write:${userId}`).allowed;
    }
    if (!allowed) throw new ToolError('RATE_LIMITED');
  };

  /**
   * Resolves a field the token may read (2.19: also inside components and dynamic zones):
   * type, attribute, access result. With `fieldKey`, the entry with that key must be at `field`.
   * @param {object} context - Handler context (`userAbility`).
   * @param {{ uid: string, documentId: string, field: string, fieldKey?: string, locale?: string }} args - Target.
   * @returns {Promise<{ contentType: object, attribute: object, checked: object, args: object }>} Target.
   * @throws {ToolError} `NOT_FOUND`, or `FIELD_MOVED` with the entry's current path.
   */
  const resolveTarget = async (context, args) => {
    const contentType = strapi.contentType(args.uid);
    if (!contentType) throw new ToolError('NOT_FOUND');
    const resolved = resolveEditorField(strapi, contentType, args.field);
    if (!resolved) throw new ToolError('NOT_FOUND');
    let checked;
    try {
      checked = await access().checkField({
        userAbility: context.userAbility,
        uid: args.uid,
        documentId: args.documentId,
        locale: args.locale || null,
        field: args.field,
        ...(args.fieldKey ? { fieldKey: args.fieldKey } : {}),
      });
    } catch {
      throw new ToolError('NOT_FOUND');
    }
    if (checked.positional) {
      // Inside a repeatable component or dynamic zone the path must name a stored entry.
      const entry = args.fieldKey
        ? checked.entries.find((candidate) => candidate.fieldKey === args.fieldKey)
        : checked.entries.find((candidate) => candidate.path === args.field);
      if (!entry) throw new ToolError('NOT_FOUND');
      if (entry.path !== args.field) throw new ToolError('FIELD_MOVED', { field: entry.path });
    }
    return { contentType, attribute: resolved.attribute, checked, args };
  };

  /**
   * Reads the stored value of a field, top level or inside components (only along its path).
   * Inside a repeatable component or dynamic zone the entry is found by its key when it has one
   * (also in the published version, where entries can sit at other positions), else by position.
   * @param {{ contentType: object, attribute: object, checked: object, args: object }} target - From resolveTarget.
   * @param {'draft'|'published'} status - Version (ignored without Draft & Publish).
   * @returns {Promise<{ exists: boolean, value: object|null, raw: unknown, attribute: object, component: string|null }>}
   *   `exists` is false when the document version or the component entry does not exist; `value` is
   *   normalised (null when empty); `attribute` is the attribute of the component actually stored there.
   */
  const readValue = async ({ contentType, attribute, checked, args }, status) => {
    const dp = contentType.options?.draftAndPublish === true;
    const parts = String(checked.basePath || args.field).split('.');
    const query = pathQuery(strapi, contentType, parts);
    if (!query) return { exists: false, value: null, raw: null, attribute, component: null };
    const row = await strapi.documents(contentType.uid).findOne({
      documentId: args.documentId,
      ...(checked.locale ? { locale: checked.locale } : {}),
      ...(dp ? { status } : {}),
      fields: query.fields.length ? query.fields : ['documentId'],
      ...(Object.keys(query.populate).length ? { populate: query.populate } : {}),
    });
    if (!row) return { exists: false, value: null, raw: null, attribute, component: null };
    const items = collectAt(row, parts);
    const key = checked.positional && isValidFieldKey(checked.fieldKey) ? checked.fieldKey : null;
    const byPath = () => items.find((candidate) => candidate.path === args.field);
    let item = key
      ? items.find((candidate) => {
          const raw = candidate.value;
          return raw && typeof raw === 'object' && raw.fieldKey === key;
        })
      : byPath();
    // An emptied entry (stored null) keeps a remembered key that is not in the value; resolveTarget
    // already matched the key to this path in the draft. In the published version a missing key
    // means the entry does not exist there.
    if (!item && key && status === 'draft') item = byPath();
    if (!item) return { exists: false, value: null, raw: null, attribute, component: null };
    // In a dynamic zone, several components can have a field of the same name with other options.
    const componentUid =
      item.container && typeof item.container.__component === 'string' ? item.container.__component : null;
    const own = componentUid && strapi.components ? strapi.components[componentUid] : null;
    const leaf = parts[parts.length - 1];
    const stored = own && isEditorAttribute(own.attributes?.[leaf]) ? own.attributes[leaf] : attribute;
    return {
      exists: true,
      value: normalizeEditorDataSafe(item.value),
      raw: item.value,
      attribute: stored,
      component: componentUid,
    };
  };

  /**
   * Populate that loads every entry of the components along a field path (all entries of each
   * list, not only those with the field), so a write can name every entry it keeps.
   * @param {object} schema - Content type or component schema.
   * @param {string[]} parts - Base path segments (no indices).
   * @param {number} [depth=0] - Recursion depth.
   * @returns {object|null} Populate object for the first segment's attribute, null at the leaf.
   */
  const writePopulate = (schema, parts, depth = 0) => {
    if (!schema || depth > MAX_DEPTH || parts.length < 2) return null;
    const [name, ...rest] = parts;
    const attribute = schema.attributes && schema.attributes[name];
    if (!attribute) return null;
    if (attribute.type === 'component') {
      const inner = writePopulate(strapi.components[attribute.component], rest, depth + 1);
      return { [name]: inner ? { populate: inner } : true };
    }
    if (attribute.type === 'dynamiczone') {
      const on = {};
      for (const uid of attribute.components || []) {
        const inner = writePopulate(strapi.components[uid], rest, depth + 1);
        on[uid] = inner ? { populate: inner } : true;
      }
      return { [name]: { on } };
    }
    return null;
  };

  /**
   * Builds the smallest update for a field inside components: every entry of each list along the
   * path by id (and `__component` in dynamic zones), so Strapi keeps them unchanged, and the new
   * value at the target. Strapi updates component rows by id and only the attributes sent.
   * @param {object} node - Loaded document or component entry.
   * @param {object} schema - Its schema.
   * @param {string[]} segments - Remaining path segments, with indices.
   * @param {object} next - New field value.
   * @param {number} [depth=0] - Recursion depth.
   * @returns {object} Update data for `node`.
   * @throws {ToolError} `NOT_FOUND` when an entry along the path is missing.
   */
  const buildPatch = (node, schema, segments, next, depth = 0) => {
    if (!node || !schema || depth > MAX_DEPTH) throw new ToolError('NOT_FOUND');
    const [name, ...rest] = segments;
    if (rest.length === 0) return { [name]: next };
    const attribute = schema.attributes && schema.attributes[name];
    const current = node[name];
    const idOf = (entry) => {
      if (!entry || entry.id === undefined || entry.id === null) throw new ToolError('NOT_FOUND');
      return entry.id;
    };
    if (attribute && attribute.type === 'component' && attribute.repeatable !== true) {
      return {
        [name]: {
          id: idOf(current),
          ...buildPatch(current, strapi.components[attribute.component], rest, next, depth + 1),
        },
      };
    }
    if (attribute && (attribute.type === 'component' || attribute.type === 'dynamiczone')) {
      const index = Number(rest[0]);
      if (!Array.isArray(current) || !Number.isInteger(index) || !current[index])
        throw new ToolError('NOT_FOUND');
      const zone = attribute.type === 'dynamiczone';
      return {
        [name]: current.map((entry, at) => {
          const keep = zone ? { __component: entry.__component, id: idOf(entry) } : { id: idOf(entry) };
          if (at !== index) return keep;
          const inner = zone ? strapi.components[entry.__component] : strapi.components[attribute.component];
          return { ...keep, ...buildPatch(entry, inner, rest.slice(1), next, depth + 1) };
        }),
      };
    }
    throw new ToolError('NOT_FOUND');
  };

  /**
   * Whether two JSON-like values are equal (key order ignored).
   * @param {unknown} a - Value.
   * @param {unknown} b - Value.
   * @returns {boolean} Result.
   */
  const sameJson = (a, b) => {
    if (a === b) return true;
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameJson(a[key], b[key]));
  };

  /**
   * Converts the content of every operation to blocks (Markdown in the worker thread).
   * @param {Array<object>} edits - Operations.
   * @param {object} attribute - Field attribute.
   * @returns {Promise<{ edits: Array<object>, notes: string[] }>} Operations with `blocks`.
   * @throws {ToolError} `BOTH_CONTENTS`, `EMPTY_CONTENT`, `CONVERSION_FAILED` (with the worker's code).
   */
  const convertEdits = async (edits, attribute) => {
    const notes = new Set();
    const out = [];
    const options = conversionOptions(attribute.options || {});
    for (const [index, edit] of edits.entries()) {
      if (edit.op === 'delete') {
        out.push(edit);
        continue;
      }
      if (edit.markdown !== undefined && edit.blocks !== undefined)
        throw new ToolError('BOTH_CONTENTS', { index });
      if (edit.markdown === undefined && edit.blocks === undefined) {
        if (edit.op === 'replaceAll') {
          out.push({ ...edit, blocks: [] });
          continue;
        }
        throw new ToolError('EMPTY_CONTENT', { index });
      }
      if (edit.blocks !== undefined) {
        out.push({ ...edit, blocks: edit.blocks.map(({ type, data, tunes }) => ({ type, data, tunes })) });
        continue;
      }
      const result = await runner.run(
        'fromMarkdown',
        { markdown: edit.markdown, ...options, fix: true },
        rawHtml()
      );
      if (!result || result.isError) {
        const text = result && result.content && result.content[0] ? String(result.content[0].text) : '';
        throw new ToolError('CONVERSION_FAILED', { index, reason: text.split(':')[0].slice(0, 40) });
      }
      const { value, notes: converted } = result.structuredContent;
      (converted || []).forEach((note) => notes.add(note));
      const blocks = value && Array.isArray(value.blocks) ? value.blocks : [];
      if (!blocks.length && edit.op !== 'replaceAll') throw new ToolError('EMPTY_CONTENT', { index });
      out.push({ ...edit, blocks: blocks.map(({ type, data, tunes }) => ({ type, data, tunes })) });
    }
    return { edits: out, notes: [...notes].slice(0, 20) };
  };

  /**
   * Whether anyone edits the document locale now (entry heartbeats and live field rooms).
   * @param {string} uid - Type.
   * @param {string} documentId - Document.
   * @param {string|null} locale - Locale.
   * @returns {Promise<boolean>} True when a fresh presence row exists.
   */
  const someoneEditing = async (uid, documentId, locale) => {
    try {
      const rows = await plugin()
        .service('store')
        .listDocumentPresence(`${uid}|${documentId}|${locale || '-'}|`, Date.now() - PRESENCE_FRESH_MS, 1);
      return rows.length > 0;
    } catch (error) {
      logger.warn('MCP edit: presence could not be read', { code: error && error.code });
      // Fail closed: without presence data a direct write could overwrite someone's work.
      return true;
    }
  };

  /**
   * Runs a handler and maps errors to fixed tool errors.
   * @param {Function} run - Handler body.
   * @returns {Function} Guarded handler.
   */
  const guard = (run) => async (args, context) => {
    try {
      return await run(args, context || {});
    } catch (error) {
      if (error instanceof ToolError) return fail(error.code, error.details);
      if (error instanceof AgentEditError) return fail(error.code, error.details);
      if (error && error.name === 'NotFoundError') return fail('NOT_FOUND');
      if (error && error.name === 'ForbiddenError') return fail('FORBIDDEN');
      if (error && error.name === 'RateLimitError') return fail('RATE_LIMITED');
      if (error && error.name === 'ValidationError') {
        const details = error.details && typeof error.details === 'object' ? error.details : {};
        const codes = Array.isArray(details.violations)
          ? details.violations.slice(0, 20).map((violation) => String(violation.code).slice(0, 40))
          : typeof details.code === 'string'
            ? [details.code.slice(0, 40)]
            : undefined;
        return fail('INVALID_CONTENT', codes ? { codes } : undefined);
      }
      logger.warn('MCP content tool failed', { name: error && error.name, code: error && error.code });
      return fail('INTERNAL');
    }
  };

  /**
   * Magic Editor X fields inside components and dynamic zones of a schema (2.19), as path
   * patterns with `{index}` for list positions.
   * @param {object} schema - Content type or component schema.
   * @param {object} [at] - Walk state (path prefix, permission path, zone, repeatable, component uid, depth).
   * @returns {Array<{ path: string, basePath: string, permissionField: string, component: string, repeatable: boolean, attribute: object }>} Paths.
   */
  const editorPaths = (
    schema,
    at = { prefix: '', permission: '', inZone: false, repeatable: false, component: null, depth: 0 }
  ) => {
    const out = [];
    if (!schema || at.depth > MAX_DEPTH) return out;
    for (const [name, attribute] of Object.entries(schema.attributes || {})) {
      if (!attribute) continue;
      const path = at.prefix ? `${at.prefix}.${name}` : name;
      // Field permissions name component fields by path; inside a dynamic zone only the zone counts.
      const permission = at.inZone ? at.permission : at.permission ? `${at.permission}.${name}` : name;
      if (isEditorAttribute(attribute)) {
        if (at.prefix)
          out.push({
            path,
            basePath: path.replace(/\.\{index\}/g, ''),
            permissionField: permission,
            component: at.component,
            repeatable: at.repeatable,
            attribute,
          });
      } else if (attribute.type === 'component') {
        const repeatable = attribute.repeatable === true;
        out.push(
          ...editorPaths(strapi.components && strapi.components[attribute.component], {
            prefix: repeatable ? `${path}.{index}` : path,
            permission,
            inZone: at.inZone,
            repeatable: at.repeatable || repeatable,
            component: attribute.component,
            depth: at.depth + 1,
          })
        );
      } else if (attribute.type === 'dynamiczone') {
        for (const uid of attribute.components || [])
          out.push(
            ...editorPaths(strapi.components && strapi.components[uid], {
              prefix: `${path}.{index}`,
              permission,
              inZone: true,
              repeatable: true,
              component: uid,
              depth: at.depth + 1,
            })
          );
      }
    }
    return out;
  };

  /**
   * Every Magic Editor X field of one entry's draft the checker may read, with exact paths.
   * @param {object} contentType - Schema.
   * @param {{ documentId: string }} args - Target.
   * @param {{ locale: string|null, checker: object }} checked - From `access.checkDocument`.
   * @param {Array<{ name: string }>} topLevel - Readable top-level fields.
   * @returns {Promise<Array<{ field: string, fieldKey: string|null, component: string|null, blocks: number }>>} Fields.
   */
  const documentFields = async (contentType, args, checked, topLevel) => {
    const paths = editorPaths(contentType).filter(
      (entry) => !checked.checker.cannot.read(null, entry.permissionField)
    );
    // Component of each base path; null when several dynamic zone components share it (the
    // stored entry's `__component` names it then).
    const componentOf = new Map();
    for (const entry of paths)
      componentOf.set(
        entry.basePath,
        componentOf.has(entry.basePath) && componentOf.get(entry.basePath) !== entry.component
          ? null
          : entry.component
      );
    const basePaths = [...new Set([...topLevel.map((field) => field.name), ...paths.map((e) => e.basePath)])];
    const out = [];
    for (const basePath of basePaths) {
      if (out.length >= MAX_PATHS) break;
      const parts = basePath.split('.');
      const query = pathQuery(strapi, contentType, parts);
      if (!query) continue;
      const row = await strapi.documents(contentType.uid).findOne({
        documentId: args.documentId,
        ...(checked.locale ? { locale: checked.locale } : {}),
        ...(contentType.options?.draftAndPublish === true ? { status: 'draft' } : {}),
        fields: query.fields.length ? query.fields : ['documentId'],
        ...(Object.keys(query.populate).length ? { populate: query.populate } : {}),
      });
      for (const item of collectAt(row, parts)) {
        if (out.length >= MAX_PATHS) break;
        const value = normalizeEditorDataSafe(item.value);
        const zoneComponent =
          item.container && typeof item.container.__component === 'string'
            ? item.container.__component
            : null;
        out.push({
          field: item.path,
          fieldKey: value && isValidFieldKey(value.fieldKey) ? value.fieldKey : null,
          component: parts.length === 1 ? null : zoneComponent || componentOf.get(basePath) || null,
          blocks: value ? value.blocks.length : 0,
        });
      }
    }
    return out;
  };

  /**
   * Whether the field has a storage identity (top level, single components, or a keyed entry).
   * Suggestions and versions are stored by identity, so they need one.
   * @param {object} checked - From `access.checkField`.
   * @returns {boolean} Result.
   */
  const hasIdentity = (checked) => !checked.positional || Boolean(checked.fieldName);

  return {
    /**
     * Lists the Magic Editor X fields of the content types the token can read; with `uid` and
     * `documentId` also the fields of that entry with their exact paths (2.19).
     * @param {{ uid?: string, documentId?: string, locale?: string }} args - Filter.
     * @param {{ userAbility: object }} context - Handler context.
     * @returns {Promise<object>} Tool result.
     */
    listFields: guard(async (args, context) => {
      if (args.documentId && !args.uid) throw new ToolError('UID_REQUIRED');
      const checker = (uid) =>
        strapi
          .plugin('content-manager')
          .service('permission-checker')
          .create({ userAbility: context.userAbility, model: uid });
      const types = [];
      for (const contentType of Object.values(strapi.contentTypes || {})) {
        if (types.length >= MAX_TYPES) break;
        if (typeof contentType.uid !== 'string' || !contentType.uid.startsWith('api::')) continue;
        if (args.uid && contentType.uid !== args.uid) continue;
        let pc;
        try {
          pc = checker(contentType.uid);
          if (pc.cannot.read()) continue;
        } catch {
          continue;
        }
        const fields = [];
        for (const [name, attribute] of Object.entries(contentType.attributes || {})) {
          if (!isEditorAttribute(attribute) || pc.cannot.read(null, name)) continue;
          fields.push({
            name,
            preset: presetOf(attribute.options),
            canUpdate: !pc.cannot.update() && !pc.cannot.update(null, name),
          });
        }
        const componentPaths = [];
        for (const entry of editorPaths(contentType)) {
          if (componentPaths.length >= MAX_PATHS) break;
          if (pc.cannot.read(null, entry.permissionField)) continue;
          componentPaths.push({
            path: entry.path,
            component: entry.component,
            repeatable: entry.repeatable,
            preset: presetOf(entry.attribute.options),
            canUpdate: !pc.cannot.update() && !pc.cannot.update(null, entry.permissionField),
          });
        }
        if (!fields.length && !componentPaths.length) continue;
        types.push({
          uid: contentType.uid,
          displayName: String(
            contentType.info?.displayName || contentType.info?.singularName || contentType.uid
          ),
          kind: contentType.kind === 'singleType' ? 'singleType' : 'collectionType',
          localized: Boolean(contentType.pluginOptions?.i18n?.localized),
          draftAndPublish: contentType.options?.draftAndPublish === true,
          fields,
          componentFields: componentPaths.length,
          componentPaths,
        });
      }
      types.sort((a, b) => a.uid.localeCompare(b.uid));
      let document;
      if (args.documentId) {
        const type = types.find((entry) => entry.uid === args.uid);
        if (!type) throw new ToolError('NOT_FOUND');
        let checked;
        try {
          checked = await access().checkDocument({
            userAbility: context.userAbility,
            uid: args.uid,
            documentId: args.documentId,
            locale: args.locale || null,
          });
        } catch {
          throw new ToolError('NOT_FOUND');
        }
        document = {
          uid: args.uid,
          documentId: args.documentId,
          locale: checked.locale,
          canUpdate: checked.canUpdate,
          fields: await documentFields(checked.contentType, args, checked, type.fields),
        };
      }
      return ok({
        types,
        ...(document ? { document } : {}),
        canSuggest:
          conf('suggestions.enabled', true) !== false && can(context.userAbility, ACTIONS.suggestionsCreate),
        canWrite: can(context.userAbility, ACTIONS.mcpWrite),
      });
    }),

    /**
     * Reads one field of one entry (top level or inside components, 2.19).
     * @param {object} args - Target, status and format.
     * @param {{ userAbility: object }} context - Handler context.
     * @returns {Promise<object>} Tool result.
     */
    readField: guard(async (args, context) => {
      const target = await resolveTarget(context, args);
      const { checked } = target;
      const status = args.status || 'draft';
      const format = args.format || 'blocks';
      const { exists, value, attribute } = await readValue(target, status);
      if (!exists) throw new ToolError('NOT_FOUND');
      let content;
      if (format === 'json') content = value;
      else if (format === 'markdown') content = value ? renderMarkdown(value, { math: renderMath }) : '';
      else if (format === 'digest') content = renderDigest(value, { math: renderMath });
      else
        content = (value ? value.blocks : []).map((block) => ({
          id: block.id,
          type: block.type,
          markdown: renderMarkdown({ blocks: [block] }, { math: renderMath }),
        }));
      return ok({
        uid: args.uid,
        documentId: args.documentId,
        field: args.field,
        fieldKey: checked.positional ? checked.fieldKey || null : null,
        locale: checked.locale,
        status,
        revision: revisionOf(value),
        format,
        content,
        preset: presetOf(attribute.options),
        canSuggest:
          hasIdentity(checked) &&
          conf('suggestions.enabled', true) !== false &&
          can(context.userAbility, ACTIONS.suggestionsCreate),
        canEdit: hasIdentity(checked) && checked.canUpdate && can(context.userAbility, ACTIONS.mcpWrite),
      });
    }),

    /**
     * Turns edits into suggestions editors accept or reject.
     * @param {object} args - Target, optional revision and note, operations.
     * @param {{ userAbility: object, user: { id: number } }} context - Handler context.
     * @returns {Promise<object>} Tool result.
     */
    suggestEdits: guard(async (args, context) => {
      if (conf('suggestions.enabled', true) === false) throw new ToolError('SUGGESTIONS_OFF');
      if (!can(context.userAbility, ACTIONS.suggestionsCreate)) throw new ToolError('FORBIDDEN');
      const owner = await ownerOf(context.user);
      if (!owner) throw new ToolError('FORBIDDEN');
      const target = await resolveTarget(context, args);
      const { checked } = target;
      if (!hasIdentity(checked)) throw new ToolError('FIELD_KEY_REQUIRED');
      await limit(owner.id);
      const { exists, value, attribute } = await readValue(target, 'draft');
      if (!exists) throw new ToolError('NOT_FOUND');
      if (args.revision && args.revision !== revisionOf(value)) throw new ToolError('REVISION_MISMATCH');
      const { edits, notes } = await convertEdits(args.edits, attribute);
      const items = editsToSuggestions(value ? value.blocks : [], edits, { newId: newBlockId });
      if (items.length > MAX_SUGGESTIONS_PER_REQUEST) throw new ToolError('TOO_MANY_SUGGESTIONS');
      const service = plugin().service('suggestions');
      const stored = await service.create(
        {
          uid: args.uid,
          documentId: args.documentId,
          locale: checked.locale,
          field: checked.fieldName,
          path: args.field,
        },
        { suggestions: items, note: args.note || null },
        owner,
        { origin: AGENT_ORIGIN, attribute }
      );
      const counts = { suggestions: items.length, created: stored.created, updated: stored.updated };
      for (const op of ['update', 'insert', 'delete'])
        counts[`${op}s`] = items.filter((item) => item.op === op).length;
      await recordAudit(strapi, {
        event: 'agent.suggest',
        target: {
          uid: args.uid,
          documentId: args.documentId,
          locale: checked.locale,
          field: checked.fieldName,
        },
        counts,
        blockIds: items.slice(0, 20).map((item) => item.blockId),
        meta: { tool: 'mex_suggest_edits' },
        actor: { ...owner, via: 'mcp' },
      });
      return ok({
        created: stored.created,
        updated: stored.updated,
        suggestions: stored.suggestions.map((item) => ({ id: item.id, op: item.op, blockId: item.blockId })),
        notes,
      });
    }),

    /**
     * Changes a field's draft directly (top level or inside components, 2.19).
     * @param {object} args - Target, revision, operations, dryRun.
     * @param {{ userAbility: object, user: { id: number } }} context - Handler context.
     * @returns {Promise<object>} Tool result.
     */
    editField: guard(async (args, context) => {
      if (!can(context.userAbility, ACTIONS.mcpWrite)) throw new ToolError('FORBIDDEN');
      const owner = await ownerOf(context.user);
      if (!owner) throw new ToolError('FORBIDDEN');
      const resolvedTarget = await resolveTarget(context, args);
      const { contentType, checked } = resolvedTarget;
      if (!checked.canUpdate) throw new ToolError('FORBIDDEN');
      if (!hasIdentity(checked)) throw new ToolError('FIELD_KEY_REQUIRED');
      await limit(owner.id);
      const target = {
        uid: args.uid,
        documentId: args.documentId,
        locale: checked.locale,
        field: checked.fieldName,
      };
      const lease =
        `mcpedit:${args.uid}|${args.documentId}|${checked.locale || '-'}|${checked.fieldName}`.slice(0, 255);
      const store = plugin().service('store');
      const holder = `mcp-${newBlockId()}`;
      if (!(await store.acquire(lease, holder, 15000))) throw new ToolError('BUSY');
      try {
        const { exists, value, attribute } = await readValue(resolvedTarget, 'draft');
        if (!exists) throw new ToolError('NOT_FOUND');
        if (args.revision !== revisionOf(value)) throw new ToolError('REVISION_MISMATCH');
        const { edits, notes } = await convertEdits(args.edits, attribute);
        const applied = applyEdits(value ? value.blocks : [], edits, { newId: newBlockId });
        // 2.30: an agent's change makes the field at least AI-assisted and resets a review (while
        // `provenance.enabled`); otherwise a stored record is kept as it is.
        const provenance = provenanceSettings(strapi).enabled
          ? markAiChange(value && value.provenance, { by: 'agent' }).record
          : (value && value.provenance) || null;
        const next = {
          time: Date.now(),
          blocks: applied.blocks,
          version: (value && value.version) || '2.31.7',
          // Entries of repeatable components and dynamic zones keep their identity.
          ...(checked.positional && isValidFieldKey(checked.fieldKey) ? { fieldKey: checked.fieldKey } : {}),
          ...(provenance ? { provenance } : {}),
        };
        // The save path's checks (normalise, content policy, JSON Schema, preset) on the whole value.
        const check = await runner.run(
          'validate',
          { value: next, ...conversionOptions(attribute.options || {}) },
          rawHtml()
        );
        if (!check || check.isError) throw new ToolError('INVALID_CONTENT');
        // Issues of the blocks this call wrote and of the whole document (block and character
        // limits). Blocks the agent did not touch are left to the save path, which knows the
        // custom block definitions and the palette that the worker's check does not.
        const touched = new Set(applied.blockIds);
        const issues = check.structuredContent.issues
          .filter((item) => item.severity === 'error')
          .filter((item) => {
            if (DOCUMENT_ISSUES.has(item.code)) return true;
            let blockId = typeof item.blockId === 'string' ? item.blockId : null;
            const at = typeof item.path === 'string' ? /^\/blocks\/(\d+)(\/|$)/.exec(item.path) : null;
            if (!blockId && at && next.blocks[Number(at[1])]) blockId = next.blocks[Number(at[1])].id;
            return blockId !== null && touched.has(blockId);
          })
          .slice(0, 50)
          .map((item) => ({ code: item.code, message: item.message, blockId: item.blockId ?? null }));
        const preview = renderMarkdown(check.structuredContent.value, { math: renderMath });
        const counts = { ...applied.counts, blocks: next.blocks.length };
        if (issues.length || args.dryRun) {
          return ok({
            saved: false,
            dryRun: Boolean(args.dryRun),
            revision: revisionOf(value),
            counts,
            issues,
            markdown: preview,
            version: null,
            notes,
          });
        }
        if (await someoneEditing(args.uid, args.documentId, checked.locale))
          throw new ToolError('ENTRY_OPEN');
        // The Content Manager's own write path: field-level input sanitising, updatedBy, draft only.
        const documentManager = strapi.plugin('content-manager').service('document-manager');
        const pc = strapi
          .plugin('content-manager')
          .service('permission-checker')
          .create({ userAbility: context.userAbility, model: args.uid });
        const parts = String(checked.basePath || args.field).split('.');
        const populate = parts.length > 1 ? writePopulate(contentType, parts) : null;
        const draft = await documentManager.findOne(args.documentId, args.uid, {
          ...(checked.locale ? { locale: checked.locale } : {}),
          status: 'draft',
          populate: populate || {},
        });
        if (!draft || pc.cannot.update(draft)) throw new ToolError('FORBIDDEN');
        // Top level: the field. Inside components: the ids of every entry along the path and the value.
        const patch = parts.length > 1 ? buildPatch(draft, contentType, args.field.split('.'), next) : null;
        const input = patch || { [args.field]: next };
        const sanitized = await pc.sanitizeUpdateInput(draft)(input);
        // The sanitiser drops what the token may not update. Inside components a partial drop would
        // change other entries (a list without an entry deletes it), so the patch must survive whole.
        if (
          patch ? !sameJson(sanitized, patch) : !Object.prototype.hasOwnProperty.call(sanitized, args.field)
        )
          throw new ToolError('FORBIDDEN');
        const data = setCreatorFields({ user: owner, isEdition: true })(sanitized);
        // A restorable version of what the agent replaces (after every check, right before the write).
        let version = null;
        if (value && value.blocks.length) {
          const snapshot = await plugin()
            .service('history')
            .create(target, value, { trigger: 'agent', userId: owner.id });
          version = snapshot && snapshot.snapshot ? snapshot.snapshot.version : null;
        }
        await documentManager.update(args.documentId, args.uid, {
          data,
          ...(checked.locale ? { locale: checked.locale } : {}),
          populate: {},
        });
        const saved = await readValue(resolvedTarget, 'draft');
        await recordAudit(strapi, {
          event: 'agent.edit',
          target,
          counts: { ...applied.counts, blocks: counts.blocks },
          blockIds: applied.blockIds.slice(0, 20),
          meta: { tool: 'mex_edit_field' },
          actor: { ...owner, via: 'mcp' },
        });
        return ok({
          saved: true,
          dryRun: false,
          revision: revisionOf(saved.value),
          counts,
          issues: [],
          markdown: saved.value ? renderMarkdown(saved.value, { math: renderMath }) : '',
          version,
          notes,
        });
      } finally {
        await store.release(lease, holder).catch(() => {});
      }
    }),
  };
};

module.exports = {
  AGENT_ORIGIN,
  INPUT_SCHEMAS,
  OUTPUT_SCHEMAS,
  MESSAGES,
  createContentHandlers,
  conversionOptions,
  fail,
};
