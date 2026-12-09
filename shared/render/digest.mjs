/**
 * Agent-ready digest of a Magic Editor X value (2.16): everything a crawler,
 * search index or LLM pipeline needs from one field in one object, built from
 * the same renderers as `?mex=html|text|markdown`, so it is safe for
 * untrusted stored content and deterministic.
 *
 * - `markdown` and `text`: the `renderMarkdown` / `renderText` output.
 * - `outline`: headings in document order with the stable HTML anchor
 *   (`mex-h-<blockId>`, the id `renderHtml` writes) and the GitHub-style slug
 *   that Markdown pipelines assign.
 * - `stats`: blocks, words, characters, reading minutes and an approximate
 *   token count of the Markdown (characters / 4, the usual rule of thumb for
 *   English text; real tokenisers differ by model and language).
 * - `links` and `media`: the links and media of the rendered output (after
 *   URL validation, so only URLs the renderers would write), de-duplicated.
 * - `faq`: question/answer pairs from toggle blocks whose title is a question
 *   (ends with `?`); the blocks inside are the answer. Other toggles are not
 *   listed, so a "Details" toggle never becomes FAQ markup.
 * - `structuredData`: schema.org properties to merge into the host's own
 *   JSON-LD (`article`: `wordCount`, `timeRequired`, `image`) and an
 *   `FAQPage` node when the value has toggles. The host owns `@type`,
 *   `headline`, `author` and dates; the field cannot know them.
 *
 * No dependencies, no Node built-ins (runs in browsers and edge runtimes).
 */

import { createTreeBuilder } from './tree.mjs';
import { renderMarkdown } from './markdown.mjs';
import { renderText } from './text.mjs';
import { createSlugAllocator, HEADING_ID_PREFIX } from '../toc.mjs';
import { PAYWALL_TYPE, PAYWALLED_CLASS } from '../paywall.mjs';
import { sponsoredDisclosure } from '../agentic/sponsored.mjs';
import { HIDE_TEASER_END } from './common.mjs';
import { cleanProvenance, renderLabelOf, schemaOrgSourceType, DIGITAL_SOURCE_TYPES } from '../provenance.mjs';

/** Shape version of the digest object; raised only for incompatible changes. */
export const DIGEST_VERSION = 1;
/** Default reading speed (silent reading of non-fiction, Brysbaert 2019: 238 wpm; rounded down). */
export const WORDS_PER_MINUTE = 230;
/** Most entries per list (`outline`, `links`, `media`, `faq`). */
export const MAX_DIGEST_ITEMS = 200;
/** Longest text of one outline, link or FAQ entry (characters). */
const MAX_ITEM_TEXT = 500;
/** Longest FAQ answer (characters). */
const MAX_ANSWER_TEXT = 5000;

const HEADING_TAGS = Object.freeze({ h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 });
const MEDIA_TAGS = Object.freeze({ video: 'video', audio: 'audio' });
const BLOCK_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Words: runs of letters, marks and digits with inner apostrophes or hyphens (Unicode aware, linear). */
const WORD = /[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;

/** Inline formatting elements whose text joins the surrounding text without a space. */
const INLINE_TAGS = new Set([
  'a',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'del',
  'mark',
  'code',
  'sub',
  'sup',
  'abbr',
  'kbd',
  'small',
  'span',
]);

/**
 * Whether an element is inline formatting (link cards use spans for their title and description lines).
 * @param {{ tag: string, attrs?: object }} node - Element.
 * @returns {boolean} True for inline formatting.
 */
const isInlineElement = (node) =>
  INLINE_TAGS.has(node.tag) &&
  !(node.tag === 'span' && /\bmex-link-/.test(String((node.attrs && node.attrs.class) || '')));

/**
 * Generated navigation the digest leaves out: the table of contents (it repeats the outline),
 * the footnote list and footnote reference markers.
 * @param {{ attrs?: object }} node - Element.
 * @returns {boolean} True to skip the element and its children.
 */
const isGenerated = (node) =>
  /\bmex-(toc|footnotes|footnote-ref|teaser)\b/.test(String((node.attrs && node.attrs.class) || ''));

/** A toggle title that asks a question (`?`, Greek `;`, Arabic `؟`, full-width `？`) is a FAQ question. */
const QUESTION_END = /[?？؟;]$/;

/**
 * Text of render nodes (block wrappers included), without footnote markers' numbers changed.
 * @param {Array<object>} nodes - Nodes.
 * @returns {string} Text.
 */
const textOf = (nodes) => {
  let out = '';
  const walk = (list, depth) => {
    if (depth > 200) return;
    for (const node of list || []) {
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'text') out += node.value;
      else if (node.type === 'element' && isGenerated(node)) continue;
      else if (node.type === 'element' || node.type === 'block') {
        const separate = node.type === 'block' || (node.type === 'element' && !isInlineElement(node));
        if (node.type === 'element' && node.tag === 'br') out += ' ';
        if (separate) out += ' ';
        walk(node.children, depth + 1);
        if (separate) out += ' ';
      }
    }
  };
  walk(nodes, 0);
  return out;
};

