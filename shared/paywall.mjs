/**
 * Paywall and free preview (2.20): one pure module for the editor, the
 * renderers and the server, so every output path cuts a value at the same
 * place.
 *
 * - The break: a top-level block of type `paywall` (built-in marker `_mex`,
 *   data `{ _mex: 1 }`). Editors place it where the free preview ends. The
 *   first break of a value counts.
 * - The field fallback: the field options `paywall` (`off` default, `break`,
 *   `blocks`, `words`) and `paywallPreview` (a number). With `blocks` or
 *   `words` a value without a break is cut after that many blocks or words;
 *   a value that is not longer than the preview is not gated.
 * - A cut never lands inside a toggle: when the break or the limit falls
 *   inside a toggle's content, the whole toggle belongs to the gated part.
 * - The teaser (`teaserValue`): the blocks before the cut, a paragraph cut
 *   to the remaining words when the word limit falls inside a paragraph, and
 *   `paywall: { gated: true, marker, preview: { blocks, words }, continueUrl? }`.
 *   Every renderer recognises that key and ends the output with the marker
 *   (and the continue link), so a teaser value renders as a teaser anywhere.
 *
 * No dependencies besides the shared inline parser; runs in browsers, edge
 * runtimes and Node.
 */

import { normalizeEditorDataSafe, isPlainObject } from './editor-data.mjs';
import { isMarkedBuiltIn, BUILT_IN_MARKER, BUILT_IN_MARKER_VERSION } from './built-in-marker.mjs';
import { inlineToText, escapeHtml } from './render/inline.mjs';
import { cleanPublicOffer, OFFER_ID } from './agentic/offers.mjs';

/** Block type of the paywall break. */
export const PAYWALL_TYPE = 'paywall';
/** Default end-of-teaser marker. */
export const TEASER_MARKER = '…';
/** Default text of the continue link. */
export const CONTINUE_LABEL = 'Continue reading';
/** CSS class of the gated part in full HTML output (Google's `hasPart.cssSelector` is `.mex-paywalled`). */
export const PAYWALLED_CLASS = 'mex-paywalled';
/** CSS class of the teaser end (marker and continue link). */
export const TEASER_CLASS = 'mex-teaser';
/** Field option values (`options.paywall`). */
export const PAYWALL_MODES = Object.freeze(['off', 'break', 'blocks', 'words']);
/** Bounds of `options.paywallPreview`. */
export const PAYWALL_LIMITS = Object.freeze({ blocks: 200, words: 5000, marker: 20, label: 100 });
/** Preview size when the mode is set without a number. */
export const PAYWALL_DEFAULTS = Object.freeze({ blocks: 3, words: 150 });

/** Words: runs of letters, marks and digits with inner apostrophes or hyphens (the digest's rule). */
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
/** Data keys that hold URLs, ids or settings, never words. */
const NON_TEXT_KEYS = new Set([
  'url',
  'link',
  'href',
  'src',
  'source',
  'embed',
  'service',
  'id',
  'documentId',
  'uid',
  'ref',
  'mime',
  'ext',
  'hash',
  'style',
  'layout',
  'language',
  'type',
  'blockType',
  'contentType',
  'displayMode',
  'formats',
  BUILT_IN_MARKER,
]);
const MAX_DEPTH = 12;

/**
 * Whole number in a range, or the fallback.
 * @param {unknown} value - Candidate (number or numeric string).
 * @param {number} max - Upper bound.
 * @param {number} fallback - Fallback.
 * @returns {number} Number between 1 and `max`.
 */
const bounded = (value, max, fallback) => {
  const number = typeof value === 'string' && /^\d{1,6}$/.test(value.trim()) ? Number(value) : value;
  return Number.isInteger(number) && number >= 1 ? Math.min(number, max) : fallback;
};

/**
 * Number of words in plain text.
 * @param {string} text - Text.
 * @returns {number} Words.
 */
export const countWords = (text) => (typeof text === 'string' ? (text.match(WORD) || []).length : 0);

/**
 * True for a paywall break (built-in data; a Settings custom block named `paywall` from before
 * 2.20 keeps being custom block data and is not a break).
 * @param {unknown} block - Block.
 * @returns {boolean} Result.
 */
export const isPaywallBlock = (block) =>
  isPlainObject(block) &&
  block.type === PAYWALL_TYPE &&
  isMarkedBuiltIn(PAYWALL_TYPE, isPlainObject(block.data) ? block.data : {});

