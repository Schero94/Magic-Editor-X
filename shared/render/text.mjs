/**
 * Plain-text renderer for Magic Editor X content (search indexes, previews,
 * e-mail fallbacks, reading time). Tags are removed, entities decoded, blocks
 * separated by blank lines.
 */

import { inlineToText as plainText, nodesToText } from './inline.mjs';
import { prepareBlocks, overrideFor, scalarFields, annotateHeadings, withLabel } from './common.mjs';
import { buildTocTree } from '../toc.mjs';
import { sanitizeUrl } from '../sanitize-policy.mjs';
import { CONTINUE_LABEL } from '../paywall.mjs';
import { offerPriceLine } from '../agentic/offers.mjs';
import {
  sponsoredDisclosure,
  sponsoredBy,
  sponsoredAffiliateText,
  sponsoredPriceLine,
  DEFAULT_SPONSORED_CTA,
} from '../agentic/sponsored.mjs';
import { groupColumnItems } from '../columns.mjs';
import { footnoteOptions, createFootnoteNumbers } from './math-notes.mjs';

/**
 * Footnotes of the text render in progress (2.4). Rendering is synchronous;
 * `renderText` saves and restores it, so a nested call (an override that
 * renders other content) keeps its own numbering.
 * @type {{ numbers: { add: (id: string) => { n: number } }, items: Array<{ n: number, note: Array<object> }> } | null}
 */
let notes = null;

/**
 * `[n]` for a footnote marker; the note is listed after the content.
 * @param {{ attrs: Record<string, string>, note?: Array<object> }} node - Marker.
 * @returns {string} Reference text.
 */
const footnoteText = (node) => {
  if (!notes) return '';
  const { n } = notes.numbers.add(node.attrs['data-mex-footnote']);
  notes.items.push({ n, note: node.note || [] });
  return `[${n}]`;
};

/**
 * Plain text of inline HTML with numbered footnote references.
 * @param {unknown} html - Inline HTML.
 * @returns {string} Text.
 */
const inlineToText = (html) => plainText(html, { footnote: footnoteText });

/**
 * Plain-text lines of a table of contents (two spaces per level).
 * @param {Array<{ text: string, children: Array }>} nodes - Toc tree.
 * @param {boolean} ordered - Numbered entries.
 * @param {number} depth - Depth.
 * @returns {string[]} Lines.
 */
const tocLines = (nodes, ordered, depth) =>
  nodes.flatMap((node, index) => [
    `${'  '.repeat(depth)}${ordered ? `${index + 1}.` : '-'} ${node.text}`,
    ...tocLines(node.children, ordered, depth + 1),
  ]);

/**
 * Plain text of list items with bullets and two-space indentation per level.
 * @param {Array} items - Clean items.
 * @param {string} style - List style.
 * @param {number} start - First number of an ordered list.
 * @param {number} depth - Nesting depth.
 * @returns {string[]} Lines.
 */
const listLines = (items, style, start, depth) => {
  const lines = [];
  items.forEach((item, index) => {
    const content = typeof item === 'string' ? item : item.content;
    let marker = '-';
    if (style === 'ordered') marker = `${start + index}.`;
    else if (style === 'checklist') marker = item.meta && item.meta.checked ? '[x]' : '[ ]';
    const indent = '  '.repeat(depth);
    const text = inlineToText(content).trim().replace(/\n/g, `\n${indent}  `);
    lines.push(`${indent}${marker} ${text}`);
    if (typeof item !== 'string' && Array.isArray(item.items) && item.items.length && depth < 12)
      lines.push(...listLines(item.items, style, 1, depth + 1));
  });
  return lines;
};

const t = (html) => inlineToText(html).trim();

/**
 * Text of a video or audio block: title and caption, or the file URL.
 * @param {object} b - Prepared block.
 * @returns {string} Text.
 */
const mediaText = (b) => {
  if (!b.data.file.url) return '';
  const parts = [b.data.title.trim(), t(b.data.caption)].filter(Boolean);
  return parts.length ? parts.join('\n') : b.data.file.url;
};

