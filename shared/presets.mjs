/**
 * Field presets: per-field rules set in the Content-Type Builder (custom field
 * options) and enforced in three places with the same code: the editor (tool
 * set), the realtime server (structural rules on every update) and the
 * Document Service middleware (every rule on every write).
 *
 * Options (all optional, `attribute.options.<name>`):
 * - `preset`: 'full' (default when the option is missing) | 'article' | 'basic' | 'minimal' |
 *   'simple' (2.13: about the Strapi Blocks set plus tables, no advanced tools; the
 *   Content-Type Builder preselects it for new fields) | 'standard' (2.13: every block
 *   except raw HTML, every tool)
 * - `allowedBlocks`: comma-separated block names; replaces the preset's list
 * - `headingLevels`: "2-4" or "2,3,4"; replaces the preset's levels
 * - `maxBlocks`, `maxCharacters`: positive integers (0 or empty = no limit)
 * - `requireAlt`: images need an alternative text or the "decorative" flag
 * - `linkTargets`: 'all' (default) | 'internal' | 'external' | 'none'
 * - `disableAi`, `disableGrammar`, `disableCollaboration`, `publishGuard`: booleans
 * - 2.5, all off by default: `inlineColors` (text colour and highlight from the
 *   configured palette), `inlineScript` (superscript and subscript),
 *   `inlineAnnotations` (comma-separated annotation names, e.g. `abbreviation`)
 * - `allowedComponents` (2.5): comma-separated component uids editors may insert as
 *   component blocks (none = no component blocks); independent of the block list
 * - `aiActions` (2.9): comma-separated AI action keys the field offers (built-in names,
 *   `ask`, `proofread`, `clarity`, `style-guide`, owner-defined keys); empty = all
 */

import { isPlainObject, computeStats } from './editor-data.mjs';
import { parseInline, walkInlineElements, mapFootnoteNotes } from './render/inline.mjs';
import { activeBlocks } from './blocks/active.mjs';
import { registeredBlockOf, isBuiltInBlock } from './sanitize-policy.mjs';
import { columnsTextFields } from './columns.mjs';
import { activeAnnotations, ANNOTATION_NAME } from './blocks/annotations.mjs';
import { parseComponentList } from './components.mjs';
import { parseAiActionList } from './ai-actions.mjs';
import { PAYWALL_TYPE, paywallOffered } from './paywall.mjs';

/** Built-in block types (stored names). `mediaLib` only inserts `image` blocks. */
export const BUILTIN_BLOCKS = Object.freeze([
  'paragraph',
  'header',
  'list',
  'checklist',
  'quote',
  'warning',
  'alert',
  'toggle',
  'code',
  'codeFlask',
  'delimiter',
  'toc',
  'synced',
  'math',
  'columns',
  'table',
  'embed',
  'raw',
  'image',
  'simpleImage',
  'gallery',
  'video',
  'audio',
  'linkTool',
  'attaches',
  'personality',
  'button',
  // 2.23: sponsored content (a disclosed advertisement).
  'sponsored',
  'component',
]);

/** Inline tools and the tags they produce. Tags of tools a preset leaves out are unwrapped on save. */
export const INLINE_TOOL_TAGS = Object.freeze({
  bold: ['b', 'strong'],
  italic: ['i', 'em'],
  hyperlink: ['a'],
  marker: ['mark'],
  underline: ['u'],
  strikethrough: ['s'],
  inlineCode: ['code'],
  tooltip: ['span'],
  // 2.4: `<span data-mex-math>` and `<sup data-mex-footnote>`. A preset without the tool
  // unwraps math to its TeX source and removes footnote markers with their notes.
  inlineMath: ['span'],
  footnote: ['sup'],
});

export const INLINE_TOOLS = Object.freeze(Object.keys(INLINE_TOOL_TAGS));