/**
 * Stored data of a new break.
 * @returns {{ _mex: number }} Data.
 */
export const paywallBlockData = () => ({ [BUILT_IN_MARKER]: BUILT_IN_MARKER_VERSION });

/**
 * Field option `paywall` as a mode (`off` for anything unknown).
 * @param {unknown} options - Field options.
 * @returns {'off'|'break'|'blocks'|'words'} Mode.
 */
export const paywallModeOf = (options) => {
  const mode = isPlainObject(options) ? options.paywall : undefined;
  return typeof mode === 'string' && PAYWALL_MODES.includes(mode) ? /** @type {any} */ (mode) : 'off';
};

/**
 * True when the field offers the break in the editor's toolbox (any mode but `off`).
 * @param {unknown} options - Field options.
 * @returns {boolean} Result.
 */
export const paywallOffered = (options) => paywallModeOf(options) !== 'off';

/**
 * Free preview of a field without a break, from its options.
 * @param {unknown} options - Field options (`paywall`, `paywallPreview`).
 * @returns {{ blocks: number }|{ words: number }|null} Fallback, or null (no fallback).
 */
export const paywallFallbackOf = (options) => {
  const mode = paywallModeOf(options);
  const count = isPlainObject(options) ? options.paywallPreview : undefined;
  if (mode === 'blocks') return { blocks: bounded(count, PAYWALL_LIMITS.blocks, PAYWALL_DEFAULTS.blocks) };
  if (mode === 'words') return { words: bounded(count, PAYWALL_LIMITS.words, PAYWALL_DEFAULTS.words) };
  return null;
};

/**
 * Validates the renderer option `paywall` (`{ blocks }` or `{ words }`).
 * @param {unknown} value - Option.
 * @returns {{ blocks: number }|{ words: number }|null} Fallback or null.
 */
export const cleanPaywallFallback = (value) => {
  if (!isPlainObject(value)) return null;
  if (value.blocks !== undefined) {
    const blocks = bounded(value.blocks, PAYWALL_LIMITS.blocks, 0);
    return blocks ? { blocks } : null;
  }
  if (value.words !== undefined) {
    const words = bounded(value.words, PAYWALL_LIMITS.words, 0);
    return words ? { words } : null;
  }
  return null;
};

/**
 * Collects the text of block data (strings under keys that are not URLs, ids or settings).
 * @param {unknown} value - Data.
 * @param {string[]} out - Text parts.
 * @param {number} depth - Depth.
 */
const collectText = (value, out, depth) => {
  if (depth > MAX_DEPTH || value === null || value === undefined) return;
  if (typeof value === 'string') {
    out.push(inlineToText(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out, depth + 1);
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, item] of Object.entries(value)) {
    if (NON_TEXT_KEYS.has(key)) continue;
    collectText(item, out, depth + 1);
  }
};

/**
 * Words of one block (its text content; URLs, ids and settings left out).
 * @param {{ type?: string, data?: unknown }} block - Block.
 * @returns {number} Words.
 */
export const blockWords = (block) => {
  if (!isPlainObject(block) || isPaywallBlock(block)) return 0;
  const parts = [];
  collectText(block.data, parts, 0);
  return countWords(parts.join(' '));
};

/**
 * Moves a cut that falls inside a top-level toggle's content to the toggle itself.
 * @param {Array<{ type?: string, data?: any }>} blocks - Flat blocks.
 * @param {number} cut - Index of the first gated block.
 * @returns {number} Cut on a top-level boundary.
 */
const topLevelCut = (blocks, cut) => {
  let i = 0;
  while (i < blocks.length && i < cut) {
    const block = blocks[i];
    if (block && block.type === 'toggle') {
      const items = Number(block.data && block.data.items) || 0;
      const end = i + 1 + Math.max(0, Math.min(Math.floor(items), blocks.length - i - 1));
      if (cut > i && cut < end) return i;
      i = end;
    } else i += 1;
  }
  return cut;
};

/**
 * Where a value's free preview ends.
 * @param {Array<object>} blocks - Flat blocks (normalised).
 * @param {{ blocks?: number, words?: number }|null} [fallback] - Field fallback for values without a break.
 * @returns {{ cut: number, reason: 'break'|'blocks'|'words', partial: { index: number, words: number }|null }|null}
 *   The index of the first gated block (the break itself is never part of the preview), an optional paragraph cut to
 *   `words` words, or null when nothing is gated.
 */
