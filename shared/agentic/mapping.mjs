/**
 * Universal block mapping of the agentic layer (MAW 1.0): one entry per block type that turns a
 * prepared block (cleaned by the shared content policy, see `render/common.mjs`) into a semantic
 * block: `{ id, type, presentation: { preferred, alternatives }, text, ...data }`.
 *
 * - `text` is always present: the plain-text fallback of the block, usable when the receiving
 *   assistant cannot present anything richer.
 * - Presentation values are descriptive hints, never instructions. An editor may choose another
 *   presentation for some types through the block's "agentic" tune (`TUNE_PRESENTATIONS`).
 * - Actions (buttons, downloads) are only produced from URLs that pass `cleanActionUrl`.
 * - Blocks without visible content, raw HTML, the table of contents and delimiters are left out.
 * - Custom blocks can add their own mapping with `registerAgenticMapping(type, map)`; without one
 *   they become `custom` blocks with their text.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { isPlainObject } from '../editor-data.mjs';
import { inlineToText } from '../render/inline.mjs';
import { resolveMedia, scalarFields } from '../render/common.mjs';
import { cleanActionUrl } from './urls.mjs';
import { agenticOffer } from './offers.mjs';
import {
  sponsoredDisclosure,
  sponsoredBy,
  sponsoredAffiliateText,
  sponsoredOffer,
  sponsoredPriceLine,
  DEFAULT_SPONSORED_CTA,
} from './sponsored.mjs';
import {
  TUNE_PRESENTATIONS,
  BUTTON_ACTIONS,
  MAX_BLOCK_TEXT,
  MAX_CODE,
  MAX_TABLE_ROWS,
  MAX_TABLE_COLS,
  MAX_LABEL,
  MAX_TITLE,
} from './constants.mjs';

/**
 * Collapses whitespace and bounds a text.
 * @param {unknown} text - Text.
 * @param {number} [max] - Longest length.
 * @returns {string} Clean text.
 */
export const clipText = (text, max = MAX_BLOCK_TEXT) => {
  // Runs of spaces collapse, but indentation at the start of a line (nested lists) is kept.
  const clean = String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\t\r\f\v]/g, ' ')
    .replace(/(\S) {2,}/g, '$1 ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
};

/** Plain text of inline HTML, one line. */
const line = (html, max = MAX_BLOCK_TEXT) =>
  clipText(inlineToText(String(html || '')).replace(/\s+/g, ' '), max);

/**
 * Presentation object: the editor's tune choice when it is allowed for the type, else the default.
 * @param {string} semantic - Semantic type.
 * @param {string} preferred - Default presentation.
 * @param {string[]} alternatives - Alternatives (always end with `text`).
 * @param {object|undefined} tunes - Clean tunes.
 * @returns {{ preferred: string, alternatives: string[] }} Presentation.
 */
const presentation = (semantic, preferred, alternatives, tunes) => {
  const chosen = tunes && tunes.agenticTune && tunes.agenticTune.presentation;
  const allowed = TUNE_PRESENTATIONS[semantic] || [];
  const first = typeof chosen === 'string' && allowed.includes(chosen) ? chosen : preferred;
  const rest = [preferred, ...alternatives, 'text'].filter(
    (item, index, all) => item !== first && all.indexOf(item) === index
  );
  return { preferred: first, alternatives: rest };
};

/**
 * Items of a list block as semantic items (nested up to 12 levels).
 * @param {Array} items - Clean items.
 * @param {number} depth - Depth.
 * @returns {Array<{ text: string, checked?: boolean, items?: Array }>} Items.
 */
const listItemsOf = (items, depth = 0) =>
  (Array.isArray(items) ? items : []).slice(0, 500).map((item) => {
    if (typeof item === 'string') return { text: line(item) };
    const out = { text: line(item.content) };
    if (item.meta && typeof item.meta.checked === 'boolean') out.checked = item.meta.checked;
    if (depth < 12 && Array.isArray(item.items) && item.items.length)
      out.items = listItemsOf(item.items, depth + 1);
    return out;
  });

/**
 * Text lines of semantic list items.
 * @param {Array} items - Semantic items.
 * @param {boolean} ordered - Numbered.
 * @param {number} depth - Depth.
 * @returns {string[]} Lines.
 */
