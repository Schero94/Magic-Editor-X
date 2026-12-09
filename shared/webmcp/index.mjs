/**
 * `magic-editor-x/webmcp` (2.28): WebMCP tools for the article a reader has open.
 *
 * WebMCP (https://webmachinelearning.github.io/webmcp/, a Draft Community Group Report of the W3C
 * Web Machine Learning Community Group, checked 2026-12-09) lets a page register JavaScript tools
 * with `document.modelContext.registerTool()` that an agent in the browser can call: the browser's
 * own assistant, an extension or an in-page agent. This module turns the Magic Agentic Web (MAW
 * 1.0) document the page already rendered for this reader into a few tools:
 *
 * - `read-article`, `list-offers`, `list-links` (read-only) answer from that document only. No
 *   request for article content is made, so a tool can never return more than the page shows this
 *   reader: a paywalled article answers with its free preview and its offers.
 * - `show-link` scrolls to a link of the article and focuses it, so the reader can open it with one
 *   click. It never navigates, submits or buys anything (the spec defines no user-confirmation
 *   API yet, so the reader's own click is the confirmation).
 * - `search-articles`, `list-sections` (`registerSiteTools`) call the site's own public,
 *   same-origin endpoints without cookies; no Strapi admin URL and no token is ever in the browser.
 *
 * Rules: opt-in and browser only (nothing runs at import; without `document.modelContext` every
 * call returns at once and no polyfill is loaded), outputs bounded (parts of about 1,200
 * characters, lists of 20), the sponsorship disclosure in every answer of a page with paid
 * placements (and, 2.30, the publisher's AI provenance where the document has it), input checked
 * against each tool's `inputSchema`, tools registered all at once or not
 * at all, an `AbortSignal` unregisters them (single-page app navigation), `Permissions-Policy:
 * tools=()` is respected, cross-origin frames see the tools only through `exposedTo`.
 *
 * Self-contained (no imports), so the source file can be served to browsers as it is.
 */

/** The WebMCP draft this module follows. */
export const WEBMCP_SPEC = Object.freeze({
  url: 'https://webmachinelearning.github.io/webmcp/',
  status: 'Draft Community Group Report',
  checked: '2026-12-09',
});

/** Tool names (before the optional `prefix`). */
export const WEBMCP_TOOLS = Object.freeze({
  readArticle: 'read-article',
  listOffers: 'list-offers',
  listLinks: 'list-links',
  showLink: 'show-link',
  searchArticles: 'search-articles',
  listSections: 'list-sections',
});

/** Default tool titles (shown by browsers in their own UI; localise them with `titles`). */
export const DEFAULT_WEBMCP_TITLES = Object.freeze({
  readArticle: 'Read article',
  listOffers: 'List offers',
  listLinks: 'List links',
  showLink: 'Show link',
  searchArticles: 'Search articles',
  listSections: 'List sections',
});

/** Default notes written into tool answers (`labels` overrides them; plain text). */
export const DEFAULT_WEBMCP_LABELS = Object.freeze({
  sponsoredNote: 'This page contains paid placements (advertising). Items marked sponsored are ads.',
  previewNote:
    'This is the free preview of a paywalled article. The full text is on the publisher’s site; list-offers shows how to get it.',
  offersNote: 'Each link opens the offer on the publisher’s site. Nothing is bought by these tools.',
  shownNote: 'The link is focused on the page. The reader opens it with a click.',
  notShownNote: 'The link is not on this page. Give the URL to the reader.',
});

/** Default characters per part of `read-article` (Chrome suggests about 1.5K characters per output). */
export const DEFAULT_PART_SIZE = 1200;
const MIN_PART = 300;
const MAX_PART = 20000;
/** Most characters of the document's Markdown or text that the tools read. */
const MAX_SOURCE = 200000;
const MAX_URL = 2048;
const LIST_SIZE = 20;
const MAX_LIST = 400;
const MAX_JSON = 4 * 1024 * 1024;
const MAX_RESPONSE = 256 * 1024;
const FETCH_TIMEOUT = 5000;
const PREFIX = /^[A-Za-z0-9_.-]{0,15}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// eslint-disable-next-line no-control-regex -- control characters are exactly what is removed
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
// eslint-disable-next-line no-control-regex -- control characters, spaces and backslashes are refused in URLs
const URL_UNSAFE = /[\u0000- \u007f-\u009f\\]/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * One line of plain text, bounded.
 * @param {unknown} value - Candidate.
 * @param {number} max - Most characters.
 * @returns {string} Text or ''.
 */