export const planPaywall = (blocks, fallback) => {
  const list = Array.isArray(blocks) ? blocks : [];
  const index = list.findIndex(isPaywallBlock);
  if (index !== -1) return { cut: topLevelCut(list, index), reason: 'break', partial: null };
  if (!fallback) return null;
  if (fallback.blocks) {
    if (list.length <= fallback.blocks) return null;
    return { cut: topLevelCut(list, fallback.blocks), reason: 'blocks', partial: null };
  }
  if (fallback.words) {
    let total = 0;
    for (let i = 0; i < list.length; i += 1) {
      const words = blockWords(list[i]);
      if (total + words > fallback.words) {
        const cut = topLevelCut(list, i);
        const rest = fallback.words - total;
        const partial =
          cut === i && rest > 0 && list[i] && list[i].type === 'paragraph' ? { index: i, words: rest } : null;
        return { cut, reason: 'words', partial };
      }
      total += words;
    }
  }
  return null;
};

/**
 * The first `count` words of a text, with the text between them as written.
 * @param {string} text - Text.
 * @param {number} count - Words.
 * @returns {string} Shortened text.
 */
const firstWords = (text, count) => {
  WORD.lastIndex = 0;
  let end = 0;
  let seen = 0;
  let match;
  while (seen < count && (match = WORD.exec(text))) {
    end = match.index + match[0].length;
    seen += 1;
  }
  WORD.lastIndex = 0;
  return text.slice(0, end).trim();
};

/**
 * Preview blocks of a plan: the blocks before the cut, toggle item counts clamped to what is
 * left, plus the shortened paragraph of a word limit (plain text, escaped).
 * @param {Array<object>} blocks - Flat blocks.
 * @param {NonNullable<ReturnType<typeof planPaywall>>} plan - Plan.
 * @returns {Array<object>} New blocks (the input is not changed).
 */
export const teaserBlocks = (blocks, plan) => {
  const preview = blocks.slice(0, plan.cut).map((block, index, all) => {
    if (!block || block.type !== 'toggle' || !isPlainObject(block.data)) return block;
    const items = Number(block.data.items) || 0;
    const left = all.length - index - 1;
    return items > left ? { ...block, data: { ...block.data, items: left } } : block;
  });
  if (plan.partial) {
    const source = blocks[plan.partial.index];
    const text = firstWords(
      inlineToText(String((source.data && source.data.text) || '')),
      plan.partial.words
    );
    if (text) preview.push({ id: source.id, type: 'paragraph', data: { text: escapeHtml(text) } });
  }
  return preview;
};

/**
 * Cleans a marker or label (plain text, bounded).
 * @param {unknown} value - Candidate.
 * @param {number} max - Longest length.
 * @param {string} fallback - Fallback.
 * @returns {string} Text.
 */