/** The named presets. `blocks: null` means every block, custom blocks included. */
export const PRESETS = Object.freeze({
  full: Object.freeze({ blocks: null, inline: null, headingLevels: [1, 2, 3, 4, 5, 6] }),
  article: Object.freeze({
    blocks: Object.freeze([
      'paragraph',
      'header',
      'list',
      'checklist',
      'quote',
      'warning',
      'alert',
      'toggle',
      'code',
      'codeFlask',
      'delimiter',
      'toc',
      'synced',
      'math',
      'columns',
      'table',
      'embed',
      'image',
      'gallery',
      'video',
      'audio',
      'linkTool',
      'attaches',
      'button',
    ]),
    inline: null,
    headingLevels: [2, 3, 4],
  }),
  basic: Object.freeze({
    blocks: Object.freeze(['paragraph', 'header', 'list', 'quote', 'image', 'delimiter']),
    inline: Object.freeze(['bold', 'italic', 'underline', 'strikethrough', 'hyperlink']),
    headingLevels: [2, 3],
  }),
  minimal: Object.freeze({
    blocks: Object.freeze(['paragraph', 'list']),
    inline: Object.freeze(['bold', 'italic', 'hyperlink']),
    headingLevels: [],
  }),
  // 2.13: "Start as simple as Strapi Blocks, grow when you need to." The Strapi Blocks set
  // (paragraph, headings 1-6, lists, quote, code, image, links, bold/italic/underline/strike/
  // inline code) plus tables. Advanced tools are off (`SIMPLE_TOOLS`). `toolbox` lists the
  // blocks offered for new content; `code` stays allowed (imports and Blocks migrations write it)
  // but the toolbox offers one code block only.
  simple: Object.freeze({
    blocks: Object.freeze(['paragraph', 'header', 'list', 'quote', 'code', 'codeFlask', 'image', 'table']),
    inline: Object.freeze(['bold', 'italic', 'underline', 'strikethrough', 'inlineCode', 'hyperlink']),
    headingLevels: [1, 2, 3, 4, 5, 6],
    toolbox: Object.freeze(['paragraph', 'header', 'list', 'quote', 'codeFlask', 'image', 'table']),
  }),
  // 2.13: every block (custom blocks included) and every tool, without raw HTML.
  standard: Object.freeze({
    blocks: null,
    excludedBlocks: Object.freeze(['raw']),
    inline: null,
    headingLevels: [1, 2, 3, 4, 5, 6],
  }),
});

/** 2.13: preset the Content-Type Builder preselects for new fields (existing fields keep theirs). */
export const NEW_FIELD_PRESET = 'simple';

/**
 * 2.13: editor tools of a preset beyond the block and inline lists. The `simple` preset turns
 * every advanced tool off; the field options cannot turn them on again (switch the preset to
 * `standard` or `full` for that). `ai`, `grammar` and `collaboration` are also checked on the
 * server; the others only shape the editor UI.
 */
export const ADVANCED_TOOLS = Object.freeze([
  'ai',
  'grammar',
  'collaboration',
  'comments',
  'suggestions',
  'quality',
  'templates',
  'reuse',
  'publishedChanges',
  'focusMode',
  'export',
]);

export const PRESET_NAMES = Object.freeze(Object.keys(PRESETS));
export const LINK_TARGETS = Object.freeze(['all', 'internal', 'external', 'none']);

const BLOCK_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const MAX_LIMIT = 10000000;

/**
 * Parses a heading level list ("2-4", "2,3", "1, 3-5"). Invalid parts are ignored.
 * @param {unknown} value - Option value.
 * @returns {number[]|null} Sorted levels, or null when the option is empty or has no valid level.
 */
export const parseHeadingLevels = (value) => {
  if (typeof value === 'number' && Number.isInteger(value)) value = String(value);
  if (typeof value !== 'string' || !value.trim()) return null;
  const levels = new Set();
  for (const part of value.slice(0, 100).split(',')) {
    const range = /^\s*([1-6])\s*(?:-\s*([1-6])\s*)?$/.exec(part);
    if (!range) continue;
    const from = Number(range[1]);
    const to = range[2] ? Number(range[2]) : from;
    for (let level = Math.min(from, to); level <= Math.max(from, to); level += 1) levels.add(level);
  }
  return levels.size ? [...levels].sort((a, b) => a - b) : null;
};

