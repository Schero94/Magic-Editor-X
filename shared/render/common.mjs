/**
 * Shared preparation for the renderers: normalises a stored value, cleans each
 * block with the shared content policy (using the strict inline parser) and
 * groups toggle children, so the three output formats see the same tree.
 */

import { normalizeEditorDataSafe, isPlainObject } from '../editor-data.mjs';
import {
  BLOCK_POLICIES,
  sanitizeTunes,
  sanitizeUrl,
  isBuiltInBlock,
  cleanMediaFile,
  registeredBlockOf,
} from '../sanitize-policy.mjs';
import { compileBlockList } from '../blocks/define.mjs';
import { inlineToHtml, inlineToText } from './inline.mjs';
import { createAnchorAllocator, createSlugAllocator } from '../toc.mjs';
import { containsSynced, expandSynced, syncedLookup } from '../synced.mjs';
import {
  PAYWALL_TYPE,
  planPaywall,
  teaserBlocks,
  teaserMetaOf,
  cleanTeaserOption,
  cleanPaywallFallback,
  paywallBlockData,
  isPaywallBlock,
} from '../paywall.mjs';
import { SPONSORED_TYPE, isSponsoredActive, nowOf } from '../agentic/sponsored.mjs';
import { renderLabelOf } from '../provenance.mjs';

/**
 * @typedef {object} PreparedBlock
 * @property {string} id - Block id.
 * @property {string} type - Block type.
 * @property {object} data - Data cleaned by the shared policy (built-in types) or the original data (other types).
 * @property {object} raw - Normalised data before cleaning (read only for optional keys such as `decorative`).
 * @property {object|undefined} tunes - Clean tunes.
 * @property {boolean} known - True for built-in block types.
 * @property {object|null} definition - Compiled code-registered definition (custom block SDK), else null.
 * @property {PreparedBlock[]} children - Toggle content.
 * @property {string} [anchor] - Heading anchor (`header` blocks, when heading ids are on; see `annotateHeadings`).
 * @property {Array<{ id: string|null, slug: string, level: number, text: string }>} [headings] - Document headings (`toc` blocks; `slug` is the GitHub-style slug for Markdown).
 * @property {boolean} [linkHeadings] - Whether toc entries link to the anchors (`toc` blocks).
 * @property {{ marker: string, continueUrl?: string, continueLabel?: string }} [teaser] - 2.20: set on the
 *   `paywall` block that ends a teaser (the renderers write the marker and the continue link for it).
 */

/**
 * Paywall step of `prepareBlocks` (2.20). A teaser value (`paywall.gated`, from the server) and
 * the option `teaser` end the blocks at the cut and add a `paywall` block that carries the
 * marker; full output keeps every block and has a break at the cut (the field fallback inserts
 * one), so the HTML renderers can wrap the gated part.
 * @param {Array<object>} blocks - Normalised blocks after synced expansion.
 * @param {unknown} value - The value as passed (for its `paywall` key).
 * @param {object} options - Render options (`teaser`, `paywall`).
 * @returns {{ blocks: Array<object>, teaser: object|null }} Blocks and the teaser settings.
 */
const applyPaywall = (blocks, value, options) => {
  const meta = teaserMetaOf(value);
  if (meta) {
    // Already a teaser: never render anything after a break that is still in it.
    const index = blocks.findIndex(isPaywallBlock);
    return { blocks: index === -1 ? blocks : blocks.slice(0, index), teaser: meta };
  }
  const plan = planPaywall(blocks, cleanPaywallFallback(options.paywall));
  if (!plan) return { blocks, teaser: null };
  const teaser = cleanTeaserOption(options.teaser);
  if (teaser) return { blocks: teaserBlocks(blocks, plan), teaser };
  // A break at the top level is the split point; a break inside a toggle moves it before the toggle.
  if (isPaywallBlock(blocks[plan.cut])) return { blocks, teaser: null };
  const out = blocks.slice();
  out.splice(plan.cut, 0, { id: 'mex-paywall', type: PAYWALL_TYPE, data: paywallBlockData() });
  return { blocks: out, teaser: null };
};

/**
 * Internal render option (2.20): leaves the teaser end out (the digest counts words without the
 * marker and the continue link). A symbol, so it cannot come from JSON options.
 */
export const HIDE_TEASER_END = Symbol('magic-editor-x.hideTeaserEnd');

/** Policy-pass inline cleaner: keeps the stored attributes (links are resolved later). */
const keepInline = (html) => inlineToHtml(html, { storage: true });

/**
 * Normalises any stored value and returns cleaned blocks with toggle children grouped.
 * @param {unknown} value - Stored field value (object, JSON string, legacy shapes).
 * @param {{ rawHtml?: string, sanitizeRaw?: (html: string) => string, synced?: unknown, now?: number|string|Date }} [options] - Render options (2.23: `now` is the time sponsored campaigns are checked against; default: the current time).
 * @returns {PreparedBlock[]} Blocks in document order.
 */
