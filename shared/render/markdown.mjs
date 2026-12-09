/**
 * Markdown (CommonMark + GFM tables and task lists) renderer for Magic Editor
 * X content. Text is escaped so stored content cannot create Markdown or HTML
 * structure; raw HTML blocks are omitted unless explicitly allowed.
 */

import {
  parseInline,
  resolveLinkAttributes,
  inlineToText,
  isMathNode,
  isFootnoteNode,
  nodesToText,
} from './inline.mjs';
import {
  prepareBlocks,
  resolveMedia,
  overrideFor,
  scalarFields,
  annotateHeadings,
  withLabel,
} from './common.mjs';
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
import { MATH_BLOCK_START, createFootnoteNumbers, footnoteOptions } from './math-notes.mjs';

/**
 * Footnotes of the Markdown render in progress (2.4); see `text.mjs`.
 * @type {{ numbers: { add: (id: string) => { n: number } }, items: Array<{ label: string, note: Array<object> }>, prefix: string } | null}
 */
let notes = null;

/**
 * TeX source made safe for Markdown math. Inside `$…$`/`$$…$$` math-aware
 * pipelines (GitHub, remark-math, markdown-it-texmath) take the text
 * literally, so it is not escaped; only a `<` that could open an HTML tag or
 * an autolink in a pipeline without math support gets a space after it
 * (TeX ignores spaces in math mode).
 * @param {string} tex - TeX source.
 * @returns {string} Text.
 */
const mathSource = (tex) => tex.replace(/<(?=[A-Za-z/!?])/g, '< ');

/**
 * Dollar fence longer than any run of `$` in the text.
 * @param {string} text - Math text.
 * @param {number} min - Shortest fence.
 * @returns {string} Fence.
 */
const dollarFence = (text, min) =>
  '$'.repeat(Math.max(min, ...(text.match(/\$+/g) || []).map((run) => run.length + 1)));

/**
 * Inline math: `$TeX$` on one line.
 * @param {string} tex - TeX source.
 * @returns {string} Markdown.
 */
const inlineMath = (tex) => {
  const text = mathSource(tex.replace(/\s*\n\s*/g, ' ').trim());
  if (!text) return '';
  const fence = dollarFence(text, 1);
  return `${fence}${text}${fence}`;
};

/**
 * Display math: `$$` fences on their own lines (blank lines removed, they end a math block).
 * @param {string} tex - TeX source.
 * @returns {string} Markdown.
 */
const displayMath = (tex) => {
  const text = mathSource(
    tex
      .split('\n')
      .filter((line) => line.trim())
      .map((line, index) => (index > 0 && MATH_BLOCK_START.test(line) ? `    ${line}` : line))
      .join('\n')
      .trim()
  );
  if (!text) return '';
  const fence = dollarFence(text, 2);
  return `${fence}\n${text}\n${fence}`;
};

/**
 * Escapes Markdown punctuation in text.
 * @param {string} text - Plain text.
 * @returns {string} Escaped text.
 */
