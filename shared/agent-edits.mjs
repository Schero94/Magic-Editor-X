/**
 * Block-level edits by AI agents (2.17, MCP tools `mex_suggest_edits` and
 * `mex_edit_field`): pure helpers shared by the server and the tests.
 *
 * An agent addresses blocks by their Editor.js id (as `mex_read_field`
 * returns them) and sends a list of operations whose new content is already
 * converted to blocks:
 *
 * - `{ op: 'replace', blockId, blocks }`: the block becomes `blocks` (the
 *   first keeps the id, so comments and suggestions on it stay attached;
 *   further blocks follow it with new ids);
 * - `{ op: 'insert', after, blocks }`: new blocks after the block `after`,
 *   at the start for `after: null`, at the end when `after` is undefined;
 * - `{ op: 'delete', blockId }`;
 * - `{ op: 'replaceAll', blocks }`: the whole field (direct edits only, alone).
 *
 * `applyEdits` runs them in order on a copy of the blocks (direct edits).
 * `editsToSuggestions` maps them onto suggestions of the stored blocks
 * (`shared/suggestions.mjs` contract: one suggestion per block and op, inserts
 * chained after their anchor), so editors review them in the field.
 * `revisionOf` is a short hash of a value's blocks (ids, types, data, tunes)
 * that agents send back to detect changes made since they read the field.
 */

import { blockHash } from './suggestions.mjs';

/** Limits of one edit request. */
export const AGENT_EDIT_LIMITS = Object.freeze({
  /** Operations per request. */
  maxOperations: 50,
  /** Blocks produced by one operation. */
  maxBlocksPerOperation: 200,
  /** Characters of Markdown in one operation. */
  maxMarkdown: 200000,
});

/** Operation names. */
export const AGENT_EDIT_OPS = Object.freeze(['replace', 'insert', 'delete', 'replaceAll']);

const BLOCK_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Error with a fixed code (never input text). */
export class AgentEditError extends Error {
  /**
   * @param {string} code - Error code.
   * @param {{ index?: number, blockId?: string }} [details] - Operation index and block id.
   */
  constructor(code, details = {}) {
    super(code);
    this.name = 'AgentEditError';
    this.code = code;
    this.details = details;
  }
}

/**
 * Revision of a value: a hash of the ordered blocks (id + content hash). The
 * same content always gives the same revision; `time` and `version` do not count.
 * @param {{ blocks?: Array<object> }|null} value - Normalised value.
 * @returns {string} Revision (`r` + 14 hex characters).
 */
export const revisionOf = (value) => {
  const blocks = value && Array.isArray(value.blocks) ? value.blocks : [];
  const list = blocks.map((block) => `${block && block.id}:${blockHash(block)}`);
  return `r${blockHash({ type: 'revision', data: { list } })}`;
};

/**
 * A block as stored: id, type, data and tunes (when set).
 * @param {object} block - Block.
 * @param {string} id - Id.
 * @returns {{ id: string, type: string, data: object, tunes?: object }} Block.
 */
const withId = (block, id) => {
  const out = { id, type: block.type, data: block.data && typeof block.data === 'object' ? block.data : {} };
  if (block.tunes && typeof block.tunes === 'object' && Object.keys(block.tunes).length)
    out.tunes = block.tunes;
  return out;
};

/**
 * Checks the shape of the operation list (counts, ids, replaceAll alone).
 * @param {Array<object>} edits - Operations.
 * @param {{ allowReplaceAll?: boolean }} [options] - Whether `replaceAll` is allowed.
 * @throws {AgentEditError} `NO_EDITS`, `TOO_MANY_EDITS`, `REPLACE_ALL_ALONE`, `REPLACE_ALL_NOT_ALLOWED`,
 *   `INVALID_BLOCK_ID`, `EMPTY_CONTENT`, `TOO_MANY_BLOCKS`, `UNKNOWN_OP`.
 */
const checkEdits = (edits, { allowReplaceAll = false } = {}) => {
  if (!Array.isArray(edits) || !edits.length) throw new AgentEditError('NO_EDITS');
  if (edits.length > AGENT_EDIT_LIMITS.maxOperations) throw new AgentEditError('TOO_MANY_EDITS');
  edits.forEach((edit, index) => {
    if (!edit || !AGENT_EDIT_OPS.includes(edit.op)) throw new AgentEditError('UNKNOWN_OP', { index });
    if (edit.op === 'replaceAll') {
      if (!allowReplaceAll) throw new AgentEditError('REPLACE_ALL_NOT_ALLOWED', { index });
      if (edits.length > 1) throw new AgentEditError('REPLACE_ALL_ALONE', { index });
    }
    if ((edit.op === 'replace' || edit.op === 'delete') && !BLOCK_ID.test(String(edit.blockId)))
      throw new AgentEditError('INVALID_BLOCK_ID', { index });
    if (
      edit.op === 'insert' &&
      edit.after !== undefined &&
      edit.after !== null &&
      !BLOCK_ID.test(String(edit.after))
    )
      throw new AgentEditError('INVALID_BLOCK_ID', { index });
    if (edit.op !== 'delete') {
      if (!Array.isArray(edit.blocks) || (!edit.blocks.length && edit.op !== 'replaceAll'))
        throw new AgentEditError('EMPTY_CONTENT', { index });
      if (edit.blocks.length > AGENT_EDIT_LIMITS.maxBlocksPerOperation)
        throw new AgentEditError('TOO_MANY_BLOCKS', { index });
    }
  });
};