export const prepareBlocks = (value, options = {}) => {
  const normalized = normalizeEditorDataSafe(value);
  if (!normalized) return [];
  // Synced blocks (2.3): replaced by their source from `options.synced`, else by nothing.
  const expanded = containsSynced(normalized.blocks)
    ? expandSynced(normalized, syncedLookup(options.synced)).data
    : normalized;
  // 2.20: free preview and gated part.
  const paywall = applyPaywall(expanded.blocks, value, options);
  const data = { ...expanded, blocks: paywall.blocks };
  const rawPolicy =
    options.rawHtml === 'allow' && typeof options.sanitizeRaw === 'function' ? 'allow' : 'disable';
  const ctx = { rawHtml: rawPolicy, rawSanitizer: () => '' };
  // Definitions passed as `options.blocks` are used instead of the bundle registry (filled on the server).
  const explicit = Array.isArray(options.blocks) ? compileBlockList(options.blocks) : null;
  const flat = data.blocks.map((block) => {
    const raw = isPlainObject(block.data) ? block.data : {};
    const known = isBuiltInBlock({ type: block.type, data: raw });
    const definition = known ? null : registeredBlockOf({ type: block.type, data: raw }, explicit);
    const clean = known
      ? BLOCK_POLICIES[block.type](raw, keepInline, ctx)
      : definition
        ? definition.clean(raw, keepInline)
        : raw;
    for (const key of Object.keys(clean)) if (clean[key] === undefined) delete clean[key];
    return {
      id: block.id,
      type: block.type,
      data: clean,
      raw,
      tunes: sanitizeTunes(block.tunes),
      known,
      definition,
      children: [],
    };
  });
  /**
   * Builds the tree from position `start` until `end`.
   * @param {number} start - First index.
   * @param {number} end - Index after the last one.
   * @param {number} depth - Toggle nesting depth.
   * @returns {PreparedBlock[]} Blocks.
   */
  const group = (start, end, depth) => {
    const out = [];
    let i = start;
    while (i < end) {
      const block = flat[i];
      i += 1;
      if (block.type === 'toggle' && depth < 16) {
        const count = Math.max(0, Math.min(Number(block.data.items) || 0, end - i));
        block.children = group(i, i + count, depth + 1);
        i += count;
      }
      // 2.23: a sponsored campaign renders only while it is active (status, start and end dates
      // against `options.now`); otherwise it is left out of every output.
      if (block.known && block.type === SPONSORED_TYPE && !isSponsoredActive(block.data, now)) continue;
      out.push(block);
    }
    return out;
  };
  const now = nowOf(options.now);
  const tree = group(0, flat.length, 0);
  if (paywall.teaser && !options[HIDE_TEASER_END]) {
    const policy = BLOCK_POLICIES[PAYWALL_TYPE];
    tree.push({
      id: 'mex-teaser',
      type: PAYWALL_TYPE,
      data: policy({}, keepInline, ctx),
      raw: {},
      tunes: undefined,
      known: true,
      definition: null,
      children: [],
      teaser: paywall.teaser,
    });
  }
  return tree;
};

/** Strapi Media Library format names, smallest first (used for stable ordering). */
const FORMAT_ORDER = ['thumbnail', 'xsmall', 'small', 'medium', 'large', 'xlarge'];

/**
 * Image source set from the Media Library `formats` of a file.
 * @param {object} file - Clean file object.
 * @returns {Array<{ url: string, width: number }>} Candidates sorted by width (duplicates removed).
 */
export const imageCandidates = (file) => {
  const out = [];
  const seen = new Set();
  const push = (url, width) => {
    const clean = sanitizeUrl(url, { schemes: ['http', 'https'] });
    if (!clean || !Number.isInteger(width) || width <= 0 || seen.has(width)) return;
    seen.add(width);
    out.push({ url: clean, width });
  };
  if (isPlainObject(file.formats)) {
    const names = Object.keys(file.formats).sort(
      (a, b) =>
        (FORMAT_ORDER.indexOf(a) + 1 || 99) - (FORMAT_ORDER.indexOf(b) + 1 || 99) ||
        (a < b ? -1 : a > b ? 1 : 0)
    );
    for (const name of names) {
      const format = file.formats[name];
      if (isPlainObject(format)) push(format.url, Number(format.width));
    }
  }
  push(file.url, Number(file.width));
  return out.sort((a, b) => a.width - b.width);
};

/**
 * Runs the caller's media hook and re-validates its result.
 * @param {object} file - Clean file from the block.
 * @param {object} block - Prepared block.
 * @param {{ media?: Function }} options - Render options.
 * @param {{ mimePrefix?: string, vtt?: boolean }} [kind] - Kind of a non-image file (video, audio, track); images when omitted.
 * @returns {object} File to render.
 */