/** @type {Record<string, (block: object, options: object, render: Function) => string>} */
const RENDERERS = {
  paragraph: (b) => t(b.data.text),
  header: (b) => t(b.data.text),
  quote: (b) =>
    [t(b.data.text), t(b.data.caption) ? `— ${t(b.data.caption)}` : ''].filter(Boolean).join('\n'),
  list: (b) =>
    listLines(
      b.data.items,
      b.data.style,
      Number.isInteger(b.data.meta && b.data.meta.start) ? b.data.meta.start : 1,
      0
    ).join('\n'),
  checklist: (b) => b.data.items.map((item) => `${item.checked ? '[x]' : '[ ]'} ${t(item.text)}`).join('\n'),
  warning: (b) => [t(b.data.title), t(b.data.message)].filter(Boolean).join('\n'),
  alert: (b) => t(b.data.message),
  toggle: (b, _o, render) => [t(b.data.text), render(b.children)].filter(Boolean).join('\n\n'),
  code: (b) => b.data.code,
  // 2.4: the file name label on its own line before the code.
  codeFlask: (b) =>
    typeof b.data.filename === 'string' && b.data.filename
      ? [b.data.filename, b.data.code].filter(Boolean).join('\n')
      : b.data.code,
  raw: () => '',
  // Columns (2.6): column by column (the reading order), items as lines, lists with markers.
  columns: (b) =>
    b.data.columns
      .map((column) =>
        groupColumnItems(column.items.filter((item) => t(item.text)))
          .map((run) =>
            run.kind === 'list'
              ? run.items
                  .map((item, i) => `${run.style === 'ordered' ? `${i + 1}.` : '-'} ${t(item.text)}`)
                  .join('\n')
              : t(run.item.text)
          )
          .join('\n')
      )
      .filter(Boolean)
      .join('\n\n'),
  // Tab-separated rows; merged cells leave their covered cells empty; the caption (2.4) is the first line.
  table: (b) => {
    const rows = b.data.content
      .map((row) => row.map((cell) => t(cell).replace(/\s+/g, ' ')).join('\t'))
      .join('\n');
    const caption = b.data.caption ? t(b.data.caption).replace(/\s+/g, ' ') : '';
    return caption && b.data.content.length ? `${caption}\n${rows}` : rows;
  },
  image: (b) => t(b.data.caption) || (b.raw.decorative === true ? '' : (b.data.file.alt || '').trim()),
  simpleImage: (b) => t(b.data.caption),
  gallery: (b) =>
    [
      ...b.data.images.map((image) =>
        image.file.url ? t(image.caption) || (image.decorative ? '' : (image.file.alt || '').trim()) : ''
      ),
      t(b.data.caption),
    ]
      .filter(Boolean)
      .join('\n'),
  video: (b) => mediaText(b),
  audio: (b) => mediaText(b),
  linkTool: (b) => [b.data.meta.title, b.data.link].filter(Boolean).join('\n'),
  attaches: (b) =>
    b.data.file.url ? b.data.title || b.data.file.title || b.data.file.name || b.data.file.url : '',
  embed: (b) => [t(b.data.caption), b.data.source || b.data.embed].filter(Boolean).join('\n'),
  personality: (b) => [b.data.name, b.data.description, b.data.link].filter(Boolean).join('\n'),
  button: (b) => (b.data.link ? `${b.data.text} (${b.data.link})` : b.data.text),
  delimiter: () => '---',
  // 2.23: sponsored content (only active campaigns reach the renderer); the disclosure comes first.
  sponsored: (b) => {
    const d = b.data;
    const price = sponsoredPriceLine(d);
    return [
      `${sponsoredDisclosure(d)} · ${sponsoredBy(d)}`,
      d.headline,
      d.product && d.product !== d.headline ? d.product : '',
      d.description,
      price ? `Price: ${price}` : '',
      d.url ? `${d.cta || DEFAULT_SPONSORED_CTA}: ${d.url}` : '',
      sponsoredAffiliateText(d),
      d.termsUrl ? `Advertising terms: ${d.termsUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  },
  // 2.20: a break writes nothing; the end of a teaser writes the marker and the continue link.
  paywall: (b) => {
    if (!b.teaser) return '';
    const href = b.teaser.continueUrl
      ? sanitizeUrl(b.teaser.continueUrl, { schemes: ['http', 'https'] })
      : '';
    // 2.21: the paywall offer, only with what the site configured (no invented price or checkout).
    const offer = b.teaser.offer || null;
    const parts = [b.teaser.marker];
    if (offer) {
      const priceLine = offerPriceLine(offer);
      const offerHref = offer.url ? sanitizeUrl(offer.url, { schemes: ['http', 'https'] }) : '';
      const termsHref = offer.termsUrl ? sanitizeUrl(offer.termsUrl, { schemes: ['http', 'https'] }) : '';
      parts.push(
        [
          priceLine ? `${offer.title}: ${priceLine}` : offer.title,
          offer.description || '',
          offerHref ? `${offer.actionLabel}: ${offerHref}` : '',
          termsHref ? `Terms: ${termsHref}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      );
    }
    if (href) parts.push(`${b.teaser.continueLabel || CONTINUE_LABEL}: ${href}`);
    return parts.join('\n\n');
  },
  math: (b) => b.data.tex.trim(),
  // Component blocks (2.5): site-specific; nothing unless `overrides.component` returns text.
  component: () => '',
  toc: (b) => {
    const tree = buildTocTree(b.headings || [], b.data);
    if (!tree.length) return '';
    return [b.data.title.trim(), ...tocLines(tree, b.data.style === 'ordered', 0)].filter(Boolean).join('\n');
  },
};