/**
 * Parses a comma-separated list of block names.
 * @param {unknown} value - Option value.
 * @returns {string[]|null} Names, or null when the option is empty.
 */
export const parseBlockList = (value) => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const names = value
    .slice(0, 2000)
    .split(/[\s,;]+/)
    .map((name) => name.trim())
    .filter((name) => BLOCK_NAME.test(name));
  return names.length ? [...new Set(names)] : null;
};

/**
 * Bounded positive integer option (0 and empty mean "no limit").
 * @param {unknown} value - Option value.
 * @returns {number|null} Limit or null.
 */
const limitOf = (value) => {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value;
  return Number.isInteger(number) && number > 0 && number <= MAX_LIMIT ? number : null;
};

/**
 * @typedef {object} FieldPreset
 * @property {string} name - Preset name.
 * @property {string[]|null} blocks - Allowed block types, or null for all.
 * @property {string[]|null} inline - Allowed inline tools, or null for all.
 * @property {number[]} headingLevels - Allowed heading levels.
 * @property {number|null} maxBlocks - Block limit.
 * @property {number|null} maxCharacters - Character limit (visible text, as in the toolbar).
 * @property {boolean} requireAlt - Images need an alternative text or the decorative flag.
 * @property {'all'|'internal'|'external'|'none'} linkTargets - Allowed link destinations.
 * @property {boolean} ai - AI assistant allowed.
 * @property {boolean} grammar - Grammar check (LanguageTool) allowed; independent of `ai`.
 * @property {boolean} collaboration - Live collaboration allowed.
 * @property {boolean} publishGuard - Quality errors block publishing.
 * @property {boolean} restricted - True when any rule differs from the full preset.
 * @property {boolean} colors - 2.5: text colour and highlight tokens (option `inlineColors`).
 * @property {boolean} script - 2.5: superscript and subscript (option `inlineScript`).
 * @property {string[]} annotations - 2.5: annotation names listed in `inlineAnnotations`.
 * @property {string[]} components - 2.5: component uids allowed as component blocks (not part of `restricted`).
 * @property {string[]|null} aiActions - 2.9: AI action keys the field offers, null for all (not part of `restricted`).
 * @property {string[]} excludedBlocks - 2.13: block types left out of an otherwise open list (`standard`: raw).
 * @property {string[]|null} toolbox - 2.13: blocks offered for new content, null for every allowed block.
 * @property {boolean} simple - 2.13: the `simple` preset (calm toolbar, short More tools list).
 * @property {Record<string, boolean>} tools - 2.13: advanced editor tools (`ADVANCED_TOOLS`) the field offers.
 * @property {boolean} paywall - 2.20: the toolbox offers the paywall break (field option `paywall` is not `off`; not part of `restricted`).
 */

/**
 * Resolves the field options of a Magic Editor X attribute into a preset.
 * Unknown or invalid values fall back to the defaults, so a typo never locks
 * a field.
 * @param {unknown} options - `attribute.options`.
 * @returns {FieldPreset} Preset.
 */