const line = (value, max) => {
  if (typeof value !== 'string') return '';
  const text = value.replace(CONTROL, '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/**
 * Multi-line text (Markdown or plain text), bounded; line breaks are kept.
 * @param {unknown} value - Candidate.
 * @param {number} max - Most characters.
 * @returns {string} Text or ''.
 */
const multiline = (value, max) =>
  typeof value === 'string' ? value.replace(/\r\n?/g, '\n').replace(CONTROL, '').slice(0, max).trim() : '';

/**
 * An absolute http(s) URL, or ''. `http:` only for local hosts; no credentials, no control
 * characters, spaces or backslashes, at most 2048 characters. Site-relative paths resolve
 * against `base`.
 * @param {unknown} value - Candidate.
 * @param {string} [base] - Base URL for site-relative paths.
 * @returns {string} URL or ''.
 */
const cleanUrl = (value, base) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > MAX_URL || URL_UNSAFE.test(text)) return '';
  const relative = text.startsWith('/') && !text.startsWith('//');
  if (!relative && !/^https?:\/\//i.test(text)) return '';
  if (relative && !base) return '';
  let url;
  try {
    url = new URL(text, relative ? base : undefined);
  } catch {
    return '';
  }
  if (url.username || url.password) return '';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) return '';
  return url.href.length > MAX_URL ? '' : url.href;
};

/**
 * The origins a tool is exposed to besides its own (`exposedTo`), or null when one is invalid.
 * Only potentially trustworthy origins: https, or http on a local host.
 * @param {unknown} list - Candidate list.
 * @returns {string[]|null} Origins.
 */
const cleanOrigins = (list) => {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 20) return null;
  const out = [];
  for (const item of list) {
    const url = cleanUrl(item);
    if (!url) return null;
    const { origin } = new URL(url);
    if (!out.includes(origin)) out.push(origin);
  }
  return out;
};

/**
 * Whether WebMCP can be used in a document.
 *
 * `available` when `document.modelContext.registerTool` exists and the Permissions Policy does not
 * turn the `tools` feature off; `not-allowed` when the policy is known to turn it off;
 * `unsupported` otherwise (no document, no secure context, no browser support). The policy check
 * is only trusted when the browser lists the feature; `registerTool` rejects with
 * `NotAllowedError` in any case.
 * @param {Document} [root] - Document (default: the global `document`).
 * @returns {'available'|'not-allowed'|'unsupported'} Availability.
 */
export const webMcpAvailability = (root = globalThis.document) => {
  if (!root || typeof root !== 'object') return 'unsupported';
  let context;
  try {
    context = root.modelContext;
  } catch {
    return 'unsupported';
  }
  if (!context || typeof context.registerTool !== 'function') return 'unsupported';
  const policy = root.permissionsPolicy || root.featurePolicy;
  try {
    if (
      policy &&
      typeof policy.features === 'function' &&
      typeof policy.allowsFeature === 'function' &&
      policy.features().includes('tools') &&
      !policy.allowsFeature('tools')
    )
      return 'not-allowed';
  } catch {
    // An unreadable policy leaves the decision to registerTool.
  }
  return 'available';
};

/**
 * Reads a MAW document that the page embedded as JSON
 * (`<script type="application/json" id="mex-agentic">`, written with `serializeJsonLd` from
 * `magic-editor-x/agentic`). At most 4 MB; anything else gives null.
 * @param {string|Element} [target] - Selector or element (default `#mex-agentic`).
 * @param {Document} [root] - Document (default: the global `document`).
 * @returns {object|null} Parsed document.
 */