const listLines = (items, ordered, depth = 0) =>
  items.flatMap((item, index) => {
    const mark = item.checked === true ? '[x] ' : item.checked === false ? '[ ] ' : '';
    const bullet = ordered ? `${index + 1}.` : '-';
    return [
      `${'  '.repeat(depth)}${bullet} ${mark}${item.text}`,
      ...(item.items ? listLines(item.items, ordered, depth + 1) : []),
    ];
  });

/**
 * Builds an action, or null when the URL is not allowed.
 * @param {string} type - Action type.
 * @param {string} label - Label.
 * @param {string} url - URL.
 * @param {object} ctx - Mapping context (`urls`).
 * @returns {{ type: string, label: string, url: string, method: 'GET', requiresUserInteraction: true }|null} Action.
 */
export const makeAction = (type, label, url, ctx) => {
  const href = cleanActionUrl(url, ctx.urls);
  if (!href) return null;
  return {
    type,
    label: clipText(label, MAX_LABEL) || href,
    url: href,
    method: 'GET',
    requiresUserInteraction: true,
  };
};

/**
 * Image object of a clean Media Library file (after the caller's media hook).
 * @param {object} file - Clean file.
 * @param {object} extra - `alt`, `caption`, `decorative`.
 * @param {object} ctx - Context.
 * @returns {object|null} Image or null.
 */
const imageOf = (file, extra, ctx) => {
  const url = cleanActionUrl(file && file.url, ctx.urls);
  if (!url) return null;
  const out = { url };
  const alt = clipText(extra.alt || (file && file.alt) || '', MAX_TITLE);
  if (alt && !extra.decorative) out.alt = alt;
  if (extra.decorative) out.decorative = true;
  const caption = line(extra.caption || '');
  if (caption) out.caption = caption;
  if (file && Number.isInteger(file.width) && file.width > 0) out.width = file.width;
  if (file && Number.isInteger(file.height) && file.height > 0) out.height = file.height;
  return out;
};

/** Registered mappings of custom block types (`registerAgenticMapping`). */
const CUSTOM = new Map();

/**
 * Mappings of the built-in block types. Each receives the prepared block and the context and
 * returns the type-specific part of the semantic block (with `text`), or null to leave it out.
 * @type {Record<string, (b: object, ctx: object) => object|null>}
 */