export const resolveFieldPreset = (options) => {
  const source = isPlainObject(options) ? options : {};
  const name = PRESET_NAMES.includes(source.preset) ? source.preset : 'full';
  const base = PRESETS[name];
  const listed = parseBlockList(source.allowedBlocks);
  let blocks = listed || (base.blocks ? [...base.blocks] : null);
  // Code-registered blocks (custom block SDK) join the named presets their definition lists.
  if (!listed && blocks)
    for (const definition of activeBlocks())
      if (definition.presets.includes(name) && !blocks.includes(definition.name))
        blocks.push(definition.name);
  // A paragraph is the default block: it is always allowed.
  if (blocks && !blocks.includes('paragraph')) blocks = ['paragraph', ...blocks];
  const excludedBlocks = listed ? [] : [...(base.excludedBlocks || [])];
  let headingLevels = parseHeadingLevels(source.headingLevels) || [...base.headingLevels];
  if (blocks && !blocks.includes('header')) headingLevels = [];
  const linkTargets = LINK_TARGETS.includes(source.linkTargets) ? source.linkTargets : 'all';
  let inline = base.inline ? [...base.inline] : null;
  if (linkTargets === 'none') inline = (inline || [...INLINE_TOOLS]).filter((tool) => tool !== 'hyperlink');
  const simple = name === 'simple';
  const preset = {
    name,
    blocks,
    excludedBlocks,
    toolbox: !listed && base.toolbox ? [...base.toolbox] : null,
    simple,
    inline,
    headingLevels,
    maxBlocks: limitOf(source.maxBlocks),
    maxCharacters: limitOf(source.maxCharacters),
    requireAlt: source.requireAlt === true,
    linkTargets,
    ai: !simple && source.disableAi !== true,
    grammar: !simple && source.disableGrammar !== true,
    collaboration: !simple && source.disableCollaboration !== true,
    publishGuard: source.publishGuard === true,
    components: parseComponentList(source.allowedComponents),
    aiActions: parseAiActionList(source.aiActions),
  };
  preset.tools = Object.fromEntries(ADVANCED_TOOLS.map((tool) => [tool, !simple]));
  preset.tools.ai = preset.ai;
  preset.tools.grammar = preset.grammar;
  preset.tools.collaboration = preset.collaboration;
  preset.restricted = Boolean(
    preset.blocks ||
    preset.excludedBlocks.length ||
    preset.inline ||
    preset.headingLevels.length !== 6 ||
    preset.maxBlocks ||
    preset.maxCharacters ||
    preset.requireAlt ||
    preset.linkTargets !== 'all'
  );
  // 2.5: extra inline formatting, off unless the field turns it on (not part of `restricted`).
  preset.colors = source.inlineColors === true;
  preset.script = source.inlineScript === true;
  preset.annotations = parseAnnotationList(source.inlineAnnotations);
  // 2.20: the paywall break is offered only where the field turns the paywall on.
  preset.paywall = paywallOffered(source);
  return preset;
};

/**
 * Parses the `inlineAnnotations` option (comma list of annotation names).
 * @param {unknown} value - Option value.
 * @returns {string[]} Valid names (at most 50).
 */
export const parseAnnotationList = (value) => {
  if (typeof value !== 'string' || !value.trim()) return [];
  const names = value
    .slice(0, 2000)
    .split(/[\s,;]+/)
    .map((name) => name.trim().toLowerCase())
    .filter((name) => ANNOTATION_NAME.test(name));
  return [...new Set(names)].slice(0, 50);
};

/**
 * True when the preset allows a block type.
 * @param {FieldPreset} preset - Preset.
 * @param {string} type - Block type.
 * @returns {boolean} Allowed.
 */
export const isBlockAllowed = (preset, type) =>
  // 2.20: the paywall break belongs only to fields whose option "Paywall" is on, whatever the preset.
  type === PAYWALL_TYPE
    ? preset.paywall === true
    : type === 'paragraph' ||
      ((!preset.blocks || preset.blocks.includes(type)) &&
        !(Array.isArray(preset.excludedBlocks) && preset.excludedBlocks.includes(type)));

/**
 * 2.13: true when the editor offers a block type for new content (toolbox, paste). A preset's
 * `toolbox` narrows the allowed blocks; stored blocks of other allowed types stay editable.
 * @param {FieldPreset} preset - Preset.
 * @param {string} type - Block type.
 * @returns {boolean} Offered.
 */
export const isBlockOffered = (preset, type) =>
  isBlockAllowed(preset, type) &&
  (type === PAYWALL_TYPE || !Array.isArray(preset.toolbox) || preset.toolbox.includes(type));

/**
 * Inline tags a preset allows (for the sanitiser). `null` = every inline tag.
 * @param {FieldPreset} preset - Preset.
 * @returns {string[]|null} Tags.
 */
export const allowedInlineTags = (preset) => {
  if (!preset.inline) return null;
  const tags = new Set(['br']);
  for (const tool of preset.inline) for (const tag of INLINE_TOOL_TAGS[tool] || []) tags.add(tag);
  for (const tag of extraInlineTags(preset)) tags.add(tag);
  return [...tags].sort();
};