export const readAgenticDocument = (target = '#mex-agentic', root = globalThis.document) => {
  let element = target;
  try {
    if (typeof target === 'string') element = root ? root.querySelector(target) : null;
  } catch {
    return null;
  }
  if (!element || typeof element.textContent !== 'string') return null;
  const type = typeof element.getAttribute === 'function' ? element.getAttribute('type') : null;
  if (type !== 'application/json') return null;
  const text = element.textContent;
  if (!text || text.length > MAX_JSON) return null;
  try {
    const value = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
};

/**
 * The parts of the page model the tools read, from a MAW 1.0 document. Bounded and re-checked
 * (URLs, lengths), so a broken or oversized document cannot produce unbounded answers.
 * @param {unknown} doc - MAW document.
 * @returns {object|null} Page model, or null when the value is not a MAW 1.0 document.
 */
const pageOf = (doc) => {
  if (!isObject(doc) || doc.schemaVersion !== '1.0' || !['document', 'premiumContent'].includes(doc.type))
    return null;
  const fallback = isObject(doc.fallback) ? doc.fallback : {};
  const url = cleanUrl(doc.canonicalUrl);
  const status = isObject(doc.access) ? doc.access.status : 'open';
  const sponsorships = (Array.isArray(doc.sponsorships) ? doc.sponsorships : [])
    .filter(isObject)
    .slice(0, 50)
    .map((item) => ({
      disclosure: line(item.disclosure, 200) || 'Sponsored',
      advertiser: line(item.advertiser, 200),
      ...(item.affiliate === true ? { affiliate: true } : {}),
      blockId: typeof item.blockId === 'string' ? item.blockId : null,
    }))
    .filter((item) => item.advertiser);
  const sponsoredBlocks = new Set(sponsorships.map((item) => item.blockId).filter(Boolean));
  const provenance = provenanceOf(doc.provenance);
  const offers = (Array.isArray(doc.offers) ? doc.offers : [])
    .filter(isObject)
    .slice(0, 20)
    .map((offer) => {
      const out = { title: line(offer.title, 300) };
      if (typeof offer.id === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(offer.id)) out.id = offer.id;
      const description = line(offer.description, 600);
      if (description) out.description = description;
      const price = isObject(offer.price) ? line(offer.price.text, 40) : '';
      if (price) out.price = price;
      const summary = line(offer.summary, 600);
      if (summary) out.summary = summary;
      if (typeof offer.billingModel === 'string') out.billing = line(offer.billingModel, 40);
      if (typeof offer.availability === 'string') out.availability = line(offer.availability, 40);
      const link = cleanUrl(offer.url);
      if (link) out.url = link;
      const label = line(offer.actionLabel, 120);
      if (label && link) out.label = label;
      const terms = cleanUrl(offer.termsUrl);
      if (terms) out.termsUrl = terms;
      return out;
    })
    .filter((offer) => offer.title);
  const items = [];
  const seen = new Set();
  for (const action of (Array.isArray(doc.actions) ? doc.actions : []).filter(isObject).slice(0, MAX_LIST)) {
    const link = cleanUrl(action.url);
    if (!link || seen.has(link)) continue;
    seen.add(link);
    items.push({
      kind: 'action',
      type: line(action.type, 40),
      label: line(action.label, 120) || link,
      url: link,
      ...(action.sponsored === true ? { sponsored: true } : {}),
    });
  }
  for (const item of (Array.isArray(doc.links) ? doc.links : []).filter(isObject).slice(0, MAX_LIST)) {
    const link = cleanUrl(item.url);
    if (!link || seen.has(link) || items.length >= MAX_LIST) continue;
    seen.add(link);
    items.push({
      kind: 'link',
      label: line(item.text, 120) || link,
      url: link,
      ...(sponsoredBlocks.has(item.blockId) ? { sponsored: true } : {}),
    });
  }
  const known = new Map(items.map((item) => [item.url, item.label]));
  for (const offer of offers) {
    if (offer.url && !known.has(offer.url)) known.set(offer.url, offer.label || offer.title);
    if (offer.termsUrl && !known.has(offer.termsUrl)) known.set(offer.termsUrl, offer.title);
  }
  return {
    title: line(doc.title, 300) || null,
    url: url || null,
    language: typeof doc.locale === 'string' ? line(doc.locale, 35) : null,
    access: status === 'locked' ? 'preview' : status === 'unlocked' ? 'unlocked' : 'free',
    markdown: multiline(fallback.markdown, MAX_SOURCE),
    text: multiline(fallback.text, MAX_SOURCE),
    offers,
    items,
    known,
    sponsorships,
    provenance,
  };
};

/** 2.30: origins of the MAW `provenance` key. */
const ORIGINS = ['human', 'ai-assisted', 'ai-generated'];

/**
 * The publisher's AI provenance of the article (MAW `provenance`, 2.30), cleaned, or null.
 * @param {unknown} value - MAW `provenance`.
 * @returns {{ origin: string, editoriallyReviewed: boolean, reviewedAt?: string, label?: string }|null} Provenance.
 */
const provenanceOf = (value) => {
  if (!isObject(value) || !ORIGINS.includes(value.origin)) return null;
  const out = { origin: value.origin, editoriallyReviewed: value.editoriallyReviewed === true };
  if (
    out.editoriallyReviewed &&
    typeof value.reviewedAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.reviewedAt)
  )
    out.reviewedAt = value.reviewedAt;
  const label = line(value.label, 200);
  if (label) out.label = label;
  return out;
};

/**
 * Splits text into parts of at most `size` characters, at a paragraph, line or word boundary when
 * one is in the second half of the part.
 * @param {string} text - Text.
 * @param {number} size - Characters per part.
 * @returns {string[]} Parts (one empty part for empty text).
 */