export const resolveMedia = (file, block, options, kind) => {
  if (typeof options.media !== 'function') return file;
  if (kind) {
    let other;
    try {
      other = options.media({ ...file }, { id: block.id, type: block.type });
    } catch {
      other = null;
    }
    return isPlainObject(other) ? cleanMediaFile(other, kind) : file;
  }
  let next;
  try {
    next = options.media({ ...file }, { id: block.id, type: block.type });
  } catch {
    next = null;
  }
  if (!isPlainObject(next)) return file;
  const policy = BLOCK_POLICIES.image({ file: next }, (s) => s, {
    rawHtml: 'disable',
    rawSanitizer: () => '',
  });
  return policy.file;
};

/** Default iframe hosts for embed blocks. */
export const DEFAULT_EMBED_HOSTS = Object.freeze([
  'www.youtube-nocookie.com',
  'www.youtube.com',
  'youtube.com',
  'player.vimeo.com',
  'codepen.io',
  'player.twitch.tv',
  'clips.twitch.tv',
  'embed.figma.com',
  'www.figma.com',
  'miro.com',
]);

/**
 * Embed URL usable in an iframe, or ''.
 * @param {string} url - Clean embed URL.
 * @param {readonly string[]} hosts - Allowed hosts (exact match).
 * @returns {string} URL or ''.
 */
export const embedFrameUrl = (url, hosts) => {
  if (!url || !/^https:\/\//i.test(url)) return '';
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && hosts.includes(parsed.hostname.toLowerCase()) ? url : '';
  } catch {
    return '';
  }
};

/**
 * Value of `options.overrides[type]` when it is a function.
 * @param {object} options - Render options.
 * @param {string} type - Block type.
 * @returns {Function|null} Override.
 */
export const overrideFor = (options, type) => {
  const overrides = options && options.overrides;
  if (!overrides || typeof overrides !== 'object' || !Object.prototype.hasOwnProperty.call(overrides, type))
    return null;
  return typeof overrides[type] === 'function' ? overrides[type] : null;
};

/**
 * Top-level scalar values of a custom block, in key order, for neutral rendering.
 * @param {object} data - Block data.
 * @returns {Array<[string, string]>} Key and text pairs.
 */
export const scalarFields = (data) =>
  Object.keys(isPlainObject(data) ? data : {})
    .filter((key) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(key))
    .filter((key) => ['string', 'number', 'boolean'].includes(typeof data[key]))
    .map((key) => [key, String(data[key])]);

/** Human-readable file size. */
export const formatSize = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * Calls `fn` for every prepared block in document order (toggle content after its toggle).
 * @param {PreparedBlock[]} blocks - Blocks.
 * @param {(block: PreparedBlock) => void} fn - Visitor.
 * @param {number} [depth=0] - Depth.
 */
const eachBlock = (blocks, fn, depth = 0) => {
  if (depth > 16) return;
  for (const block of blocks) {
    fn(block);
    if (block.children.length) eachBlock(block.children, fn, depth + 1);
  }
};

/**
 * Heading ids and table-of-contents data for one render. `options.headingIds`:
 * `true` adds `id="mex-h-<blockId>"` to every heading, `false` never does
 * (toc entries are then plain text), anything else adds them only when the
 * document contains a `toc` block. Sets `anchor` on header blocks and
 * `headings`/`linkHeadings` on toc blocks.
 * @param {PreparedBlock[]} blocks - Prepared blocks (from `prepareBlocks`).
 * @param {{ headingIds?: unknown }} [options] - Render options.
 * @returns {PreparedBlock[]} The same blocks.
 */
export const annotateHeadings = (blocks, options = {}) => {
  const tocs = [];
  const headers = [];
  eachBlock(blocks, (block) => {
    if (!block.known) return;
    if (block.type === 'toc') tocs.push(block);
    else if (block.type === 'header') headers.push(block);
  });
  const enabled = options.headingIds === true || (options.headingIds !== false && tocs.length > 0);
  if (!enabled && !tocs.length) return blocks;
  const allocate = createAnchorAllocator();
  const slugOf = createSlugAllocator();
  const headings = headers.map((block) => {
    const id = allocate(block.id);
    const text = inlineToText(block.data.text);
    if (enabled) block.anchor = id;
    return { id: enabled ? id : null, slug: slugOf(text.trim()), level: block.data.level, text };
  });
  for (const toc of tocs) {
    toc.headings = headings;
    toc.linkHeadings = enabled;
  }
  return blocks;
};

/**
 * Adds the AI provenance label (option `provenance`, 2.30) above or below non-empty output.
 * @param {string} output - Rendered content.
 * @param {object} opts - Render options.
 * @param {(text: string) => string} format - Formats the label line.
 * @returns {string} Output with the label.
 */
export const withLabel = (output, opts, format) => {
  const label = output ? renderLabelOf(opts && opts.provenance) : null;
  if (!label) return output;
  const line = format(label.label);
  return label.position === 'end' ? `${output}\n\n${line}` : `${line}\n\n${output}`;
};