/** 2.5: tags of the option-driven inline formatting (not preset tool names). */
export const EXTRA_INLINE_TAGS = Object.freeze({
  colors: Object.freeze(['span', 'mark']),
  script: Object.freeze(['sup', 'sub']),
  annotations: Object.freeze(['span']),
});

/**
 * Tags the field's extra inline formatting adds (2.5).
 * @param {FieldPreset} preset - Preset.
 * @returns {string[]} Tags.
 */
const extraInlineTags = (preset) => [
  ...(preset.colors ? EXTRA_INLINE_TAGS.colors : []),
  ...(preset.script ? EXTRA_INLINE_TAGS.script : []),
  ...(preset.annotations && preset.annotations.length ? EXTRA_INLINE_TAGS.annotations : []),
];

/**
 * Annotation definitions a field offers (2.5): the names its
 * `inlineAnnotations` option lists plus definitions whose `presets` include
 * the field's preset, among the known definitions.
 * @param {FieldPreset} preset - Preset.
 * @param {Array<{ name: string, presets?: readonly string[] }>} [definitions] - Known definitions (default: this bundle's registry with the built-in abbreviation).
 * @returns {Array<object>} Definitions in registry order.
 */
export const enabledAnnotations = (preset, definitions = activeAnnotations()) =>
  definitions.filter(
    (definition) =>
      (preset.annotations || []).includes(definition.name) ||
      (Array.isArray(definition.presets) &&
        // 2.13: `standard` offers what `full` offers (it only leaves out raw HTML).
        (definition.presets.includes(preset.name) ||
          (preset.name === 'standard' && definition.presets.includes('full'))))
  );

/**
 * Inline policy of a field for the sanitisers (2.5): the allowed tags plus
 * the `canonicalInlineExtras` rules (footnotes, allowed colour and highlight
 * tokens, allowed annotations, tags that are allowed only in their special
 * form).
 * @param {FieldPreset} preset - Preset.
 * @param {{ palette?: { colors: Array<{ name: string }>, highlights: Array<{ name: string }> }|null, definitions?: object[] }} [context] - Normalised palette and known annotation definitions.
 * @returns {{ tags: string[]|null, footnotes: boolean, colors: string[], highlights: string[], annotations: Map<string, object>, plainTags: string[] }} Policy.
 */
export const inlinePolicy = (preset, context = {}) => {
  const palette = context.palette || null;
  const tags = allowedInlineTags(preset);
  const toolTags = new Set();
  if (preset.inline)
    for (const tool of preset.inline) for (const tag of INLINE_TOOL_TAGS[tool] || []) toolTags.add(tag);
  const plainTags = preset.inline
    ? [
        ...new Set([
          ...(preset.colors ? EXTRA_INLINE_TAGS.colors : []),
          ...(preset.annotations.length ? EXTRA_INLINE_TAGS.annotations : []),
        ]),
      ]
        .filter((tag) => !toolTags.has(tag))
        .sort()
    : [];
  return {
    tags,
    footnotes: !preset.inline || preset.inline.includes('footnote'),
    colors: preset.colors && palette ? palette.colors.map((token) => token.name) : [],
    highlights: preset.colors && palette ? palette.highlights.map((token) => token.name) : [],
    annotations: new Map(
      enabledAnnotations(preset, context.definitions || activeAnnotations()).map((definition) => [
        definition.name,
        definition,
      ])
    ),
    plainTags,
  };
};

/**
 * Collects the strings of a block's data that hold inline HTML (for link checks).
 * @param {unknown} value - Data value.
 * @param {string[]} out - Collector.
 * @param {number} [depth=0] - Depth.
 * @returns {string[]} Strings.
 */
const collectStrings = (value, out, depth = 0) => {
  if (depth > 12 || out.length > 5000) return out;
  if (typeof value === 'string') {
    // `&lt;a` is a link inside a footnote note (escaped in the attribute).
    if (value.includes('<a') || (value.includes('data-mex-note') && value.includes('&lt;a'))) out.push(value);
  } else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, out, depth + 1));
  else if (isPlainObject(value)) Object.values(value).forEach((item) => collectStrings(item, out, depth + 1));
  return out;
};