const BUILT_IN = {
  header: (b) => {
    const text = line(b.data.text, MAX_TITLE);
    if (!text) return null;
    return {
      type: 'heading',
      level: b.data.level,
      ...(b.anchor ? { anchor: b.anchor } : {}),
      presentation: presentation('heading', 'heading', [], b.tunes),
      text,
    };
  },
  paragraph: (b) => {
    const text = line(b.data.text);
    return text
      ? { type: 'paragraph', presentation: presentation('paragraph', 'text', [], b.tunes), text }
      : null;
  },
  list: (b) => {
    const items = listItemsOf(b.data.items);
    if (!items.length) return null;
    const style = b.data.style;
    return {
      type: 'list',
      style,
      items,
      presentation: presentation('list', 'list', [], b.tunes),
      text: clipText(listLines(items, style === 'ordered').join('\n')),
    };
  },
  checklist: (b) => {
    const items = (b.data.items || []).map((item) => ({
      text: line(item.text),
      checked: Boolean(item.checked),
    }));
    if (!items.length) return null;
    return {
      type: 'list',
      style: 'checklist',
      items,
      presentation: presentation('list', 'list', [], b.tunes),
      text: clipText(listLines(items, false).join('\n')),
    };
  },
  quote: (b) => {
    const text = line(b.data.text);
    if (!text) return null;
    const caption = line(b.data.caption, MAX_TITLE);
    return {
      type: 'quote',
      ...(caption ? { attribution: caption } : {}),
      presentation: presentation('quote', 'quote', [], b.tunes),
      text: caption ? `"${text}" (${caption})` : `"${text}"`,
    };
  },
  code: (b) => codeBlock(b, ''),
  codeFlask: (b) => codeBlock(b, b.data.language),
  table: (b) => {
    const content = Array.isArray(b.data.content) ? b.data.content : [];
    const rows = content
      .slice(0, MAX_TABLE_ROWS + 1)
      .map((row) => (Array.isArray(row) ? row.slice(0, MAX_TABLE_COLS).map((cell) => line(cell, 500)) : []));
    if (!rows.some((row) => row.some(Boolean))) return null;
    const header = b.data.withHeadings && rows.length ? rows[0] : null;
    const body = (header ? rows.slice(1) : rows).slice(0, MAX_TABLE_ROWS);
    const caption = line(b.data.caption || '', MAX_TITLE);
    const lines = [caption, header ? header.join(' | ') : '', ...body.map((row) => row.join(' | '))].filter(
      Boolean
    );
    return {
      type: 'table',
      ...(caption ? { caption } : {}),
      header,
      rows: body,
      ...(b.data.headerColumn ? { headerColumn: true } : {}),
      presentation: presentation('table', 'table', [], b.tunes),
      text: clipText(lines.join('\n')),
    };
  },
  image: (b, ctx) => {
    const file = resolveMedia(b.data.file, b, ctx.options);
    const image = imageOf(file, { caption: b.data.caption, decorative: b.data.decorative }, ctx);
    if (!image) return null;
    return {
      type: 'image',
      ...image,
      presentation: presentation('image', 'media', [], b.tunes),
      text: clipText(image.caption || image.alt || ''),
    };
  },
  simpleImage: (b, ctx) => {
    const image = imageOf(
      { url: b.data.url },
      { alt: b.data.alt, caption: b.data.caption, decorative: b.data.decorative },
      ctx
    );
    if (!image) return null;
    return {
      type: 'image',
      ...image,
      presentation: presentation('image', 'media', [], b.tunes),
      text: clipText(image.caption || image.alt || ''),
    };
  },
  gallery: (b, ctx) => {
    const images = (b.data.images || [])
      .map((item) =>
        imageOf(
          resolveMedia(item.file, b, ctx.options),
          { caption: item.caption, decorative: item.decorative },
          ctx
        )
      )
      .filter(Boolean);
    if (!images.length) return null;
    const caption = line(b.data.caption || '', MAX_TITLE);
    return {
      type: 'gallery',
      ...(caption ? { caption } : {}),
      images,
      presentation: presentation('gallery', 'gallery', [], b.tunes),
      text: clipText(
        [caption, ...images.map((image) => image.caption || image.alt || '')].filter(Boolean).join('\n')
      ),
    };
  },
  video: (b, ctx) => mediaBlock('video', b, ctx),
  audio: (b, ctx) => mediaBlock('audio', b, ctx),
  embed: (b, ctx) => {
    const url = cleanActionUrl(b.data.source || b.data.embed, ctx.urls);
    if (!url) return null;
    const caption = line(b.data.caption, MAX_TITLE);
    return {
      type: 'embed',
      ...(b.data.service ? { service: b.data.service } : {}),
      url,
      ...(caption ? { caption } : {}),
      presentation: presentation('embed', 'media', ['action_link'], b.tunes),
      text: clipText([caption, url].filter(Boolean).join(': ')),
    };
  },
  linkTool: (b, ctx) => {
    const url = cleanActionUrl(b.data.link, ctx.urls);
    if (!url) return null;
    const meta = b.data.meta || {};
    const title = clipText(meta.title, MAX_TITLE);
    const description = clipText(meta.description, 500);
    return {
      type: 'link',
      url,
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(meta.site_name ? { siteName: clipText(meta.site_name, MAX_TITLE) } : {}),
      presentation: presentation('link', 'card', ['action_link'], b.tunes),
      text: clipText([title || url, description, title ? url : ''].filter(Boolean).join('\n')),
    };
  },
  attaches: (b, ctx) => {
    const file = b.data.file || {};
    const name = clipText(b.data.title || file.title || file.name || '', MAX_TITLE);
    const action = ctx.actions ? makeAction('download', name || 'Download', file.url, ctx) : null;
    const url = cleanActionUrl(file.url, ctx.urls);
    if (!url) return null;
    return {
      type: 'download',
      url,
      ...(name ? { name } : {}),
      ...(file.extension ? { format: String(file.extension).toLowerCase().slice(0, 16) } : {}),
      ...(Number.isFinite(file.size) && file.size >= 0 ? { size: file.size } : {}),
      ...(action ? { actions: [action] } : {}),
      presentation: presentation('download', 'action_link', ['card'], b.tunes),
      text: clipText(`${name || 'Download'}: ${url}`),
    };
  },
  button: (b, ctx) => {
    const label = clipText(b.data.text, MAX_LABEL);
    if (!label) return null;
    const chosen = b.tunes && b.tunes.agenticTune && b.tunes.agenticTune.action;
    const type = BUTTON_ACTIONS.includes(chosen) ? chosen : 'learn_more';
    const action = ctx.actions && b.data.link ? makeAction(type, label, b.data.link, ctx) : null;
    return {
      type: 'action',
      label,
      ...(action ? { actions: [action] } : {}),
      presentation: presentation('action', 'action_link', ['card'], b.tunes),
      text: action ? `${label}: ${action.url}` : label,
    };
  },
  toggle: (b, ctx) => {
    const title = line(b.data.text, MAX_TITLE);
    const answer = clipText(
      (b.children || [])
        .map((child) => {
          const mapped = mapBlock(child, ctx);
          return mapped ? mapped.text : '';
        })
        .filter(Boolean)
        .join('\n')
    );
    if (!title && !answer) return null;
    if (/[?？؟;]$/.test(title) && answer)
      return {
        type: 'faq',
        question: title,
        answer,
        presentation: presentation('faq', 'faq', [], b.tunes),
        text: `${title}\n${answer}`,
      };
    return {
      type: 'details',
      ...(title ? { title } : {}),
      presentation: presentation('details', 'text', [], b.tunes),
      text: clipText([title, answer].filter(Boolean).join('\n')),
    };
  },
  warning: (b) => note(b, 'warning', b.data.title, b.data.message),
  alert: (b) => note(b, b.data.type, '', b.data.message),
  math: (b) => {
    const tex = clipText(b.data.tex, MAX_CODE);
    return tex
      ? { type: 'math', tex, presentation: presentation('math', 'math', [], b.tunes), text: tex }
      : null;
  },
  personality: (b, ctx) => {
    const name = clipText(b.data.name, MAX_TITLE);
    const description = clipText(b.data.description, 1000);
    if (!name && !description) return null;
    const url = cleanActionUrl(b.data.link, ctx.urls);
    const image = cleanActionUrl(b.data.photo, ctx.urls);
    return {
      type: 'person',
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
      ...(url ? { url } : {}),
      ...(image ? { image: { url: image, decorative: true } } : {}),
      presentation: presentation('person', 'card', [], b.tunes),
      text: clipText([name, description, url].filter(Boolean).join('\n')),
    };
  },
  columns: (b, ctx) => {
    const text = ctx.textOf(b);
    return text ? { type: 'group', presentation: presentation('group', 'text', [], b.tunes), text } : null;
  },
  // 2.23: sponsored content (`prepareBlocks` already left out inactive and expired campaigns).
  sponsored: (b, ctx) => sponsoredBlock(b, ctx),
  // Raw HTML, the table of contents, delimiters, synced references and paywall breaks have no
  // semantic content of their own (the break's state is the document's `access`).
  raw: () => null,
  toc: () => null,
  delimiter: () => null,
  synced: () => null,
  paywall: () => null,
  // Component blocks render nothing by default (the site renders them); nothing to describe.
  component: () => null,
};