/**
 * Applies operations to a copy of the blocks, in order. Ids refer to the blocks as they are
 * when the operation runs (an earlier insert's blocks can be anchors of a later one).
 * @param {Array<object>} blocks - Current blocks (not changed).
 * @param {Array<object>} edits - Operations with converted `blocks`.
 * @param {{ newId: () => string, allowReplaceAll?: boolean }} options - Id generator for new blocks.
 * @returns {{ blocks: Array<object>, counts: { replaced: number, inserted: number, deleted: number }, blockIds: string[] }}
 *   New blocks, counts and the ids of the touched blocks (for the audit record, deleted ids included).
 * @throws {AgentEditError} See `checkEdits`, plus `BLOCK_NOT_FOUND` (`details.index`, `details.blockId`).
 */
export const applyEdits = (blocks, edits, { newId, allowReplaceAll = true }) => {
  checkEdits(edits, { allowReplaceAll });
  let list = blocks.slice();
  const counts = { replaced: 0, inserted: 0, deleted: 0 };
  const touched = [];
  const used = new Set(list.map((block) => block.id));
  const fresh = () => {
    let id;
    do id = newId();
    while (used.has(id));
    used.add(id);
    return id;
  };
  const position = (id, index) => {
    const at = list.findIndex((block) => block.id === id);
    if (at < 0) throw new AgentEditError('BLOCK_NOT_FOUND', { index, blockId: id });
    return at;
  };
  edits.forEach((edit, index) => {
    if (edit.op === 'replaceAll') {
      counts.deleted += list.length;
      list = edit.blocks.map((block) => withId(block, fresh()));
      counts.inserted += list.length;
      touched.push(...list.map((block) => block.id));
      return;
    }
    if (edit.op === 'delete') {
      const at = position(edit.blockId, index);
      list.splice(at, 1);
      counts.deleted += 1;
      touched.push(edit.blockId);
      return;
    }
    if (edit.op === 'replace') {
      const at = position(edit.blockId, index);
      const [first, ...rest] = edit.blocks;
      const added = rest.map((block) => withId(block, fresh()));
      list.splice(at, 1, withId(first, edit.blockId), ...added);
      counts.replaced += 1;
      counts.inserted += added.length;
      touched.push(edit.blockId, ...added.map((block) => block.id));
      return;
    }
    const at =
      edit.after === undefined ? list.length : edit.after === null ? 0 : position(edit.after, index) + 1;
    const added = edit.blocks.map((block) => withId(block, fresh()));
    list.splice(at, 0, ...added);
    counts.inserted += added.length;
    touched.push(...added.map((block) => block.id));
  });
  return { blocks: list, counts, blockIds: touched };
};

/**
 * Maps operations onto suggestions of the stored blocks. Every anchor and target must be a
 * stored block and each stored block can be replaced or deleted once; inserts after the same
 * anchor keep their order (each one goes after the previous one).
 * @param {Array<object>} blocks - Stored blocks.
 * @param {Array<object>} edits - Operations with converted `blocks` (no `replaceAll`).
 * @param {{ newId: () => string }} options - Id generator for inserted blocks.
 * @returns {Array<{ op: 'update'|'insert'|'delete', blockId: string, afterBlockId?: string|null, proposed?: object, baseHash?: string }>}
 *   Suggestion items for `services/suggestions.js` `create`.
 * @throws {AgentEditError} See `checkEdits`, plus `BLOCK_NOT_FOUND` and `DUPLICATE_TARGET`.
 */
export const editsToSuggestions = (blocks, edits, { newId }) => {
  checkEdits(edits, { allowReplaceAll: false });
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const used = new Set(byId.keys());
  const targeted = new Set();
  // Last block inserted after an anchor: the next insert there goes after it.
  const chain = new Map();
  const fresh = () => {
    let id;
    do id = newId();
    while (used.has(id));
    used.add(id);
    return id;
  };
  const stored = (id, index) => {
    const block = byId.get(id);
    if (!block) throw new AgentEditError('BLOCK_NOT_FOUND', { index, blockId: id });
    return block;
  };
  const items = [];
  const insertAll = (anchor, list) => {
    const key = anchor === null ? '\u0000start' : anchor;
    let after = chain.has(key) ? chain.get(key) : anchor;
    for (const block of list) {
      const id = fresh();
      items.push({ op: 'insert', blockId: id, afterBlockId: after, proposed: withId(block, id) });
      after = id;
    }
    chain.set(key, after);
  };
  edits.forEach((edit, index) => {
    if (edit.op === 'insert') {
      if (edit.after === null) insertAll(null, edit.blocks);
      else if (edit.after === undefined)
        insertAll(blocks.length ? blocks[blocks.length - 1].id : null, edit.blocks);
      else insertAll(stored(edit.after, index).id, edit.blocks);
      return;
    }
    const block = stored(edit.blockId, index);
    if (targeted.has(block.id)) throw new AgentEditError('DUPLICATE_TARGET', { index, blockId: block.id });
    targeted.add(block.id);
    if (edit.op === 'delete') {
      items.push({ op: 'delete', blockId: block.id, baseHash: blockHash(block) });
      return;
    }
    const [first, ...rest] = edit.blocks;
    items.push({
      op: 'update',
      blockId: block.id,
      proposed: withId(first, block.id),
      baseHash: blockHash(block),
    });
    if (rest.length) insertAll(block.id, rest);
  });
  return items;
};