/**
 * Lists the links of one block: inline `<a>` elements plus link fields of link
 * blocks. Internal links carry `data-mex-uid`.
 * @param {{ type: string, data: object }} block - Block.
 * @returns {Array<'internal'|'external'>} Link kinds.
 */
export const blockLinkKinds = (block) => {
  const kinds = [];
  // Links in footnote notes count too (2.4; notes never hold entry references).
  for (const html of collectStrings(block.data, []))
    walkInlineElements(parseInline(html), (node) => {
      if (node.tag === 'a') kinds.push(node.attrs['data-mex-uid'] ? 'internal' : 'external');
    });
  const data = isPlainObject(block.data) ? block.data : {};
  if (
    ['linkTool', 'button', 'personality'].includes(block.type) &&
    typeof data.link === 'string' &&
    data.link
  )
    kinds.push('external');
  // URL fields of a code-registered block are external links.
  const definition = registeredBlockOf(block);
  if (definition) for (let i = 0; i < definition.urls(data).length; i += 1) kinds.push('external');
  return kinds;
};

/**
 * True when an image block (or every image of a gallery) has an alternative text or is marked decorative.
 * @param {{ type: string, data: object }} block - Block.
 * @returns {boolean|null} Result, or null when the block is not an image.
 */
export const imageHasAlt = (block) => {
  const data = isPlainObject(block.data) ? block.data : {};
  if (block.type === 'image') {
    if (data.decorative === true) return true;
    const file = isPlainObject(data.file) ? data.file : {};
    return typeof file.alt === 'string' && file.alt.trim() !== '';
  }
  if (block.type === 'simpleImage') {
    if (data.decorative === true) return true;
    return typeof data.alt === 'string' && data.alt.trim() !== '';
  }
  if (block.type === 'gallery' && isBuiltInBlock(block) && Array.isArray(data.images))
    return data.images.every(
      (item) =>
        !isPlainObject(item) ||
        item.decorative === true ||
        (isPlainObject(item.file) && typeof item.file.alt === 'string' && item.file.alt.trim() !== '')
    );
  return null;
};

/**
 * Checks the structural rules of one block (used on every realtime update and on save).
 * @param {FieldPreset} preset - Preset.
 * @param {{ type: string, data: object }} block - Block.
 * @returns {{ code: string, params?: object }|null} First violation or null.
 */
export const checkBlockStructure = (preset, block) => {
  if (!block || typeof block.type !== 'string') return null;
  // 2.5: a component block is allowed when the field lists its component (any preset).
  if (block.type === 'component' && isBuiltInBlock(block)) {
    const uid = block.data && typeof block.data.uid === 'string' ? block.data.uid : '';
    const components = Array.isArray(preset.components) ? preset.components : [];
    return components.includes(uid) ? null : { code: 'COMPONENT_NOT_ALLOWED', params: { uid } };
  }
  if (!isBlockAllowed(preset, block.type)) return { code: 'BLOCK_NOT_ALLOWED', params: { type: block.type } };
  if (block.type === 'header') {
    const level = Number(block.data && block.data.level);
    if (!preset.headingLevels.includes(level)) return { code: 'HEADING_LEVEL', params: { level } };
  }
  // 2.6: heading items of a columns block follow the field's heading levels too.
  if (block.type === 'columns' && isBuiltInBlock(block))
    for (const field of columnsTextFields(block.data)) {
      if (field.item.type !== 'heading') continue;
      const level = Number(field.item.level);
      if (!preset.headingLevels.includes(level)) return { code: 'HEADING_LEVEL', params: { level } };
    }
  if (preset.linkTargets !== 'all') {
    for (const kind of blockLinkKinds(block)) {
      if (preset.linkTargets === 'none' || kind !== preset.linkTargets)
        return { code: 'LINK_NOT_ALLOWED', params: { kind } };
    }
  }
  return null;
};