/**
 * Code block.
 * @param {object} b - Prepared block.
 * @param {string} language - Language or ''.
 * @returns {object|null} Semantic part.
 */
const codeBlock = (b, language) => {
  const code = String(b.data.code || '');
  if (!code.trim()) return null;
  const clipped = code.length > MAX_CODE ? code.slice(0, MAX_CODE) : code;
  const lang = language && language !== 'plaintext' ? language : '';
  return {
    type: 'code',
    ...(lang ? { language: lang } : {}),
    code: clipped,
    ...(code.length > MAX_CODE ? { truncated: true } : {}),
    presentation: presentation('code', 'code', [], b.tunes),
    text: clipText(clipped, MAX_CODE),
  };
};

/**
 * Sponsored content block: the disclosure (`sponsorship`), the public campaign facts, a
 * `visit_website` action marked `sponsored` and a text fallback that starts with the disclosure.
 * The schema.org node is a `WebPageElement` with `sponsor` (valid on every CreativeWork); no
 * Product, rating or review markup is written.
 * @param {object} b - Prepared block.
 * @param {object} ctx - Context.
 * @returns {object} Semantic part.
 */
const sponsoredBlock = (b, ctx) => {
  const d = b.data;
  const disclosure = sponsoredDisclosure(d);
  const url = cleanActionUrl(d.url, ctx.urls);
  const termsUrl = cleanActionUrl(d.termsUrl, ctx.urls);
  const advertiserUrl = cleanActionUrl(d.advertiserUrl, ctx.urls);
  const cta = clipText(d.cta, MAX_LABEL) || DEFAULT_SPONSORED_CTA;
  const action = ctx.actions && url ? makeAction('visit_website', cta, url, ctx) : null;
  const offer = url ? sponsoredOffer(d, { now: ctx.now, id: b.id, url }) : null;
  const image = d.image ? imageOf({ url: d.image.url }, { alt: d.image.alt }, ctx) : null;
  const affiliate = sponsoredAffiliateText(d);
  const price = sponsoredPriceLine(d);
  const sponsorship = {
    paid: true,
    advertiser: clipText(d.advertiser, 200),
    ...(d.sponsor && d.sponsor !== d.advertiser ? { sponsor: clipText(d.sponsor, 200) } : {}),
    disclosure: clipText(disclosure, 200),
    ...(d.affiliate === true ? { affiliate: true, affiliateDisclosure: clipText(affiliate, 300) } : {}),
    ...(d.campaignId ? { campaignId: d.campaignId } : {}),
    ...(termsUrl ? { termsUrl } : {}),
  };
  const text = clipText(
    [
      `${disclosure} · ${sponsoredBy(d)}`,
      [d.headline, d.description].filter(Boolean).join(': '),
      price ? `Price: ${price}` : '',
      url ? `${cta}: ${url}` : '',
      affiliate,
    ]
      .filter(Boolean)
      .join('\n')
  );
  const node = {
    '@context': 'https://schema.org',
    '@type': 'WebPageElement',
    name: clipText(d.headline, MAX_TITLE),
    ...(d.description ? { description: clipText(d.description, 2000) } : {}),
    sponsor: {
      '@type': 'Organization',
      name: sponsorship.advertiser,
      ...(advertiserUrl ? { url: advertiserUrl } : {}),
    },
    ...(url ? { url } : {}),
  };
  return {
    type: 'sponsoredContent',
    sponsorship,
    headline: clipText(d.headline, MAX_TITLE),
    ...(d.description ? { description: clipText(d.description, 2000) } : {}),
    ...(d.product ? { product: clipText(d.product, 200) } : {}),
    ...(advertiserUrl ? { advertiserUrl } : {}),
    ...(url ? { url } : {}),
    ...(image ? { image } : {}),
    ...(offer ? { offer: agenticOffer(offer, ctx.urls) } : {}),
    ...(d.language ? { language: d.language } : {}),
    categories: [...d.categories],
    topics: [...d.topics],
    ...(d.startsAt ? { validFrom: d.startsAt } : {}),
    ...(d.endsAt ? { validUntil: d.endsAt } : {}),
    ...(action ? { actions: [{ ...action, sponsored: true }] } : {}),
    presentation: presentation('sponsoredContent', 'sponsored_card', ['card'], b.tunes),
    text,
    structuredData: node,
  };
};