export const escapeMarkdown = (text) =>
  String(text)
    .replace(/\u00a0/g, ' ')
    .replace(/[\\`*_[\]<>|~&{}]/g, (char) => `\\${char}`)
    .replace(
      /(^|\n)(\s*)([#>+=-]|\d{1,9}[.)])/g,
      (_m, nl, space, mark) => `${nl}${space}${mark.replace(/^(\d*)([#>+=.)-])$/, '$1\\$2')}`
    );

/**
 * URL inside `( )` of a link or image.
 * @param {string} url - Clean URL.
 * @returns {string} Encoded URL.
 */
const linkUrl = (url) =>
  String(url).replace(
    /[ ()<>\\]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
  );

/**
 * Link title in double quotes.
 * @param {string} title - Text.
 * @returns {string} ` "title"` or ''.
 */
const linkTitle = (title) => {
  const clean = String(title || '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? ` "${clean.replace(/[\\"<>]/g, (char) => `\\${char}`)}"` : '';
};

/**
 * Wraps content in an emphasis marker, keeping outer whitespace outside.
 * @param {string} marker - `**`, `_` or `~~`.
 * @param {string} inner - Markdown.
 * @returns {string} Markdown.
 */
const wrap = (marker, inner) => {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  if (!match[2]) return inner;
  return `${match[1]}${marker}${match[2]}${marker}${match[3]}`;
};

/**
 * Code span with a fence longer than any backtick run inside.
 * @param {string} code - Code text.
 * @returns {string} Markdown.
 */
const codeSpan = (code) => {
  const text = code.replace(/\n/g, ' ');
  if (!text) return '';
  const longest = Math.max(0, ...(text.match(/`+/g) || []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad =
    text.startsWith('`') || text.endsWith('`') || (text.startsWith(' ') && text.endsWith(' ')) ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
};

/**
 * Text of nodes without escaping (for code spans).
 * @param {Array} nodes - Parsed nodes.
 * @returns {string} Text.
 */
const rawText = (nodes) =>
  nodes.map((n) => (n.type === 'text' ? n.value : n.tag === 'br' ? '\n' : rawText(n.children))).join('');

/** Emphasis kind of the inline tags Markdown writes with delimiter runs. */
const MARK_KINDS = Object.freeze({ b: 'strong', strong: 'strong', i: 'em', em: 'em', s: 'del' });

const isBreak = (node) => node.type === 'element' && node.tag === 'br';
const isBlankText = (node) => node.type === 'text' && !node.value.trim();
const isCodeNode = (node) => node.type === 'element' && node.tag === 'code';

/**
 * Emphasis kind of a node (`strong`, `em`, `del`) or null.
 * @param {object} node - Parsed node.
 * @returns {string|null} Kind.
 */
const markKind = (node) =>
  node.type === 'element' && !isMathNode(node) && !isFootnoteNode(node) ? MARK_KINDS[node.tag] || null : null;

/**
 * Appends a node, merging it into the previous one when Markdown would write
 * them as one run: adjacent text, adjacent code spans (`` `a``b` `` is one
 * span with two backticks inside) and adjacent marks of one kind
 * (`**a****b**` is not bold in CommonMark). Merged nodes are copies.
 * @param {Array<object>} list - Normalised siblings (changed in place).
 * @param {object} node - Next node.
 * @param {WeakSet<object>} own - Nodes created here (safe to change).
 */
const pushMerged = (list, node, own) => {
  const prev = list[list.length - 1];
  const kind = markKind(node);
  const merges =
    prev &&
    ((prev.type === 'text' && node.type === 'text') ||
      (isCodeNode(prev) && isCodeNode(node)) ||
      (kind !== null && markKind(prev) === kind));
  if (!merges) {
    list.push(node);
    return;
  }
  let target = prev;
  if (!own.has(target)) {
    target = prev.type === 'text' ? { ...prev } : { ...prev, children: prev.children.slice() };
    own.add(target);
    list[list.length - 1] = target;
  }
  if (node.type === 'text') target.value += node.value;
  else if (isCodeNode(node)) target.children.push(...node.children);
  else for (const child of node.children) pushMerged(target.children, child, own);
};

/**
 * Normalises inline nodes for Markdown emphasis: a mark inside a mark of the
 * same kind (and a link inside a link) is unwrapped, adjacent runs are merged (see `pushMerged`), and
 * line breaks at the start or end of a mark move outside it, because the `\`
 * of a hard break before a closing delimiter would escape it.
 * @param {Array<object>} nodes - Parsed nodes.
 * @param {Set<string>} [active] - Mark kinds of the ancestors.
 * @param {WeakSet<object>} [own] - Nodes created here.
 * @returns {Array<object>} Normalised nodes (the input is never changed).
 */
const normalizeMarks = (nodes, active = new Set(), own = new WeakSet()) => {
  const out = [];
  for (const node of nodes) {
    const kind = markKind(node);
    if (
      node.type !== 'element' ||
      isBreak(node) ||
      isCodeNode(node) ||
      isMathNode(node) ||
      isFootnoteNode(node)
    ) {
      pushMerged(out, node, own);
      continue;
    }
    // A link inside a link cannot be written in Markdown (the inner one would win): only its text is kept.
    const scope = kind || (node.tag === 'a' ? 'link' : null);
    const nested = Boolean(scope) && active.has(scope);
    const children = normalizeMarks(
      node.children,
      scope && !nested ? new Set([...active, scope]) : active,
      own
    );
    if (nested) {
      for (const child of children) pushMerged(out, child, own);
      continue;
    }
    // Breaks at the edges of a mark or link move outside it (`**x\\**` and `[x\\](u)` break).
    let start = 0;
    let end = children.length;
    const edge = (child) => isBreak(child) || isBlankText(child);
    if (children.some(isBreak)) {
      while (start < end && edge(children[start])) start += 1;
      while (end > start && edge(children[end - 1])) end -= 1;
    }
    for (const child of children.slice(0, start)) pushMerged(out, child, own);
    if (end > start || !kind) {
      const copy = { ...node, children: children.slice(start, end) };
      own.add(copy);
      pushMerged(out, copy, own);
    }
    for (const child of children.slice(end)) pushMerged(out, child, own);
  }
  return out;
};

/**
 * Drops line breaks (and blank text around them) at the start and end of a
 * text: a hard break needs text after it, so a trailing `<br>` left a literal
 * `\` at the end of the paragraph, heading, list item or cell.
 * @param {Array<object>} nodes - Normalised nodes.
 * @returns {Array<object>} Nodes.
 */
const trimBreaks = (nodes) => {
  let start = 0;
  let end = nodes.length;
  while (start < end && (isBreak(nodes[start]) || isBlankText(nodes[start]))) start += 1;
  while (end > start && (isBreak(nodes[end - 1]) || isBlankText(nodes[end - 1]))) end -= 1;
  return start === 0 && end === nodes.length ? nodes : nodes.slice(start, end);
};

/** Letters and digits: `_` does not open or close emphasis next to them. */
const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * Markdown of one parsed inline node. Bold and italic return their content
 * only; the caller picks the delimiter from the neighbours.
 * @param {object} node - Parsed node.
 * @param {object} options - Render options (`links`).
 * @returns {string|{ italic: string }|{ strong: string }} Markdown.
 */
const nodeToMarkdown = (node, options) => {
  if (node.type === 'text') return escapeMarkdown(node.value);
  if (isMathNode(node)) return inlineMath(nodesToText(node.children));
  if (isFootnoteNode(node)) {
    if (!notes) return '';
    const { n } = notes.numbers.add(node.attrs['data-mex-footnote']);
    const label = `${notes.prefix}${n}`;
    notes.items.push({ label, note: node.note || [] });
    return `[^${label}]`;
  }
  const inner = () => nodesToMarkdown(node.children, options);
  switch (node.tag) {
    case 'br':
      return '\\\n';
    case 'b':
    case 'strong':
      return { strong: inner() };
    case 'i':
    case 'em':
      return { italic: inner() };
    case 's':
      return wrap('~~', inner());
    case 'code':
      return codeSpan(rawText(node.children));
    case 'a': {
      const attrs = resolveLinkAttributes(node.attrs, options.links);
      const text = inner();
      if (!attrs || !attrs.href) return text;
      return `[${text || escapeMarkdown(attrs.href)}](${linkUrl(attrs.href)}${linkTitle(attrs.title)})`;
    }
    default:
      return inner();
  }
};

/** Punctuation and symbols (CommonMark's punctuation for flanking rules). */
const PUNCTUATION = /[\p{P}\p{S}]/u;

/** An `_` delimiter (text underscores are escaped as `\_`; code spans are removed first). */
const UNESCAPED_UNDERSCORE = /(?:^|[^\\])_/;
const CODE_SPAN = /(`+)[^`]*?\1/g;

/**
 * True when Markdown contains an `_` emphasis delimiter outside code spans.
 * @param {string} markdown - Inline Markdown.
 * @returns {boolean} Result.
 */
const hasUnderscoreDelimiter = (markdown) => UNESCAPED_UNDERSCORE.test(markdown.replace(CODE_SPAN, ''));

/**
 * Markdown of normalised inline nodes. Italic is `_x_`, or `*x*` next to a
 * letter or digit, where `_` cannot open or close emphasis (`a_b_c`). Bold is
 * `**x**`, or `__x__` when it ends in punctuation right before `~~`, which
 * marked does not close with `*` (CommonMark itself allows both).
 * @param {Array} nodes - Normalised nodes (see `normalizeMarks`).
 * @param {object} options - Render options (`links`).
 * @returns {string} Markdown.
 */
const nodesToMarkdown = (nodes, options) => {
  const parts = nodes.map((node) => nodeToMarkdown(node, options));
  const firstChar = (part) => {
    if (!part) return '';
    if (typeof part === 'string') return part.slice(0, 1);
    return '*';
  };
  let out = '';
  parts.forEach((part, index) => {
    if (typeof part === 'string') {
      // `!` right before a link or footnote would turn it into an image.
      if (part.startsWith('[') && out.endsWith('!')) out = `${out.slice(0, -1)}\\!`;
      out += part;
      return;
    }
    const before = out.slice(-1);
    const after = firstChar(parts[index + 1]);
    if (typeof part.italic === 'string') {
      // `*` inside a word, and around `__` (marked does not pair `_` with a `__` inside it).
      const star = WORD_CHAR.test(before) || WORD_CHAR.test(after) || hasUnderscoreDelimiter(part.italic);
      out += wrap(star ? '*' : '_', part.italic);
      return;
    }
    const inner = part.strong.trimEnd();
    const underscore =
      after === '~' &&
      inner === part.strong &&
      PUNCTUATION.test(inner.slice(-1)) &&
      !WORD_CHAR.test(before) &&
      !hasUnderscoreDelimiter(inner);
    out += wrap(underscore ? '__' : '**', part.strong);
  });
  return out;
};

/**
 * Markdown of parsed inline nodes, normalised for CommonMark emphasis and
 * without line breaks at the ends.
 * @param {Array} nodes - Parsed nodes.
 * @param {object} options - Render options.
 * @returns {string} Markdown.
 */
const inlineMarkdown = (nodes, options) => nodesToMarkdown(trimBreaks(normalizeMarks(nodes)), options);

/**
 * Markdown of inline HTML.
 * @param {unknown} html - Inline HTML.
 * @param {object} options - Render options.
 * @returns {string} Markdown (trimmed).
 */
const md = (html, options) => inlineMarkdown(parseInline(html), options).trim();

/** One line: line breaks become spaces (headings, table cells). */
const oneLine = (text) => text.replace(/\\\n/g, ' ').replace(/\n/g, ' ');

/**
 * Prefixes every line.
 * @param {string} text - Markdown.
 * @param {string} prefix - Prefix.
 * @returns {string} Prefixed text.
 */
const prefixLines = (text, prefix) =>
  text
    .split('\n')
    .map((line) => (line ? `${prefix}${line}` : prefix.trimEnd()))
    .join('\n');

/**
 * Render option (internal): write the top-level list with `*` bullets or `1)`
 * numbers. CommonMark joins two lists with the same bullet or delimiter into
 * one even across a blank line, so a list block right after another one uses
 * the other marker and stays a list of its own.
 */
const LIST_ALT = Symbol('magic-editor-x.markdown.listAlt');

/** First list marker of a line: the bullet (`-`, `*`, `+`) or the number delimiter (`.`, `)`). */
const LIST_START = /^(?:([-*+])|\d{1,9}([.)]))(?:[ \t]|$)/;

/**
 * List marker a block starts with, or null.
 * @param {string} text - Markdown of one block.
 * @returns {string|null} Marker.
 */
const firstListMarker = (text) => {
  const match = LIST_START.exec(text.split('\n', 1)[0]);
  return match ? match[1] || match[2] : null;
};

/**
 * List marker of the last top-level line when a block ends with a list, or null.
 * @param {string} text - Markdown of one block.
 * @returns {string|null} Marker.
 */
const lastListMarker = (text) => {
  const lines = text.split('\n');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (!line.trim() || /^[ \t]/.test(line)) continue;
    const match = LIST_START.exec(line);
    return match ? match[1] || match[2] : null;
  }
  return null;
};

/**
 * Markdown list lines; nested lists are indented to the content column.
 * @param {Array} items - Clean items.
 * @param {string} style - List style.
 * @param {number} start - First number.
 * @param {object} options - Render options.
 * @param {string} indent - Indentation of this level.
 * @param {number} depth - Depth.
 * @returns {string[]} Lines.
 */
const listLines = (items, style, start, options, indent, depth) => {
  const lines = [];
  // The other list markers of CommonMark when the previous block ended with a list of the same kind.
  const alt = depth === 0 && options[LIST_ALT] === true;
  const bullet = alt ? '*' : '-';
  items.forEach((item, index) => {
    const content = typeof item === 'string' ? item : item.content;
    let marker = bullet;
    if (style === 'ordered') marker = `${start + index}${alt ? ')' : '.'}`;
    else if (style === 'checklist') marker = `${bullet} [${item.meta && item.meta.checked ? 'x' : ' '}]`;
    const childIndent = `${indent}${' '.repeat((style === 'checklist' ? 2 : marker.length) + 1)}`;
    const text = md(content, options).replace(/\n/g, `\n${childIndent}`);
    lines.push(`${indent}${marker} ${text}`.trimEnd());
    if (typeof item !== 'string' && Array.isArray(item.items) && item.items.length && depth < 12)
      lines.push(...listLines(item.items, style, 1, options, childIndent, depth + 1));
  });
  return lines;
};

/**
 * Code fence longer than any backtick run in the code.
 * @param {string} code - Code.
 * @param {string} [language] - Info string.
 * @returns {string} Fenced block.
 */
const fence = (code, language, filename) => {
  const valid = language && /^[a-z0-9+#-]{1,32}$/i.test(language);
  if (filename) return titledFence(code, valid ? language : 'plaintext', filename);
  const longest = Math.max(2, ...(code.match(/`{3,}/g) || []).map((run) => run.length));
  const marks = '`'.repeat(longest + 1);
  const info = valid && language !== 'plaintext' ? language : '';
  return `${marks}${info}\n${code.replace(/\n$/, '')}\n${marks}`;
};

/** GFM alignment row markers. */
const ALIGN_RULES = Object.freeze({ left: ':---', center: ':---:', right: '---:' });

/**
 * Fenced code with a file name in the info string (2.4): ```` ```js title="app.js" ````.
 * The language is always written (`plaintext` when there is none), so the
 * title is never read as the language. `"` and `\` are backslash-escaped;
 * a name with a backtick uses a tilde fence, because CommonMark does not
 * allow backticks in the info string of a backtick fence.
 * @param {string} code - Code.
 * @param {string} language - Valid language id.
 * @param {string} filename - Clean file name label.
 * @returns {string} Markdown.
 */
const titledFence = (code, language, filename) => {
  const char = filename.includes('`') ? '~' : '`';
  const runs = code.match(char === '`' ? /`{3,}/g : /~{3,}/g) || [];
  const marks = char.repeat(Math.max(2, ...runs.map((run) => run.length)) + 1);
  const title = filename.replace(/[\\"]/g, (ch) => `\\${ch}`);
  return `${marks}${language} title="${title}"\n${code.replace(/\n$/, '')}\n${marks}`;
};

/** GFM table cell. */
const cell = (html, options) => oneLine(md(html, options)) || ' ';

/** @type {Record<string, (block: object, options: object, render: Function) => string>} */
const RENDERERS = {
  paragraph: (b, o) => md(b.data.text, o),
  header: (b, o) => {
    const text = oneLine(md(b.data.text, o));
    return text ? `${'#'.repeat(b.data.level)} ${text}` : '';
  },
  quote: (b, o) => {
    const text = md(b.data.text, o);
    const caption = md(b.data.caption, o);
    if (!text && !caption) return '';
    return prefixLines(caption ? `${text}\n\n— ${caption}` : text, '> ');
  },
  list: (b, o) =>
    listLines(
      b.data.items,
      b.data.style,
      Number.isInteger(b.data.meta && b.data.meta.start) ? b.data.meta.start : 1,
      o,
      '',
      0
    ).join('\n'),
  checklist: (b, o) =>
    b.data.items
      .map((item) =>
        `${o[LIST_ALT] === true ? '*' : '-'} [${item.checked ? 'x' : ' '}] ${oneLine(md(item.text, o))}`.trimEnd()
      )
      .join('\n'),
  warning: (b, o) => {
    const title = md(b.data.title, o);
    const message = md(b.data.message, o);
    return prefixLines([title ? `**${oneLine(title)}**` : '', message].filter(Boolean).join('\n\n'), '> ');
  },
  alert: (b, o) => {
    const message = md(b.data.message, o);
    return message ? prefixLines(message, '> ') : '';
  },
  toggle: (b, o, render) =>
    [b.data.text ? `**${oneLine(md(b.data.text, o))}**` : '', render(b.children)]
      .filter(Boolean)
      .join('\n\n'),
  code: (b) => (b.data.code ? fence(b.data.code) : ''),
  codeFlask: (b) =>
    b.data.code || b.data.filename ? fence(b.data.code, b.data.language, b.data.filename || '') : '',
  raw: (b, o) => {
    if (o.rawHtml !== 'allow' || typeof o.sanitizeRaw !== 'function') return '';
    const html = o.sanitizeRaw(String(b.raw.html || ''));
    return typeof html === 'string' ? html.trim() : '';
  },
  // Columns (2.6): Markdown has no columns, so the content is flattened column by column
  // (lossy: the layout is lost, the reading order is kept). Headings keep their level.
  columns: (b, o) =>
    b.data.columns
      .flatMap((column) =>
        groupColumnItems(column.items.filter((item) => md(item.text, o))).map((run) => {
          if (run.kind === 'list')
            return listLines(
              run.items.map((item) => ({ content: item.text, items: [] })),
              run.style,
              1,
              o,
              '',
              0
            ).join('\n');
          const text = md(run.item.text, o);
          return run.kind === 'heading' ? `${'#'.repeat(run.item.level)} ${oneLine(text)}` : text;
        })
      )
      .join('\n\n'),
  table: (b, o) => {
    const rows = b.data.content.filter((row) => row.length);
    if (!rows.length) return '';
    const width = Math.max(...rows.map((row) => row.length));
    const line = (row) => `| ${Array.from({ length: width }, (_, i) => cell(row[i] || '', o)).join(' | ')} |`;
    const head = b.data.withHeadings ? rows[0] : [];
    const body = b.data.withHeadings ? rows.slice(1) : rows;
    // 2.4: GFM alignment row. Merged cells cannot be expressed: the text stays in
    // the first cell and the covered cells are empty. The caption is a paragraph before the table.
    const align = Array.isArray(b.data.align) ? b.data.align : [];
    const table = [
      line(head),
      `| ${Array.from({ length: width }, (_, i) => ALIGN_RULES[align[i]] || '---').join(' | ')} |`,
      ...body.map(line),
    ].join('\n');
    const caption = b.data.caption ? oneLine(md(b.data.caption, o)) : '';
    return caption ? `${caption}\n\n${table}` : table;
  },
  image: (b, o) => {
    const file = resolveMedia(b.data.file, b, o);
    if (!file.url) return '';
    const alt = b.raw.decorative === true ? '' : escapeMarkdown(oneLine(file.alt || ''));
    const caption = inlineToText(b.data.caption);
    return `![${alt}](${linkUrl(file.url)}${linkTitle(caption)})`;
  },
  simpleImage: (b) => {
    if (!b.data.url) return '';
    const text =
      typeof b.data.alt === 'string' && b.data.alt.trim() ? b.data.alt : inlineToText(b.data.caption);
    const alt = b.data.decorative === true ? '' : escapeMarkdown(oneLine(text));
    return `![${alt}](${linkUrl(b.data.url)})`;
  },
  gallery: (b, o) => {
    const lines = b.data.images
      .map((image) => {
        const file = resolveMedia(image.file, b, o);
        if (!file.url) return '';
        const alt = image.decorative ? '' : escapeMarkdown(oneLine(file.alt || ''));
        return `![${alt}](${linkUrl(file.url)}${linkTitle(inlineToText(image.caption))})`;
      })
      .filter(Boolean);
    if (!lines.length) return '';
    const caption = oneLine(md(b.data.caption, o));
    return [lines.join('\n'), caption].filter(Boolean).join('\n\n');
  },
  video: (b, o) => mediaLink('video', b, o),
  audio: (b, o) => mediaLink('audio', b, o),
  linkTool: (b) =>
    b.data.link ? `[${escapeMarkdown(b.data.meta.title || b.data.link)}](${linkUrl(b.data.link)})` : '',
  attaches: (b) => {
    const file = b.data.file;
    if (!file.url) return '';
    return `[${escapeMarkdown(b.data.title || file.title || file.name || file.url)}](${linkUrl(file.url)})`;
  },
  embed: (b, o) => {
    const href = b.data.source || b.data.embed;
    if (!href) return '';
    return `[${oneLine(md(b.data.caption, o)) || escapeMarkdown(b.data.service || href)}](${linkUrl(href)})`;
  },
  personality: (b) => {
    const d = b.data;
    return [
      d.name ? `**${escapeMarkdown(d.name)}**` : '',
      d.description ? escapeMarkdown(d.description) : '',
      d.link ? `[${escapeMarkdown(d.link)}](${linkUrl(d.link)})` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  },
  button: (b) => {
    if (!b.data.text) return '';
    return b.data.link
      ? `[${escapeMarkdown(b.data.text)}](${linkUrl(b.data.link)})`
      : escapeMarkdown(b.data.text);
  },
  delimiter: () => '---',
  // 2.23: sponsored content (only active campaigns reach the renderer); the disclosure comes first.
  sponsored: (b) => {
    const d = b.data;
    const price = sponsoredPriceLine(d);
    const affiliate = sponsoredAffiliateText(d);
    const cta = d.cta || DEFAULT_SPONSORED_CTA;
    return [
      `**${escapeMarkdown(oneLine(sponsoredDisclosure(d)))}** · ${escapeMarkdown(oneLine(sponsoredBy(d)))}`,
      `**${escapeMarkdown(oneLine(d.headline))}**`,
      d.product && d.product !== d.headline ? escapeMarkdown(oneLine(d.product)) : '',
      d.description ? escapeMarkdown(oneLine(d.description)) : '',
      price ? `Price: ${escapeMarkdown(price)}` : '',
      d.url ? `[${escapeMarkdown(oneLine(cta))}](${linkUrl(d.url)})` : '',
      affiliate ? escapeMarkdown(oneLine(affiliate)) : '',
      d.termsUrl ? `[Advertising terms](${linkUrl(d.termsUrl)})` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  },
  // 2.20: a break writes nothing; the end of a teaser writes the marker and the continue link.
  paywall: (b) => {
    if (!b.teaser) return '';
    const href = b.teaser.continueUrl
      ? sanitizeUrl(b.teaser.continueUrl, { schemes: ['http', 'https'] })
      : '';
    const marker = escapeMarkdown(b.teaser.marker);
    // 2.21: the paywall offer, only with what the site configured (no invented price or checkout).
    const offer = b.teaser.offer || null;
    const parts = [marker];
    if (offer) {
      const priceLine = offerPriceLine(offer);
      parts.push(
        `**${escapeMarkdown(oneLine(offer.title))}**${priceLine ? `: ${escapeMarkdown(priceLine)}` : ''}`
      );
      if (offer.description) parts.push(escapeMarkdown(oneLine(offer.description)));
      const offerHref = offer.url ? sanitizeUrl(offer.url, { schemes: ['http', 'https'] }) : '';
      const termsHref = offer.termsUrl ? sanitizeUrl(offer.termsUrl, { schemes: ['http', 'https'] }) : '';
      const links = [
        offerHref ? `[${escapeMarkdown(oneLine(offer.actionLabel))}](${linkUrl(offerHref)})` : '',
        termsHref ? `[Terms](${linkUrl(termsHref)})` : '',
      ].filter(Boolean);
      if (links.length) parts.push(links.join(' · '));
    }
    if (href)
      parts.push(`[${escapeMarkdown(oneLine(b.teaser.continueLabel || CONTINUE_LABEL))}](${linkUrl(href)})`);
    return parts.join('\n\n');
  },
  math: (b) => (b.data.display === false ? inlineMath(b.data.tex) : displayMath(b.data.tex)),
  // Component blocks (2.5): site-specific; nothing unless `overrides.component` returns Markdown.
  component: () => '',
  toc: (b, o) => {
    const tree = buildTocTree(b.headings || [], b.data);
    if (!tree.length) return '';
    const ordered = b.data.style === 'ordered';
    const alt = o[LIST_ALT] === true;
    const lines = (nodes, indent) =>
      nodes.flatMap((node, index) => {
        const top = alt && indent === '';
        const marker = ordered ? `${index + 1}${top ? ')' : '.'}` : top ? '*' : '-';
        const text = escapeMarkdown(node.text);
        // Markdown has no heading ids of its own: entries link to the GitHub-style slug
        // that Markdown renderers (GitHub, markdown-it-anchor, rehype-slug) give the heading.
        const entry = b.linkHeadings && node.slug ? `[${text}](#${linkUrl(node.slug)})` : text;
        return [
          `${indent}${marker} ${entry}`,
          ...lines(node.children, `${indent}${' '.repeat(marker.length + 1)}`),
        ];
      });
    const title = b.data.title.trim();
    return [title ? `**${escapeMarkdown(title)}**` : '', lines(tree, '').join('\n')]
      .filter(Boolean)
      .join('\n\n');
  },
};

/**
 * Markdown of a video or audio block: a link to the file plus the caption.
 * @param {'video'|'audio'} kind - Block kind.
 * @param {object} b - Prepared block.
 * @param {object} o - Render options.
 * @returns {string} Markdown.
 */
function mediaLink(kind, b, o) {
  const file = resolveMedia(b.data.file, b, o, { mimePrefix: `${kind}/` });
  if (!file.url) return '';
  const caption = oneLine(md(b.data.caption, o));
  const link = `[${escapeMarkdown(oneLine(b.data.title || file.name || file.url))}](${linkUrl(file.url)})`;
  return [link, caption].filter(Boolean).join('\n\n');
}

/**
 * Markdown of a code-registered block: its `markdown(data, helpers)` result
 * (helpers: `escape`, `inline`, `text`), else the text and inline fields in
 * schema order as escaped paragraphs.
 * @param {object} block - Prepared block with `definition`.
 * @param {object} opts - Render options.
 * @returns {string} Markdown.
 */
const registeredMarkdown = (block, opts) => {
  const { definition } = block;
  if (definition.markdown) {
    try {
      const out = definition.markdown(block.data, {
        escape: escapeMarkdown,
        inline: (html) => md(html, opts),
        text: (html) => inlineToText(html),
      });
      if (typeof out === 'string') return out;
    } catch {
      // The default Markdown below is used.
    }
  }
  return definition
    .fields(block.data)
    .map((field) => (field.kind === 'html' ? md(field.value, opts) : escapeMarkdown(field.value.trim())))
    .filter(Boolean)
    .join('\n\n');
};

/**
 * Renders Magic Editor X content to Markdown.
 * @param {unknown} value - Stored field value.
 * @param {import('../../types/render').RenderOptions} [options] - Options (`overrides` return Markdown).
 * @returns {string} Markdown ('' for empty or invalid input).
 */
export const renderMarkdown = (value, options = {}) => {
  const opts = options && typeof options === 'object' ? options : {};
  const previous = notes;
  // GFM footnote labels: numbers, or `<prefix>n` when `footnotes.prefix` is set.
  const prefix =
    opts.footnotes && typeof opts.footnotes === 'object' && typeof opts.footnotes.prefix === 'string'
      ? footnoteOptions(opts).prefix
      : '';
  notes = { numbers: createFootnoteNumbers(), items: [], prefix };
  try {
    const markdown = renderContent(value, opts);
    if (!notes.items.length) return withLabel(markdown, opts, (text) => `*${escapeMarkdown(text)}*`);
    const definitions = notes.items.map((item) => {
      const body = inlineMarkdown(item.note, opts).trim().replace(/\n/g, '\n    ');
      return `[^${item.label}]: ${body}`.trimEnd();
    });
    return withLabel(
      [markdown, definitions.join('\n')].filter(Boolean).join('\n\n'),
      opts,
      (text) => `*${escapeMarkdown(text)}*`
    );
  } finally {
    notes = previous;
  }
};

/**
 * Markdown of the blocks (footnote definitions excluded).
 * @param {unknown} value - Stored field value.
 * @param {object} opts - Options.
 * @returns {string} Markdown.
 */
const renderContent = (value, opts) => {
  const renderBlock = (block, o) => {
    const override = overrideFor(o, block.type);
    if (override) {
      const out = override(
        {
          id: block.id,
          type: block.type,
          data: block.data,
          tunes: block.tunes,
          children: block.children,
        },
        { escape: escapeMarkdown, inline: (html) => md(html, o), renderChildren: render }
      );
      if (typeof out === 'string') return out;
    }
    if (block.known) return RENDERERS[block.type](block, o, render);
    if (block.definition) return registeredMarkdown(block, o);
    return scalarFields(block.data)
      .map(([, v]) => md(v, o))
      .filter(Boolean)
      .join('\n\n');
  };
  /**
   * Probes the list marker a block starts with, without recording its footnotes.
   * @param {object} block - Prepared block.
   * @returns {string|null} Marker.
   */
  const probeMarker = (block) => {
    const real = notes;
    notes = real ? { numbers: createFootnoteNumbers(), items: [], prefix: real.prefix } : null;
    try {
      const text = renderBlock(block, opts);
      return typeof text === 'string' ? firstListMarker(text) : null;
    } finally {
      notes = real;
    }
  };
  function render(blocks) {
    const out = [];
    let previous = null;
    for (const block of blocks) {
      // Two lists with the same marker would become one list: the second one uses the other marker.
      const alt = previous !== null && probeMarker(block) === previous;
      const text = renderBlock(block, alt ? { ...opts, [LIST_ALT]: true } : opts);
      if (!text || text.trim() === '') continue;
      out.push(text);
      previous = lastListMarker(text);
    }
    return out.join('\n\n');
  }
  return render(annotateHeadings(prepareBlocks(value, opts), opts));
};