/**
 * @typedef {object} PresetViolation
 * @property {string} code - BLOCK_NOT_ALLOWED | HEADING_LEVEL | LINK_NOT_ALLOWED | ALT_REQUIRED | TOO_MANY_BLOCKS | TOO_MANY_CHARACTERS | COMPONENT_NOT_ALLOWED (2.5).
 * @property {string|null} blockId - Block id, or null for document-level rules.
 * @property {number|null} index - Block index.
 * @property {object} [params] - Values for the message (type, level, kind, max, count).
 */

/**
 * Checks a normalised document against a preset. Deterministic; at most 200
 * violations are returned.
 * @param {{ blocks: Array<{ id: string, type: string, data: object }> }|null} data - Normalised, sanitised document.
 * @param {FieldPreset} preset - Preset.
 * @returns {PresetViolation[]} Violations (empty when the content matches).
 */
export const checkPreset = (data, preset) => {
  const violations = [];
  if (!data || !Array.isArray(data.blocks)) return violations;
  data.blocks.forEach((block, index) => {
    if (violations.length >= 200) return;
    const structural = checkBlockStructure(preset, block);
    if (structural) violations.push({ ...structural, blockId: block.id, index });
    else if (preset.requireAlt && imageHasAlt(block) === false)
      violations.push({ code: 'ALT_REQUIRED', blockId: block.id, index });
  });
  if (preset.maxBlocks && data.blocks.length > preset.maxBlocks)
    violations.push({
      code: 'TOO_MANY_BLOCKS',
      blockId: null,
      index: null,
      params: { max: preset.maxBlocks, count: data.blocks.length },
    });
  if (preset.maxCharacters) {
    const { characters } = computeStats(data);
    if (characters > preset.maxCharacters)
      violations.push({
        code: 'TOO_MANY_CHARACTERS',
        blockId: null,
        index: null,
        params: { max: preset.maxCharacters, count: characters },
      });
  }
  return violations.slice(0, 200);
};

/**
 * Nearest allowed heading level (the deeper one on a tie).
 * @param {number} level - Level.
 * @param {number[]} levels - Allowed levels (sorted).
 * @returns {number|null} Level, or null when no heading is allowed.
 */
export const nearestHeadingLevel = (level, levels) => {
  if (!levels.length) return null;
  let best = levels[0];
  for (const candidate of levels) {
    const distance = Math.abs(candidate - level);
    const bestDistance = Math.abs(best - level);
    if (distance < bestDistance || (distance === bestDistance && candidate > best)) best = candidate;
  }
  return best;
};

/**
 * Unwraps `<a>` elements whose kind is not allowed (keeps their text).
 * @param {string} html - Inline HTML (already sanitised).
 * @param {(internal: boolean) => boolean} keep - Whether to keep a link.
 * @returns {string} HTML.
 */
const unwrapLinks = (html, keep) =>
  html.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (match, attrs, inner) =>
    keep(/\bdata-mex-uid=/.test(attrs)) ? match : inner
  );

/**
 * Applies the automatic fixes for structural violations: headings move to the
 * nearest allowed level (or become paragraphs), text blocks of disallowed types
 * become paragraphs, other disallowed blocks are removed, links that are not
 * allowed keep only their text. Limits and missing alternative texts need the
 * author and are left alone.
 * @param {{ time?: number, version?: string, blocks: Array<{ id: string, type: string, data: object, tunes?: object }> }} data - Normalised document.
 * @param {FieldPreset} preset - Preset.
 * @returns {{ data: object, fixed: number, removed: number }} New document and counts.
 */