/**
 * Video or audio block.
 * @param {'video'|'audio'} kind - Kind.
 * @param {object} b - Prepared block.
 * @param {object} ctx - Context.
 * @returns {object|null} Semantic part.
 */
const mediaBlock = (kind, b, ctx) => {
  const file = resolveMedia(b.data.file, b, ctx.options, { mimePrefix: `${kind}/` });
  const url = cleanActionUrl(file && file.url, ctx.urls);
  if (!url) return null;
  const title = clipText(b.data.title, MAX_TITLE);
  const caption = line(b.data.caption, MAX_TITLE);
  const poster = kind === 'video' && b.data.poster ? cleanActionUrl(b.data.poster.url, ctx.urls) : '';
  return {
    type: kind,
    url,
    ...(title ? { title } : {}),
    ...(caption ? { caption } : {}),
    ...(poster ? { poster } : {}),
    presentation: presentation(kind, 'media', ['action_link'], b.tunes),
    text: clipText([title || caption || kind, url].join(': ')),
  };
};

/**
 * Note (warning, alert).
 * @param {object} b - Prepared block.
 * @param {string} tone - Tone.
 * @param {string} title - Title (inline HTML).
 * @param {string} message - Message (inline HTML).
 * @returns {object|null} Semantic part.
 */
const note = (b, tone, title, message) => {
  const head = line(title, MAX_TITLE);
  const body = line(message);
  if (!head && !body) return null;
  return {
    type: 'note',
    tone: String(tone || 'info'),
    ...(head ? { title: head } : {}),
    presentation: presentation('note', 'note', [], b.tunes),
    text: [head, body].filter(Boolean).join(': '),
  };
};