/**
 * Collapses whitespace and cuts a text to a length.
 * @param {string} text - Text.
 * @param {number} max - Length.
 * @returns {string} Clean text.
 */
const clip = (text, max) => {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

/**
 * Kind of a link target as the renderer wrote it.
 * @param {string} href - Validated href.
 * @returns {'external'|'relative'|'fragment'|'mailto'|'tel'|'other'} Kind.
 */
const linkKind = (href) => {
  if (href.startsWith('#')) return 'fragment';
  if (/^https?:\/\//i.test(href)) return 'external';
  if (/^mailto:/i.test(href)) return 'mailto';
  if (/^tel:/i.test(href)) return 'tel';
  if (href.startsWith('/') || !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href)) return 'relative';
  return 'other';
};

/**
 * ISO 8601 duration of whole minutes (`PT5M`).
 * @param {number} minutes - Minutes.
 * @returns {string} Duration.
 */
const isoMinutes = (minutes) => `PT${minutes}M`;

/**
 * The `provenance` key of a digest (2.30) from the render option: origin, review, the IPTC term
 * and the visible label when the site shows one. Null without an origin.
 * @param {unknown} option - `options.provenance` (a `describeProvenance` result).
 * @returns {{ origin: string, editoriallyReviewed: boolean, reviewedAt?: string, digitalSourceType?: string, label?: string }|null} Key.
 */
const digestProvenance = (option) => {
  const record = cleanProvenance(option);
  if (!record) return null;
  const out = { origin: record.origin, editoriallyReviewed: record.editoriallyReviewed };
  if (record.reviewedAt) out.reviewedAt = record.reviewedAt;
  const source = DIGITAL_SOURCE_TYPES[record.origin];
  if (source) out.digitalSourceType = source.iptc;
  const label = renderLabelOf(option);
  if (label) out.label = label.label;
  return out;
};

/**
 * Builds the digest of a stored field value (the core; `renderDigest` in
 * `../agentic/digest.mjs` adds the optional 2.21 `agentic` key on top).
 * @param {unknown} value - Stored field value (or a `?mex=json` value).
 * @param {import('../../types/render').RenderOptions & { wordsPerMinute?: number }} [options] - Render options (links,
 *   media, math, overrides, ...) plus `wordsPerMinute` (default 230).
 * @param {{ markdown?: object, text?: object, tree?: object }} [perFormat] - Internal: options merged per output
 *   (the server passes its per-format overrides of embedded entries).
 * @returns {import('../../types/render').MagicEditorXDigest} Digest (empty lists and zero counts for an empty value).
 */
export const buildDigest = (value, options = {}, perFormat = {}) => {
  const base = options && typeof options === 'object' ? options : {};
  const { wordsPerMinute: wpmOption, agentic: _agentic, ...renderOptions } = base;
  const wpm =
    Number.isFinite(wpmOption) && wpmOption >= 50 && wpmOption <= 1000
      ? Math.floor(wpmOption)
      : WORDS_PER_MINUTE;
  const markdown = renderMarkdown(value, { ...renderOptions, ...(perFormat.markdown || {}) });
  const text = renderText(value, { ...renderOptions, ...(perFormat.text || {}) });
  // 2.20: counts leave out the teaser end (marker and continue link); 2.30: and the AI label.
  const countedText = renderText(value, {
    ...renderOptions,
    ...(perFormat.text || {}),
    provenance: undefined,
    [HIDE_TEASER_END]: true,
  });
  // Heading ids always on, so the outline anchors match `renderHtml(value, { headingIds: true })`.
  const { nodes } = createTreeBuilder(value, {
    ...renderOptions,
    ...(perFormat.tree || {}),
    provenance: undefined,
    headingIds: true,
  });

  const outline = [];
  const links = new Map();
  const media = new Map();
  const faq = [];
  // 2.23: disclosed sponsored blocks (only present in the digest when there is one).
  const sponsored = [];
  const slugOf = createSlugAllocator();
  let blocks = 0;
  let teaser = null;
  let paywalled = false;

  const addMedia = (type, url, extra, blockId) => {
    if (typeof url !== 'string' || !url || media.has(url) || media.size >= MAX_DIGEST_ITEMS) return;
    media.set(url, { type, url, ...extra, blockId });
  };

  /**
   * Walks render nodes; `blockId` is the id of the nearest top-level or nested block.
   * @param {Array<object>} list - Nodes.
   * @param {string|null} blockId - Current block id.
   * @param {number} depth - Nesting depth.
   * @param {boolean} topLevel - Whether `list` is the top-level block list.
   */
  const walk = (list, blockId, depth, topLevel, block = null) => {
    if (depth > 200) return;
    for (const node of list || []) {
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'block') {
        // 2.20: the block that ends a teaser is not content.
        if (node.block && node.block.type === PAYWALL_TYPE) {
          if (topLevel && node.block.teaser) teaser = node.block.teaser;
          continue;
        }
        if (topLevel) blocks += 1;
        const id =
          node.block && typeof node.block.id === 'string' && BLOCK_ID.test(node.block.id)
            ? node.block.id
            : null;
        walk(node.children, id || blockId, depth + 1, false, node.block || null);
        continue;
      }
      if (node.type !== 'element' || isGenerated(node)) continue;
      const attrs = node.attrs || {};
      if (topLevel && node.tag === 'div' && attrs.class === PAYWALLED_CLASS) {
        // The gated part of full output: its blocks count like top-level blocks.
        paywalled = true;
        walk(node.children, blockId, depth + 1, true);
        continue;
      }
      if (
        node.tag === 'aside' &&
        attrs['data-mex-sponsored'] !== undefined &&
        block &&
        block.type === 'sponsored' &&
        sponsored.length < MAX_DIGEST_ITEMS
      ) {
        const d = block.data || {};
        sponsored.push({
          blockId,
          disclosure: sponsoredDisclosure(d),
          advertiser: d.advertiser,
          ...(d.sponsor ? { sponsor: d.sponsor } : {}),
          ...(d.campaignId ? { campaignId: d.campaignId } : {}),
          headline: d.headline,
          ...(d.url ? { url: d.url } : {}),
          ...(d.affiliate === true ? { affiliate: true } : {}),
        });
      }
      const level = HEADING_TAGS[node.tag];
      if (level && outline.length < MAX_DIGEST_ITEMS) {
        const headingText = clip(textOf(node.children), MAX_ITEM_TEXT);
        if (headingText) {
          const anchor =
            typeof attrs.id === 'string' && attrs.id.startsWith(HEADING_ID_PREFIX) ? attrs.id : null;
          outline.push({ level, text: headingText, blockId, anchor, slug: slugOf(headingText) });
        }
      }
      const download = node.tag === 'a' && attrs.download !== undefined && attrs.download !== false;
      if (node.tag === 'a' && !download && typeof attrs.href === 'string' && attrs.href) {
        const href = attrs.href;
        if (!links.has(href) && links.size < MAX_DIGEST_ITEMS)
          links.set(href, {
            href,
            text: clip(textOf(node.children), MAX_ITEM_TEXT),
            kind: linkKind(href),
            blockId,
            // 2.23: links of sponsored content (rel="sponsored").
            ...(/\bsponsored\b/.test(String(attrs.rel || '')) ? { sponsored: true } : {}),
          });
      }
      if (node.tag === 'img' && typeof attrs.src === 'string') {
        const alt = typeof attrs.alt === 'string' ? clip(attrs.alt, MAX_ITEM_TEXT) : '';
        // Images the renderer marks as decorative (`alt=""`) or that decorate a link preview card.
        const decorative =
          alt === '' ||
          /\bmex-(link-image|personality-photo|sponsored-image)\b/.test(String(attrs.class || ''));
        addMedia('image', attrs.src, { alt, decorative, ...dimensions(attrs) }, blockId);
      }
      if (MEDIA_TAGS[node.tag]) {
        const src = typeof attrs.src === 'string' ? attrs.src : sourceOf(node.children);
        if (src) addMedia(MEDIA_TAGS[node.tag], src, {}, blockId);
        // The fallback link inside the player is not a link of the content.
        continue;
      }
      if (node.tag === 'details' && faq.length < MAX_DIGEST_ITEMS) {
        const [summary, ...rest] = (node.children || []).filter(
          (child) => child && (child.type === 'element' || child.type === 'block' || child.type === 'text')
        );
        if (summary && summary.type === 'element' && summary.tag === 'summary') {
          const question = clip(textOf(summary.children), MAX_ITEM_TEXT);
          const answer = clip(textOf(rest), MAX_ANSWER_TEXT);
          if (question && answer && QUESTION_END.test(question)) faq.push({ question, answer, blockId });
        }
      }
      if (download && typeof attrs.href === 'string')
        addMedia('file', attrs.href, { name: clip(textOf(node.children), MAX_ITEM_TEXT) }, blockId);
      walk(node.children, blockId, depth + 1, false, block);
    }
  };
  walk(nodes, null, 0, true);

  const words = (countedText.match(WORD) || []).length;
  const characters = countedText.replace(/\s+/g, ' ').trim().length;
  const readingMinutes = words ? Math.max(1, Math.round(words / wpm)) : 0;
  const mediaList = [...media.values()];
  const images = mediaList.filter((item) => item.type === 'image' && !item.decorative);

  const article = {};
  if (words) {
    article.wordCount = words;
    article.timeRequired = isoMinutes(readingMinutes);
  }
  // 2.30: how AI contributed (option `provenance`: the server's description of the value).
  const provenance = digestProvenance(base.provenance);
  const sourceType = schemaOrgSourceType(provenance);
  if (sourceType) article.digitalSourceType = sourceType;
  if (images.length)
    article.image = images.map((item) => ({
      '@type': 'ImageObject',
      contentUrl: item.url,
      ...(item.alt ? { description: item.alt } : {}),
      ...(item.width ? { width: item.width } : {}),
      ...(item.height ? { height: item.height } : {}),
    }));

  // 2.20: Google's paywalled-content properties. A teaser has no gated part in the page, so only
  // `isAccessibleForFree`; full output with a gated part also names it (`hasPart`, `.mex-paywalled`).
  if (teaser || paywalled) article.isAccessibleForFree = false;
  if (paywalled)
    article.hasPart = [
      { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: `.${PAYWALLED_CLASS}` },
    ];
  const paywall = teaser
    ? {
        gated: true,
        preview: { blocks, words },
        ...(teaser.continueUrl ? { continueUrl: teaser.continueUrl } : {}),
        // 2.21: the public paywall offer (config `paywall.offers`), as the teaser carries it.
        ...(teaser.offer ? { offer: teaser.offer } : {}),
      }
    : paywalled
      ? { gated: false }
      : null;

  return {
    version: DIGEST_VERSION,
    markdown,
    text,
    outline,
    stats: {
      blocks,
      words,
      characters,
      readingMinutes,
      approxTokens: Math.ceil(markdown.length / 4),
    },
    links: [...links.values()],
    media: mediaList,
    faq,
    paywall,
    ...(sponsored.length ? { sponsored } : {}),
    ...(provenance ? { provenance } : {}),
    structuredData: {
      article,
      faqPage: faq.length
        ? {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: faq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: { '@type': 'Answer', text: item.answer },
            })),
          }
        : null,
    },
  };
};

/**
 * Width and height attributes of an image as numbers.
 * @param {Record<string, unknown>} attrs - Attributes.
 * @returns {{ width?: number, height?: number }} Dimensions.
 */
const dimensions = (attrs) => {
  const out = {};
  const width = Number(attrs.width);
  const height = Number(attrs.height);
  if (Number.isInteger(width) && width > 0) out.width = width;
  if (Number.isInteger(height) && height > 0) out.height = height;
  return out;
};

/**
 * `src` of the first `<source>` child of a media element.
 * @param {Array<object>} children - Children.
 * @returns {string|null} URL.
 */
const sourceOf = (children) => {
  for (const child of children || []) {
    if (child && child.type === 'element' && child.tag === 'source' && typeof child.attrs?.src === 'string')
      return child.attrs.src;
  }
  return null;
};