export const splitParts = (text, size = DEFAULT_PART_SIZE) => {
  const parts = [];
  let rest = typeof text === 'string' ? text.trim() : '';
  while (rest.length > size) {
    const window = rest.slice(0, size);
    let cut = -1;
    for (const mark of ['\n\n', '\n', ' ']) {
      const at = window.lastIndexOf(mark);
      if (at >= size / 2) {
        cut = at;
        break;
      }
    }
    if (cut < 0) cut = size;
    parts.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  parts.push(rest);
  return parts;
};

/**
 * Checks a tool input against the tool's own (flat) input schema: an object with known keys only,
 * required keys, strings (`enum`, `minLength`, `maxLength`) and integers (`minimum`, `maximum`).
 * @param {object} schema - Input schema of the tool.
 * @param {unknown} input - Input object.
 * @returns {string|null} A message the agent can act on, or null when the input is valid.
 */
export const checkToolInput = (schema, input) => {
  const value = input === undefined || input === null ? {} : input;
  if (!isObject(value)) return 'The input must be a JSON object.';
  const properties = schema.properties || {};
  const allowed = Object.keys(properties);
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      return `Unknown input "${line(key, 40)}". Allowed: ${allowed.length ? allowed.join(', ') : 'none'}.`;
  for (const key of schema.required || [])
    if (value[key] === undefined || value[key] === null) return `"${key}" is required.`;
  for (const [key, rule] of Object.entries(properties)) {
    const item = value[key];
    if (item === undefined) continue;
    if (rule.type === 'string') {
      if (typeof item !== 'string') return `"${key}" must be a string.`;
      if (rule.minLength !== undefined && item.trim().length < rule.minLength)
        return `"${key}" must not be empty.`;
      if (rule.maxLength !== undefined && item.length > rule.maxLength)
        return `"${key}" must be at most ${rule.maxLength} characters.`;
      if (rule.enum && !rule.enum.includes(item)) return `"${key}" must be one of: ${rule.enum.join(', ')}.`;
    } else if (rule.type === 'integer') {
      if (!Number.isInteger(item)) return `"${key}" must be a whole number.`;
      if (rule.minimum !== undefined && item < rule.minimum)
        return `"${key}" must be ${rule.minimum} or more.`;
      if (rule.maximum !== undefined && item > rule.maximum)
        return `"${key}" must be ${rule.maximum} or less.`;
    }
  }
  return null;
};

/** A tool answer for a problem the agent can act on. */
const failure = (code, message) => ({ error: { code, message } });

/**
 * Settings shared by both registration functions.
 * @param {object} options - Caller options.
 * @returns {{ prefix: string, titles: object, labels: object, untrusted: boolean }|null} Settings, or null for an invalid prefix.
 */
const commonSettings = (options) => {
  const prefix = typeof options.prefix === 'string' ? options.prefix : '';
  if (!PREFIX.test(prefix)) return null;
  const pick = (source, defaults, max) => {
    const out = { ...defaults };
    if (isObject(source))
      for (const key of Object.keys(defaults)) {
        const text = line(source[key], max);
        if (text) out[key] = text;
      }
    return out;
  };
  return {
    prefix,
    titles: pick(options.titles, DEFAULT_WEBMCP_TITLES, 80),
    labels: pick(options.labels, DEFAULT_WEBMCP_LABELS, 300),
    untrusted: options.untrustedContent === true,
  };
};

/**
 * Builds one tool definition (`ModelContextTool`). The callback checks the input first, answers
 * problems as `{ error: { code, message } }` and never throws.
 * @param {object} spec - Tool parts.
 * @returns {object} Tool definition.
 */
const defineTool = ({ name, title, description, inputSchema, annotations, run }) => ({
  name,
  title,
  description,
  inputSchema,
  annotations: {
    readOnlyHint: annotations.readOnlyHint === true,
    untrustedContentHint: annotations.untrustedContentHint === true,
    consequentialHint: false,
  },
  async execute(input, options) {
    const problem = checkToolInput(inputSchema, input);
    if (problem) return failure('invalid_input', problem);
    const signal = options && options.signal;
    try {
      return await run(input || {}, signal);
    } catch {
      if (signal && signal.aborted) return failure('cancelled', 'The call was cancelled.');
      return failure('failed', 'The tool could not finish. The reader can use the page itself.');
    }
  },
});

/**
 * The tools of one article page, built from its MAW document. Nothing is registered: pass them to
 * `document.modelContext.registerTool()` yourself, or use `registerWebMcpTools`.
 * @param {object} doc - MAW 1.0 document the page rendered for this reader (`?mex=agent`, the
 *   digest's `agentic`, or `renderAgentic` on the value the reader got).
 * @param {object} [options] - `prefix`, `titles`, `labels`, `partSize` (300 to 20,000, default
 *   1,200), `format` (`markdown` or `text`), `tools` (turn single tools off: `{ showLink: false }`),
 *   `untrustedContent` (`untrustedContentHint`, for pages with user-generated content) and `root`
 *   (the DOM document for `show-link`).
 * @returns {Array<object>|null} Tool definitions, or null when the document or an option is invalid.
 */
export const webMcpArticleTools = (doc, options = {}) => {
  const opts = isObject(options) ? options : {};
  const settings = commonSettings(opts);
  const page = pageOf(doc);
  if (!settings || !page) return null;
  const partSize =
    Number.isInteger(opts.partSize) && opts.partSize >= MIN_PART && opts.partSize <= MAX_PART
      ? opts.partSize
      : DEFAULT_PART_SIZE;
  const defaultFormat = opts.format === 'text' ? 'text' : 'markdown';
  const enabled = isObject(opts.tools) ? opts.tools : {};
  const root = opts.root || globalThis.document;
  const { prefix, titles, labels, untrusted } = settings;
  const cache = new Map();
  const partsOf = (format) => {
    if (!cache.has(format))
      cache.set(format, splitParts(format === 'text' ? page.text : page.markdown, partSize));
    return cache.get(format);
  };

  // Every answer of a page with paid placements says so (`advertising`); sponsored items are also
  // marked one by one (`sponsored: true`).
  // 2.30: and every answer of an article with recorded AI provenance carries it (`provenance`).
  const disclosure = {
    ...(page.sponsorships.length
      ? {
          advertising: {
            note: labels.sponsoredNote,
            placements: page.sponsorships.map(({ disclosure: label, advertiser, affiliate }) => ({
              disclosure: label,
              advertiser,
              ...(affiliate ? { affiliate } : {}),
            })),
          },
        }
      : {}),
    ...(page.provenance ? { provenance: page.provenance } : {}),
  };
  const head = () => ({ title: page.title, url: page.url, access: page.access });

  const tools = [];
  tools.push(
    defineTool({
      name: `${prefix}${WEBMCP_TOOLS.readArticle}`,
      title: titles.readArticle,
      description:
        'Returns the article on this page as Markdown or plain text, as the reader sees it: a paywalled article returns its free preview. Long articles come in parts; the answer says how many.',
      inputSchema: {
        type: 'object',
        properties: {
          format: {
            type: 'string',
            enum: ['markdown', 'text'],
            description: `markdown keeps headings, lists and links; text is plain. Default ${defaultFormat}.`,
          },
          part: {
            type: 'integer',
            minimum: 1,
            description: 'Part of a long article, starting at 1.',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, untrustedContentHint: untrusted },
      run: async (input) => {
        const format = input.format || defaultFormat;
        const parts = partsOf(format);
        const part = input.part || 1;
        if (part > parts.length)
          return failure(
            'invalid_input',
            `"part" must be between 1 and ${parts.length}; this article has ${parts.length} part(s).`
          );
        return {
          ...head(),
          ...(page.language ? { language: page.language } : {}),
          ...(page.access === 'preview' ? { note: labels.previewNote } : {}),
          format,
          part,
          parts: parts.length,
          content: parts[part - 1],
          ...disclosure,
        };
      },
    })
  );

  if (page.offers.length && enabled.listOffers !== false)
    tools.push(
      defineTool({
        name: `${prefix}${WEBMCP_TOOLS.listOffers}`,
        title: titles.listOffers,
        description:
          'Lists the offers that give access to this article, such as a subscription, a single purchase or a free registration, with price, terms and the link where the reader can take one.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, untrustedContentHint: untrusted },
        run: async () => ({ ...head(), offers: page.offers, note: labels.offersNote, ...disclosure }),
      })
    );

  if (page.items.length && enabled.listLinks !== false)
    tools.push(
      defineTool({
        name: `${prefix}${WEBMCP_TOOLS.listLinks}`,
        title: titles.listLinks,
        description:
          'Lists the actions and links of this article, such as booking, downloads and related pages, with label, URL and whether each one is a paid placement. Long lists come in parts of 20.',
        inputSchema: {
          type: 'object',
          properties: {
            part: { type: 'integer', minimum: 1, description: 'Part of the list, starting at 1.' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, untrustedContentHint: untrusted },
        run: async (input) => {
          const parts = Math.max(1, Math.ceil(page.items.length / LIST_SIZE));
          const part = input.part || 1;
          if (part > parts) return failure('invalid_input', `"part" must be between 1 and ${parts}.`);
          return {
            ...head(),
            part,
            parts,
            items: page.items.slice((part - 1) * LIST_SIZE, part * LIST_SIZE),
            ...disclosure,
          };
        },
      })
    );

  if (page.known.size && enabled.showLink !== false)
    tools.push(
      defineTool({
        name: `${prefix}${WEBMCP_TOOLS.showLink}`,
        title: titles.showLink,
        description:
          'Scrolls the page to one link of this article and focuses it, so the reader can open it with one click. It does not open the link. Use a URL from list-links or list-offers.',
        inputSchema: {
          type: 'object',
          properties: {
            url: {
              type: 'string',
              minLength: 1,
              maxLength: MAX_URL,
              description: 'The URL of the link, as list-links or list-offers returned it.',
            },
          },
          required: ['url'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, untrustedContentHint: false },
        run: async (input) => {
          const url = cleanUrl(input.url);
          if (!url || !page.known.has(url))
            return failure(
              'unknown_link',
              'This URL is not a link of this article. Use list-links or list-offers.'
            );
          const item = page.items.find((entry) => entry.url === url);
          const anchor = findAnchor(root, url, page.url);
          if (anchor) {
            if (typeof anchor.scrollIntoView === 'function') anchor.scrollIntoView({ block: 'center' });
            if (typeof anchor.focus === 'function') anchor.focus({ preventScroll: true });
          }
          return {
            url,
            label: page.known.get(url),
            ...(item && item.sponsored ? { sponsored: true } : {}),
            onPage: Boolean(anchor),
            opened: false,
            note: anchor ? labels.shownNote : labels.notShownNote,
            ...disclosure,
          };
        },
      })
    );
  return tools;
};

/**
 * The first visible `<a href>` of the page that points at a URL. A link of the public site may
 * be relative in the page (`/tours/book`) while the MAW document has it absolute with the public
 * site URL, so same-site links also match by path and query.
 * @param {Document|undefined} root - DOM document.
 * @param {string} url - Absolute URL.
 * @param {string|null} canonical - The article's canonical URL (its origin is the public site).
 * @returns {HTMLElement|null} Anchor.
 */
const findAnchor = (root, url, canonical) => {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const target = new URL(url);
  const site = canonical ? new URL(canonical).origin : null;
  const here = root.location ? root.location.origin : null;
  const anchors = Array.from(root.querySelectorAll('a[href]')).slice(0, 5000);
  const samePath = (a) =>
    site === target.origin &&
    here === a.origin &&
    a.pathname === target.pathname &&
    a.search === target.search;
  return anchors.find((a) => a.href === url) || anchors.find(samePath) || null;
};

/**
 * Registers a batch of tools: all of them, or none (a failed registration unregisters the others,
 * as Chrome's best practices ask). Never throws.
 * @param {Document} root - Document.
 * @param {Array<object>} tools - Tool definitions.
 * @param {{ signal?: AbortSignal, exposedTo?: string[] }} options - Unregister signal and origins.
 * @returns {Promise<{ status: string, tools: string[], error?: string }>} Result.
 */
const registerBatch = async (root, tools, { signal, exposedTo }) => {
  const context = root.modelContext;
  const batch = new AbortController();
  const stop = () => batch.abort(signal && signal.reason);
  if (signal) signal.addEventListener('abort', stop, { once: true });
  const registerOptions = { signal: batch.signal, ...(exposedTo.length ? { exposedTo } : {}) };
  const attempt = (tool) => {
    try {
      return Promise.resolve(context.registerTool(tool, registerOptions));
    } catch (error) {
      return Promise.reject(error);
    }
  };
  const all = Promise.all(tools.map(attempt));
  // Chrome 160+ and the polyfill: agents wait for the tools instead of reading a half-built list.
  if (typeof context.waitForToolsUntil === 'function') {
    try {
      context.waitForToolsUntil(all);
    } catch {
      // Older drafts: nothing to wait for.
    }
  }
  try {
    await all;
    return { status: 'registered', tools: tools.map((tool) => tool.name) };
  } catch (error) {
    batch.abort();
    if (signal) signal.removeEventListener('abort', stop);
    if (signal && signal.aborted) return { status: 'aborted', tools: [] };
    const name = error && typeof error.name === 'string' ? error.name : 'Error';
    return { status: name === 'NotAllowedError' ? 'not-allowed' : 'failed', tools: [], error: name };
  }
};

/**
 * Shared start of both registration functions: availability, signal and `exposedTo`.
 * @param {object} options - Caller options.
 * @returns {{ result?: object, root?: Document, exposedTo?: string[] }} Early result or the checked parts.
 */
const prepare = (options) => {
  const root = options.root || globalThis.document;
  const availability = webMcpAvailability(root);
  if (availability !== 'available') return { result: { status: availability, tools: [] } };
  if (options.signal && options.signal.aborted) return { result: { status: 'aborted', tools: [] } };
  const exposedTo = cleanOrigins(options.exposedTo);
  if (!exposedTo) return { result: { status: 'invalid', tools: [], problem: 'exposedTo' } };
  return { root, exposedTo };
};

/**
 * Registers the article tools of a page with WebMCP (`read-article`, `list-offers`, `list-links`,
 * `show-link`). Call it in the browser after the page has its MAW document, and abort `signal`
 * when the article leaves the screen (single-page app navigation). Without WebMCP it resolves at
 * once with `status: 'unsupported'`; it never throws.
 * @param {object} options - `document` (the MAW document), `signal`, `exposedTo` (https origins of
 *   cross-origin frames that may see the tools; default none), plus the options of
 *   `webMcpArticleTools`.
 * @returns {Promise<{ status: 'registered'|'unsupported'|'not-allowed'|'aborted'|'invalid'|'failed', tools: string[], problem?: string, error?: string }>} Result.
 */
export const registerWebMcpTools = async (options = {}) => {
  const opts = isObject(options) ? options : {};
  const ready = prepare(opts);
  if (ready.result) return ready.result;
  const tools = webMcpArticleTools(opts.document, { ...opts, root: ready.root });
  if (!tools)
    return { status: 'invalid', tools: [], problem: pageOf(opts.document) ? 'options' : 'document' };
  return registerBatch(ready.root, tools, { signal: opts.signal, exposedTo: ready.exposedTo });
};

/**
 * Reads JSON from a same-origin endpoint of the site: GET, no cookies (`credentials: 'omit'`),
 * redirects refused, 5 seconds, at most 256 KB.
 * @param {Function} fetchImpl - `fetch`.
 * @param {string} url - Absolute same-origin URL.
 * @param {AbortSignal|undefined} signal - Cancel signal of the tool call.
 * @returns {Promise<unknown>} Parsed JSON.
 * @throws {Error} When the request fails, times out, is too large or is not JSON.
 */
const getJson = async (fetchImpl, url, signal) => {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT);
  const combined =
    signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetchImpl(url, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    headers: { accept: 'application/json' },
    signal: combined,
  });
  const type = (response.headers && response.headers.get('content-type')) || '';
  if (!response.ok || !/json/i.test(type)) throw new Error('unavailable');
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_RESPONSE) throw new Error('too_large');
  const text = await response.text();
  if (text.length > MAX_RESPONSE) throw new Error('too_large');
  return JSON.parse(text);
};

/**
 * The list a site endpoint answered (`{ items: [...] }` or a plain array), bounded.
 * @param {unknown} value - Parsed JSON.
 * @param {number} max - Most items.
 * @returns {Array<object>} Items.
 */
const itemsOf = (value, max) =>
  (Array.isArray(value) ? value : isObject(value) && Array.isArray(value.items) ? value.items : [])
    .slice(0, max)
    .filter(isObject);

/**
 * Registers portal-wide tools that call the site's own public endpoints: `search-articles`
 * (`search`) and `list-sections` (`sections`). An endpoint is `{ url }` (a same-origin path or URL;
 * `search` gets `?q=<query>&limit=<n>` added) or a function that returns the items itself. Results
 * are cleaned: plain-text fields with length limits, links of this site (or `hosts`) only, and the
 * sponsorship note when a result is a paid placement. Never throws.
 * @param {object} options - `search`, `sections`, `signal`, `exposedTo`, `prefix`, `titles`,
 *   `labels`, `hosts` (extra link hosts), `untrustedContent`, `fetch` and `root`.
 * @returns {Promise<{ status: string, tools: string[], problem?: string, error?: string }>} Result.
 */
export const registerSiteTools = async (options = {}) => {
  const opts = isObject(options) ? options : {};
  const ready = prepare(opts);
  if (ready.result) return ready.result;
  const tools = webMcpSiteTools({ ...opts, root: ready.root });
  if (!tools) return { status: 'invalid', tools: [], problem: 'options' };
  if (!tools.length) return { status: 'invalid', tools: [], problem: 'no_tools' };
  return registerBatch(ready.root, tools, { signal: opts.signal, exposedTo: ready.exposedTo });
};

/**
 * The portal tools as definitions (see `registerSiteTools`), without registering them.
 * @param {object} options - As for `registerSiteTools`.
 * @returns {Array<object>|null} Tool definitions, or null for an invalid option.
 */
export const webMcpSiteTools = (options = {}) => {
  const opts = isObject(options) ? options : {};
  const settings = commonSettings(opts);
  if (!settings) return null;
  const root = opts.root || globalThis.document;
  const here = root && root.location ? root.location.href : '';
  if (!here) return null;
  const origin = new URL(here).origin;
  const hosts = (Array.isArray(opts.hosts) ? opts.hosts : [])
    .filter((host) => typeof host === 'string' && /^[a-z0-9.-]{1,253}$/i.test(host))
    .map((host) => host.toLowerCase());
  const fetchImpl = typeof opts.fetch === 'function' ? opts.fetch : globalThis.fetch;
  const { prefix, titles, labels, untrusted } = settings;

  /** An endpoint: a function, or a same-origin URL. */
  const endpointOf = (value) => {
    if (typeof value === 'function') return value;
    if (!isObject(value)) return undefined;
    const url = cleanUrl(value.url, here);
    if (!url || new URL(url).origin !== origin) return null;
    return url;
  };
  const siteLink = (value) => {
    const url = cleanUrl(value, here);
    if (!url) return '';
    const { origin: linkOrigin, hostname } = new URL(url);
    return linkOrigin === origin || hosts.includes(hostname) ? url : '';
  };
  const withNote = (list, body) =>
    list.some((item) => item.sponsored) ? { ...body, advertising: { note: labels.sponsoredNote } } : body;
  const load = async (endpoint, params, signal, max) => {
    if (typeof endpoint === 'function') return itemsOf(await endpoint({ ...params, signal }), max);
    const url = new URL(endpoint);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
    if (typeof fetchImpl !== 'function') throw new Error('no_fetch');
    return itemsOf(await getJson(fetchImpl, url.href, signal), max);
  };

  const search = endpointOf(opts.search);
  const sections = endpointOf(opts.sections);
  if (search === null || sections === null) return null;
  const tools = [];
  if (search)
    tools.push(
      defineTool({
        name: `${prefix}${WEBMCP_TOOLS.searchArticles}`,
        title: titles.searchArticles,
        description:
          'Searches the published articles of this site and returns up to 10 results with title, link, summary, section and date. Use it to find articles about a topic.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              minLength: 1,
              maxLength: 200,
              description: 'What to search for, in the reader’s words.',
            },
            limit: {
              type: 'integer',
              minimum: 1,
              maximum: 10,
              description: 'Most results (1-10, default 5).',
            },
          },
          required: ['query'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, untrustedContentHint: untrusted },
        run: async (input, signal) => {
          const limit = input.limit || 5;
          const query = line(input.query, 200);
          let raw;
          try {
            raw = await load(search, { q: query, limit }, signal, limit);
          } catch {
            if (signal && signal.aborted) return failure('cancelled', 'The call was cancelled.');
            return failure(
              'unavailable',
              'Search is not available right now. The reader can use the site search.'
            );
          }
          const results = raw
            .map((item) => {
              const url = siteLink(item.url);
              const title = line(item.title, 300);
              if (!url || !title) return null;
              const out = { title, url };
              const summary = line(item.summary || item.description, 500);
              if (summary) out.summary = summary;
              const section = line(item.section, 100);
              if (section) out.section = section;
              const date = typeof item.datePublished === 'string' ? item.datePublished : item.date;
              if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date))
                out.datePublished = line(date, 40);
              if (item.sponsored === true) out.sponsored = true;
              return out;
            })
            .filter(Boolean);
          return withNote(results, { query, results });
        },
      })
    );
  if (sections)
    tools.push(
      defineTool({
        name: `${prefix}${WEBMCP_TOOLS.listSections}`,
        title: titles.listSections,
        description: 'Lists the sections of this site, such as news, sport or culture, with their links.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, untrustedContentHint: untrusted },
        run: async (_input, signal) => {
          let raw;
          try {
            raw = await load(sections, {}, signal, 100);
          } catch {
            if (signal && signal.aborted) return failure('cancelled', 'The call was cancelled.');
            return failure('unavailable', 'The sections are not available right now.');
          }
          const list = raw
            .map((item) => {
              const url = siteLink(item.url);
              const name = line(item.name || item.title, 120);
              if (!url || !name) return null;
              const description = line(item.description, 300);
              return { name, url, ...(description ? { description } : {}) };
            })
            .filter(Boolean);
          return { sections: list };
        },
      })
    );
  return tools;
};