export const fixPresetViolations = (data, preset) => {
  if (!data || !Array.isArray(data.blocks)) return { data, fixed: 0, removed: 0 };
  let fixed = 0;
  let removed = 0;
  const keepLink = (internal) =>
    preset.linkTargets === 'all' ||
    (preset.linkTargets === 'internal' && internal) ||
    (preset.linkTargets === 'external' && !internal);
  const fixStrings = (value, depth = 0) => {
    if (depth > 12) return value;
    if (typeof value === 'string') {
      const fixed = value.includes('<a') ? unwrapLinks(value, keepLink) : value;
      // Links inside footnote notes (2.4) are escaped in an attribute; fix them through the parser.
      return mapFootnoteNotes(fixed, (note) => (note.includes('<a') ? unwrapLinks(note, keepLink) : note));
    }
    if (Array.isArray(value)) return value.map((item) => fixStrings(item, depth + 1));
    if (isPlainObject(value)) {
      const out = {};
      for (const [key, item] of Object.entries(value)) out[key] = fixStrings(item, depth + 1);
      return out;
    }
    return value;
  };
  const blocks = [];
  for (const block of data.blocks) {
    const violation = checkBlockStructure(preset, block);
    if (!violation) {
      blocks.push(block);
      continue;
    }
    fixed += 1;
    let next = { ...block, data: fixStrings(block.data) };
    if (violation.code === 'HEADING_LEVEL' && block.type === 'columns') {
      // 2.6: heading items move to the nearest allowed level, or become paragraphs.
      next = { ...next, data: fixColumnHeadings(next.data, preset.headingLevels) };
    } else if (violation.code === 'HEADING_LEVEL') {
      const level = nearestHeadingLevel(Number(block.data && block.data.level) || 2, preset.headingLevels);
      next =
        level === null
          ? { id: block.id, type: 'paragraph', data: { text: (next.data && next.data.text) || '' } }
          : { ...next, data: { ...next.data, level } };
    } else if (violation.code === 'BLOCK_NOT_ALLOWED') {
      const text = textOfBlock(next);
      if (text === null) {
        removed += 1;
        continue;
      }
      next = { id: block.id, type: 'paragraph', data: { text } };
    } else if (['linkTool', 'button', 'personality'].includes(block.type) && !keepLink(false)) {
      removed += 1;
      continue;
    }
    if (checkBlockStructure(preset, next)) {
      removed += 1;
      continue;
    }
    blocks.push(next);
  }
  return { data: { ...data, blocks }, fixed, removed };
};

/**
 * Heading items of columns data moved to the nearest allowed level (paragraphs when none is allowed).
 * @param {object} data - Columns block data.
 * @param {number[]} levels - Allowed heading levels.
 * @returns {object} New data.
 */
const fixColumnHeadings = (data, levels) => ({
  ...data,
  columns: (Array.isArray(data.columns) ? data.columns : []).map((column) =>
    isPlainObject(column) && Array.isArray(column.items)
      ? {
          ...column,
          items: column.items.map((item) => {
            if (!isPlainObject(item) || item.type !== 'heading') return item;
            const level = nearestHeadingLevel(Number(item.level) || 3, levels);
            if (level !== null) return { ...item, level };
            const { level: _level, ...rest } = item;
            return { ...rest, type: 'paragraph' };
          }),
        }
      : column
  ),
});

/**
 * Inline text of a block that can become a paragraph, or null.
 * @param {{ type: string, data: object }} block - Block.
 * @returns {string|null} Inline HTML.
 */
const textOfBlock = (block) => {
  const data = isPlainObject(block.data) ? block.data : {};
  if (['header', 'quote', 'toggle'].includes(block.type) && typeof data.text === 'string') return data.text;
  // 2.6: a columns block becomes one paragraph with its items in reading order.
  if (block.type === 'columns')
    return columnsTextFields(data)
      .map((field) => field.value)
      .filter(Boolean)
      .join('<br>');
  if (block.type === 'warning') return [data.title, data.message].filter(Boolean).join('<br>');
  if (block.type === 'alert' && typeof data.message === 'string') return data.message;
  if ((block.type === 'code' || block.type === 'codeFlask') && typeof data.code === 'string')
    return data.code
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br>');
  if (block.type === 'list' || block.type === 'checklist') {
    const items = [];
    const walk = (list, depth = 0) => {
      if (!Array.isArray(list) || depth > 12) return;
      for (const item of list) {
        if (typeof item === 'string') items.push(item);
        else if (isPlainObject(item)) {
          const text = typeof item.content === 'string' ? item.content : item.text;
          if (typeof text === 'string') items.push(text);
          walk(item.items, depth + 1);
        }
      }
    };
    walk(data.items);
    return items.join('<br>');
  }
  return null;
};