const cleanText = (value, max, fallback) => {
  if (typeof value !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex -- control characters never belong in a marker or label
  const text = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return text ? text.slice(0, max) : fallback;
};

/**
 * The `paywall` key of a teaser value, cleaned (renderers read it; it is never stored).
 * @param {unknown} value - Field value (object or JSON string).
 * @returns {{ gated: true, marker: string, continueUrl?: string, continueLabel?: string, preview?: object }|null} Meta.
 */
export const teaserMetaOf = (value) => {
  let source = value;
  if (typeof source === 'string' && source.length < 5 * 1024 * 1024 && source.includes('"paywall"')) {
    try {
      source = JSON.parse(source);
    } catch {
      return null;
    }
  }
  const meta = isPlainObject(source) && isPlainObject(source.paywall) ? source.paywall : null;
  if (!meta || meta.gated !== true) return null;
  return {
    gated: true,
    marker: cleanText(meta.marker, PAYWALL_LIMITS.marker, TEASER_MARKER),
    ...(typeof meta.continueUrl === 'string' && meta.continueUrl ? { continueUrl: meta.continueUrl } : {}),
    ...(typeof meta.continueLabel === 'string'
      ? { continueLabel: cleanText(meta.continueLabel, PAYWALL_LIMITS.label, CONTINUE_LABEL) }
      : {}),
    ...offerPart(meta.offer),
  };
};

/**
 * `{ offer }` when a candidate is a usable public offer (2.21), else `{}`.
 * @param {unknown} candidate - Offer from a teaser value or the renderer option.
 * @returns {{ offer?: object }} Part.
 */
const offerPart = (candidate) => {
  const offer = candidate === undefined ? null : cleanPublicOffer(candidate);
  return offer ? { offer } : {};
};

/**
 * Offer id of a value's break block (`data.offer`, 2.21), or ''.
 * @param {Array<object>} blocks - Flat blocks.
 * @returns {string} Id or ''.
 */
export const breakOfferId = (blocks) => {
  const block = (Array.isArray(blocks) ? blocks : []).find(isPaywallBlock);
  const id = block && isPlainObject(block.data) ? block.data.offer : '';
  return typeof id === 'string' && OFFER_ID.test(id) ? id : '';
};

/**
 * Teaser settings of the renderer option `teaser` (`true` or an object).
 * @param {unknown} value - Option.
 * @returns {{ marker: string, continueUrl?: string, continueLabel: string }|null} Settings or null (full output).
 */
export const cleanTeaserOption = (value) => {
  if (value === true) return { marker: TEASER_MARKER, continueLabel: CONTINUE_LABEL };
  if (!isPlainObject(value)) return null;
  return {
    marker: cleanText(value.marker, PAYWALL_LIMITS.marker, TEASER_MARKER),
    continueLabel: cleanText(value.continueLabel, PAYWALL_LIMITS.label, CONTINUE_LABEL),
    ...(typeof value.continueUrl === 'string' && value.continueUrl ? { continueUrl: value.continueUrl } : {}),
    ...offerPart(value.offer),
  };
};

/**
 * True when a value would be gated (it has a break, or the fallback cuts it).
 * @param {unknown} value - Field value.
 * @param {{ blocks?: number, words?: number }|null} [fallback] - Field fallback.
 * @returns {boolean} Result.
 */
export const isGatedValue = (value, fallback) => {
  if (teaserMetaOf(value)) return true;
  const data = normalizeEditorDataSafe(value);
  return Boolean(data && planPaywall(data.blocks, fallback));
};

/**
 * Builds the teaser of a field value: the free preview and the `paywall` key. A value without a
 * break that the fallback does not cut is returned unchanged with `info: null`. A value that is
 * already a teaser is returned unchanged with its info.
 * @param {unknown} value - Field value (stored, or resolved for output).
 * @param {{ fallback?: { blocks?: number, words?: number }|null, marker?: string, continueUrl?: string|null, continueLabel?: string, offer?: string, offers?: (id: string) => object|null }} [options] - Settings (2.21: `offer` is the field's default offer id, `offers` resolves an id to a public offer).
 * @returns {{ value: unknown, info: { gated: true, marker: string, preview: { blocks: number, words: number }, continueUrl?: string, continueLabel?: string }|null }} Result.
 */
export const teaserValue = (value, options = {}) => {
  const existing = teaserMetaOf(value);
  if (existing && isPlainObject(value)) return { value, info: /** @type {any} */ (value.paywall) };
  const data = normalizeEditorDataSafe(value);
  if (!data) return { value, info: null };
  const plan = planPaywall(data.blocks, options.fallback || null);
  if (!plan) return { value, info: null };
  const blocks = teaserBlocks(data.blocks, plan);
  // 2.21: the offer of the break block, else the field's default offer, resolved by the host.
  const offerId = breakOfferId(data.blocks) || (typeof options.offer === 'string' ? options.offer : '');
  const offer = offerId && typeof options.offers === 'function' ? offerPart(options.offers(offerId)) : {};
  const info = {
    gated: /** @type {true} */ (true),
    marker: cleanText(options.marker, PAYWALL_LIMITS.marker, TEASER_MARKER),
    preview: { blocks: blocks.length, words: blocks.reduce((sum, block) => sum + blockWords(block), 0) },
    ...(typeof options.continueUrl === 'string' && options.continueUrl
      ? { continueUrl: options.continueUrl }
      : {}),
    ...(typeof options.continueLabel === 'string'
      ? { continueLabel: cleanText(options.continueLabel, PAYWALL_LIMITS.label, CONTINUE_LABEL) }
      : {}),
    ...offer,
  };
  const out = { time: data.time, blocks, version: data.version };
  if (data.fieldKey) out.fieldKey = data.fieldKey;
  // 2.30: the AI provenance record describes the whole text, so the teaser keeps it.
  if (data.provenance) out.provenance = data.provenance;
  return { value: { ...out, paywall: info }, info };
};