/**
 * Registers the mapping of a custom block type (custom block SDK, Settings custom blocks). The
 * function receives `{ id, type, data }` (data cleaned by the block's policy) and returns
 * `{ type?, presentation?, text, ...data }` or null. Its result is checked: `text` is required,
 * the type must be one of `BLOCK_TYPES` (default `custom`), and URLs in `actions` pass
 * `cleanActionUrl`. Built-in types cannot be replaced.
 * @param {string} type - Block type.
 * @param {(block: { id: string, type: string, data: object }) => object|null} map - Mapping.
 * @returns {void}
 * @throws {TypeError} When the type is built-in or the mapping is not a function.
 */
export const registerAgenticMapping = (type, map) => {
  if (typeof type !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(type))
    throw new TypeError('registerAgenticMapping: invalid block type');
  if (Object.prototype.hasOwnProperty.call(BUILT_IN, type))
    throw new TypeError(`registerAgenticMapping: "${type}" is a built-in block type`);
  if (typeof map !== 'function')
    throw new TypeError('registerAgenticMapping: the mapping must be a function');
  CUSTOM.set(type, map);
};

/**
 * Removes a registered mapping (tests, hot reload).
 * @param {string} type - Block type.
 * @returns {boolean} Whether a mapping was removed.
 */
export const unregisterAgenticMapping = (type) => CUSTOM.delete(type);

/** Keys a custom mapping may set besides `text` (anything else is dropped). */
const CUSTOM_KEYS = new Set(['title', 'description', 'url', 'items', 'rows', 'header', 'caption', 'name']);

/**
 * Semantic block of a custom (or unmapped) block.
 * @param {object} b - Prepared block.
 * @param {object} ctx - Context.
 * @returns {object|null} Semantic part.
 */
const customBlock = (b, ctx) => {
  const map = CUSTOM.get(b.type);
  if (map) {
    let result;
    try {
      result = map({ id: b.id, type: b.type, data: b.data });
    } catch {
      result = null;
    }
    if (isPlainObject(result) && typeof result.text === 'string' && result.text.trim()) {
      const out = { type: 'custom', blockType: b.type };
      for (const key of Object.keys(result))
        if (CUSTOM_KEYS.has(key) && ['string', 'number', 'boolean'].includes(typeof result[key]))
          out[key] = typeof result[key] === 'string' ? clipText(result[key], 1000) : result[key];
      if (nonEmpty(result.url)) {
        const url = cleanActionUrl(result.url, ctx.urls);
        if (url) out.url = url;
        else delete out.url;
      }
      out.presentation = presentation('custom', 'text', [], b.tunes);
      out.text = clipText(result.text);
      return out;
    }
  }
  const text =
    ctx.textOf(b) ||
    clipText(
      scalarFields(b.data)
        .map(([, value]) => inlineToText(value))
        .join('\n')
    );
  return text
    ? { type: 'custom', blockType: b.type, presentation: presentation('custom', 'text', [], b.tunes), text }
    : null;
};

/** True for a non-empty string. */
const nonEmpty = (value) => typeof value === 'string' && value.length > 0;

/**
 * Maps one prepared block to its semantic block.
 * @param {object} b - Prepared block (`render/common.mjs` `prepareBlocks`).
 * @param {{ urls: object, actions: boolean, options: object, textOf: (b: object) => string, extra?: Record<string, Function> }} ctx -
 *   URL rules, whether actions are public, the render options, a text renderer for blocks
 *   without a specific mapping, and extra built-in mappings (offers, sponsored content).
 * @returns {object|null} Semantic block or null (left out).
 */
export const mapBlock = (b, ctx) => {
  if (!b || typeof b.type !== 'string') return null;
  const extra =
    ctx.extra && Object.prototype.hasOwnProperty.call(ctx.extra, b.type) ? ctx.extra[b.type] : null;
  const builtIn = b.known && Object.prototype.hasOwnProperty.call(BUILT_IN, b.type) ? BUILT_IN[b.type] : null;
  const part =
    b.known && extra ? extra(b, ctx) : builtIn ? builtIn(b, ctx) : b.known ? null : customBlock(b, ctx);
  if (!part) return null;
  const id = typeof b.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(b.id) ? b.id : null;
  return { id, ...part };
};

/** Block types with a built-in mapping (tests check that every policy type has one). */
export const MAPPED_TYPES = Object.freeze(Object.keys(BUILT_IN));