/**
 * Plain text of a code-registered block: its `text(data, helpers)` result,
 * else the text and inline fields in schema order, one per line.
 * @param {object} block - Prepared block with `definition`.
 * @returns {string} Text.
 */
const registeredText = (block) => {
  const { definition } = block;
  if (definition.text) {
    try {
      const out = definition.text(block.data, { text: (html) => inlineToText(html) });
      if (typeof out === 'string') return out;
    } catch {
      // The default text below is used.
    }
  }
  return definition
    .fields(block.data)
    .map((field) => (field.kind === 'html' ? inlineToText(field.value) : field.value).trim())
    .filter(Boolean)
    .join('\n');
};

/**
 * Renders Magic Editor X content to plain text.
 * @param {unknown} value - Stored field value.
 * @param {import('../../types/render').RenderOptions} [options] - Options (`overrides` receive `(block, helpers)` and return text).
 * @returns {string} Text ('' for empty or invalid input).
 */
export const renderText = (value, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const previous = notes;
  notes = { numbers: createFootnoteNumbers(), items: [] };
  try {
    const text = renderContent(value, opts);
    if (!notes.items.length) return withLabel(text, opts, (label) => label);
    const list = notes.items.map((item) =>
      `[${item.n}] ${nodesToText(item.note)
        .replace(/\u00a0/g, ' ')
        .trim()
        .replace(/\n/g, '\n    ')}`.trimEnd()
    );
    return withLabel(
      [text, [footnoteOptions(opts).label, ...list].join('\n')].filter(Boolean).join('\n\n'),
      opts,
      (label) => label
    );
  } finally {
    notes = previous;
  }
};

/**
 * Text of the blocks (footnote list excluded).
 * @param {unknown} value - Stored field value.
 * @param {object} opts - Options.
 * @returns {string} Text.
 */
const renderContent = (value, opts) => {
  const render = (blocks) =>
    blocks
      .map((block) => {
        const override = overrideFor(opts, block.type);
        if (override) {
          const out = override(
            {
              id: block.id,
              type: block.type,
              data: block.data,
              tunes: block.tunes,
              children: block.children,
            },
            { text: (html) => inlineToText(html), renderChildren: render }
          );
          if (typeof out === 'string') return out;
        }
        if (block.known) return RENDERERS[block.type](block, opts, render);
        if (block.definition) return registeredText(block);
        return scalarFields(block.data)
          .map(([, v]) => inlineToText(v).trim())
          .filter(Boolean)
          .join('\n');
      })
      .map((text) => String(text).replace(/\u00a0/g, ' '))
      .filter((text) => text.trim() !== '')
      .join('\n\n');
  return render(annotateHeadings(prepareBlocks(value, opts), opts));
};
