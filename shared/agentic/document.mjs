/**
 * `renderAgentic`: the Magic Agentic Web (MAW 1.0) document of a Magic Editor X value.
 *
 * One semantic intermediate representation for agents, built from the same prepared blocks and
 * the same digest as `?mex=html|text|markdown|digest`, so every fact in it is also in the visible
 * output. It is built from the value it gets: the server passes the value after access control
 * (a paywalled value arrives as its teaser), so the document can never hold more than the caller
 * may read.
 *
 * - `blocks`: semantic blocks (`mapping.mjs`), each with a `text` fallback and a presentation hint.
 * - `access`, `preview`, `offers`, `actions`: the paywall state and what a reader can do.
 * - `fallback.markdown` / `fallback.text`: the full Markdown and text output; `fallback.actionUrl`
 *   the primary action, so everything works without rich presentation.
 * - `structuredData`: complete schema.org nodes that match the visible content.
 *
 * Presentation values are descriptive hints. The document contains no instructions to
 * assistants, no hidden text and no executable code.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { isPlainObject } from '../editor-data.mjs';
import { prepareBlocks, annotateHeadings, withLabel } from '../render/common.mjs';
import { renderText } from '../render/text.mjs';
import { buildDigest } from '../render/digest.mjs';
import { PAYWALL_TYPE } from '../paywall.mjs';
import { mapBlock, clipText, makeAction } from './mapping.mjs';
import { cleanActionUrl, cleanBaseUrl, cleanHostList } from './urls.mjs';
import { agenticOffer, accessTypeOf, offerActionType, offerJsonLd } from './offers.mjs';
import { MAW_VERSION, MAW_NAME, MAW_SPEC_URL, MAX_BLOCKS, MAX_TITLE, MAX_DESCRIPTION } from './constants.mjs';

/** schema.org types a host may give the document (`document.schemaType`). */
export const SCHEMA_TYPES = Object.freeze([
  'Article',
  'NewsArticle',
  'BlogPosting',
  'WebPage',
  'TechArticle',
  'Report',
]);

/** Default English labels of the generated fallback texts (`options.labels` overrides them). */
export const AGENTIC_LABELS = Object.freeze({
  premium: 'This is premium content.',
  premiumRead: "The full text is available on the publisher's site.",
  continueReading: 'Continue reading',
});

const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * ISO date text, or ''. Accepts ISO strings and Date objects.
 * @param {unknown} value - Candidate.
 * @returns {string} Date.
 */
const cleanDate = (value) => {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : '';
  return typeof value === 'string' && DATE.test(value.trim()) && Number.isFinite(Date.parse(value.trim()))
    ? value.trim()
    : '';
};

/**
 * Person or organisation `{ name, url? }`, or null.
 * @param {unknown} value - Candidate (object or name).
 * @param {object} urls - URL rules.
 * @returns {{ name: string, url?: string }|null} Party.
 */
const cleanParty = (value, urls) => {
  const source = typeof value === 'string' ? { name: value } : isPlainObject(value) ? value : null;
  if (!source) return null;
  const name = clipText(source.name, MAX_TITLE);
  if (!name) return null;
  const url = cleanActionUrl(source.url, urls);
  return url ? { name, url } : { name };
};

/**
 * Author `{ name, url?, type? }`, or null: a party, plus `type: 'Organization'` for an
 * organisation such as a news agency (2.29; people need no type).
 * @param {unknown} value - Candidate (object or name).
 * @param {object} urls - URL rules.
 * @returns {{ name: string, url?: string, type?: 'Organization' }|null} Author.
 */
const cleanAuthor = (value, urls) => {
  const party = cleanParty(value, urls);
  return party && isPlainObject(value) && value.type === 'Organization'
    ? { ...party, type: 'Organization' }
    : party;
};

/**
 * Representative images of the document (2.29): absolute URLs that pass the URL rules, at most
 * ten, without duplicates. Accepts a URL, `{ url }` (for example a Strapi media object) or a
 * list of them.
 * @param {unknown} value - Candidate.
 * @param {object} urls - URL rules.
 * @returns {string[]} URLs.
 */
const cleanImages = (value, urls) => [
  ...new Set(
    (Array.isArray(value) ? value : value ? [value] : [])
      .slice(0, 10)
      .map((item) => cleanActionUrl(isPlainObject(item) ? item.url : item, urls))
      .filter(Boolean)
  ),
];

/**
 * Cleans the document identity a host passes (`options.document`). Unknown keys are dropped.
 * @param {unknown} input - Identity.
 * @param {object} urls - URL rules.
 * @returns {object} Clean identity.
 */
export const cleanDocumentInfo = (input, urls) => {
  const d = isPlainObject(input) ? input : {};
  const out = {};
  if (typeof d.id === 'string' && ID.test(d.id)) out.id = d.id;
  const canonical = cleanActionUrl(d.canonicalUrl, urls);
  if (canonical) out.canonicalUrl = canonical;
  if (typeof d.contentType === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(d.contentType))
    out.contentType = d.contentType;
  if (typeof d.locale === 'string' && LOCALE.test(d.locale)) out.locale = d.locale;
  const title = clipText(d.title, MAX_TITLE);
  if (title) out.title = title;
  const description = clipText(d.description, MAX_DESCRIPTION);
  if (description) out.description = description;
  const publisher = cleanParty(d.publisher, urls);
  if (publisher) out.publisher = publisher;
  const authors = (Array.isArray(d.authors) ? d.authors : d.author ? [d.author] : [])
    .slice(0, 20)
    .map((item) => cleanAuthor(item, urls))
    .filter(Boolean);
  if (authors.length) out.authors = authors;
  const images = cleanImages(d.image, urls);
  if (images.length) out.images = images;
  const published = cleanDate(d.datePublished);
  if (published) out.datePublished = published;
  const modified = cleanDate(d.dateModified);
  if (modified) out.dateModified = modified;
  if (typeof d.schemaType === 'string' && SCHEMA_TYPES.includes(d.schemaType)) out.schemaType = d.schemaType;
  return out;
};

/**
 * URL rules of one render (`baseUrl`, `allowHttpLocalhost`, `actionHosts`).
 * @param {object} options - Render options.
 * @returns {{ baseUrl: string, allowHttpLocalhost: boolean, hosts: string[] }} Rules.
 */
export const urlRulesOf = (options) => {
  const allowHttpLocalhost = options.allowHttpLocalhost === true;
  return {
    baseUrl: cleanBaseUrl(options.baseUrl, { allowHttpLocalhost }),
    allowHttpLocalhost,
    hosts: cleanHostList(options.actionHosts),
  };
};

/**
 * Flattens a prepared block (and its toggle content) back into stored blocks for the text renderer.
 * @param {object} b - Prepared block.
 * @param {number} depth - Depth.
 * @returns {Array<object>} Stored blocks.
 */
const flatten = (b, depth = 0) => {
  const children = depth < 16 ? (b.children || []).flatMap((child) => flatten(child, depth + 1)) : [];
  const data = b.type === 'toggle' ? { ...b.raw, items: children.length } : b.raw;
  return [{ id: b.id, type: b.type, data, ...(b.tunes ? { tunes: b.tunes } : {}) }, ...children];
};

/** Render options that must not reach the per-block text renderer (cuts, teasers, synced lookups). */
const BLOCK_TEXT_DROP = ['paywall', 'teaser', 'synced', 'agentic', 'provenance'];

/**
 * Builds the MAW 1.0 document of a stored (or `?mex=json`) value.
 * @param {unknown} value - Field value (a teaser value from the server renders as a locked document).
 * @param {object} [options] - Render options (links, media, overrides, blocks, math, `paywall`,
 *   `teaser`, ...) plus: `document` (identity: id, canonicalUrl, contentType, locale, title,
 *   description, publisher, authors (2.29: `type: 'Organization'` for an agency), image (2.29:
 *   representative image URLs for schema.org), datePublished, dateModified, schemaType), `baseUrl` (public
 *   site URL for relative action links), `allowHttpLocalhost`, `actionHosts` (host allowlist),
 *   `publicActions` (default true; false leaves out every action), `labels`, `now` and
 *   `wordsPerMinute`.
 * @param {{ digest?: object, perFormat?: object, extra?: Record<string, Function>, offers?: (teaser: object, ctx: object) => object }} [internal] -
 *   Internal: a digest already built for the same value and options, per-format overrides (server),
 *   extra block mappings and the offer resolver (paywall offers, later phases).
 * @returns {object} MAW document.
 */
export const renderAgentic = (value, options = {}, internal = {}) => {
  const base = isPlainObject(options) ? options : {};
  const urls = urlRulesOf(base);
  const identity = cleanDocumentInfo(base.document, urls);
  const labels = { ...AGENTIC_LABELS, ...(isPlainObject(base.labels) ? cleanLabels(base.labels) : {}) };
  const actionsOn = base.publicActions !== false;
  const digest = internal.digest || buildDigest(value, base, internal.perFormat || {});
  const prepared = annotateHeadings(prepareBlocks(value, base), { headingIds: true });

  const blockTextOptions = { ...base };
  for (const key of BLOCK_TEXT_DROP) delete blockTextOptions[key];
  const textOf = (b) =>
    clipText(renderText({ time: 0, version: '2.31.7', blocks: flatten(b) }, blockTextOptions));
  const ctx = {
    urls,
    actions: actionsOn,
    options: base,
    textOf,
    extra: internal.extra || {},
    now: base.now,
    labels,
  };

  let teaser = null;
  let gated = false;
  const blocks = [];
  const blockNodes = [];
  let truncated = false;
  for (const block of prepared) {
    if (block.type === PAYWALL_TYPE && block.known) {
      if (block.teaser) teaser = block.teaser;
      else gated = true;
      continue;
    }
    const mapped = mapBlock(block, ctx);
    if (!mapped) continue;
    if (blocks.length >= MAX_BLOCKS) {
      truncated = true;
      break;
    }
    // A mapping may return a schema.org node for the block; it goes to `structuredData`.
    const { structuredData: node, ...semantic } = mapped;
    if (isPlainObject(node)) blockNodes.push(node);
    blocks.push(semantic);
  }

  const actions = [];
  const offers = [];
  let access = { status: 'open', isAccessibleForFree: true };
  let preview = null;
  if (teaser) {
    const resolved = internal.offers ? internal.offers(teaser, ctx) : teaserOffer(teaser, ctx);
    access = {
      status: 'locked',
      isAccessibleForFree: false,
      type: (resolved && resolved.accessType) || 'access_required',
    };
    if (resolved && resolved.offer) offers.push(resolved.offer);
    if (resolved && Array.isArray(resolved.actions)) actions.push(...resolved.actions);
    const continueAction =
      actionsOn && teaser.continueUrl
        ? makeAction('read', teaser.continueLabel || labels.continueReading, teaser.continueUrl, ctx)
        : null;
    if (continueAction && !actions.some((item) => item.url === continueAction.url))
      actions.push(continueAction);
    preview = {
      text: clipText(blocks.map((block) => block.text).join('\n\n'), 20000),
      blocks: digest.stats.blocks,
      words: digest.stats.words,
    };
  } else if (gated) {
    access = { status: 'unlocked', isAccessibleForFree: false };
  }
  for (const block of blocks) {
    // 2.23: a sponsored block's price is the advertiser's offer; it stays inside the block.
    if (block.offer && block.type !== 'sponsoredContent') offers.push(block.offer);
    if (Array.isArray(block.actions)) for (const action of block.actions) actions.push(action);
  }

  const sponsorships = blocks
    .filter((block) => block.type === 'sponsoredContent')
    .map((block) => ({ blockId: block.id, ...block.sponsorship }));

  // 2.23: a sponsored link is never the document's primary action.
  const primary = actions.find((action) => action.sponsored !== true) || null;
  const lockedText = teaser ? [labels.premium, offerSummary(offers[0]) || labels.premiumRead].join(' ') : '';
  // 2.30: the visible AI label (when the site shows one) is placed in the preview text as in the article.
  const fallback = {
    text: teaser
      ? withLabel([preview.text, lockedText].filter(Boolean).join('\n\n'), base, (text) => text)
      : digest.text,
    markdown: digest.markdown,
    ...(primary ? { actionLabel: primary.label, actionUrl: primary.url } : {}),
  };

  const isPremium = Boolean(teaser || gated);
  const doc = {
    schemaVersion: MAW_VERSION,
    type: isPremium ? 'premiumContent' : 'document',
    spec: { name: MAW_NAME, url: MAW_SPEC_URL, status: 'experimental' },
    id: identity.id || null,
    canonicalUrl: identity.canonicalUrl || null,
    contentType: identity.contentType || 'article',
    locale: identity.locale || null,
    title: identity.title || null,
    ...(identity.description ? { description: identity.description } : {}),
    publisher: identity.publisher || null,
    // MAW 1.0 authors are `{ name, url? }`; the organisation type goes only to schema.org.
    authors: (identity.authors || []).map(({ type: _type, ...party }) => party),
    datePublished: identity.datePublished || null,
    dateModified: identity.dateModified || null,
    access,
    ...(preview ? { preview } : {}),
    presentation: teaser
      ? { preferred: 'premium_content_card', alternatives: ['article', 'text'] }
      : { preferred: 'article', alternatives: ['text'] },
    blocks,
    outline: digest.outline.map(({ level, text, anchor }) => ({
      level,
      text,
      ...(anchor ? { anchor } : {}),
    })),
    links: digest.links
      .map((link) => ({ ...link, url: cleanActionUrl(link.href, urls) }))
      .filter((link) => link.url)
      .map(({ url, text, kind, blockId }) => ({ url, text, kind, blockId: blockId || null })),
    media: digest.media
      .map((item) => ({ ...item, url: cleanActionUrl(item.url, urls) }))
      .filter((item) => item.url)
      .map((item) => ({ ...item, blockId: item.blockId || null })),
    offers: dedupe(offers, (offer) => offer.id || JSON.stringify(offer)),
    actions: actionsOn ? dedupe(actions, (action) => `${action.type} ${action.url}`) : [],
    sponsorships,
    // 2.30: how AI contributed (MAW extension, Magic Editor X vocabulary plus the IPTC term).
    ...(digest.provenance ? { provenance: digest.provenance } : {}),
    structuredData: structuredDataOf(identity, digest, blockNodes, isPremium, teaser ? offers : []),
    fallback,
    stats: {
      blocks: digest.stats.blocks,
      words: digest.stats.words,
      readingMinutes: digest.stats.readingMinutes,
      approxTokens: digest.stats.approxTokens,
    },
    ...(truncated ? { truncated: true } : {}),
  };
  return doc;
};

/**
 * Default offer resolution of a teaser (2.21): the public offer the teaser carries
 * (`paywall.offer`), its access type and its action.
 * @param {object} teaser - Teaser meta.
 * @param {object} ctx - Context.
 * @returns {{ offer?: object, accessType: string, actions: Array<object> }|null} Resolution.
 */
const teaserOffer = (teaser, ctx) => {
  if (!teaser || !isPlainObject(teaser.offer)) return null;
  const offer = agenticOffer(teaser.offer, ctx.urls);
  const action =
    ctx.actions && offer.url ? makeAction(offerActionType(offer), offer.actionLabel, offer.url, ctx) : null;
  return {
    offer,
    accessType: accessTypeOf(offer),
    actions: action ? [{ ...action, offerId: offer.id }] : [],
  };
};

/**
 * One-line summary of an offer for the locked fallback text (set by the offer resolver).
 * @param {object|undefined} offer - Offer.
 * @returns {string} Summary or ''.
 */
const offerSummary = (offer) => (offer && typeof offer.summary === 'string' ? offer.summary : '');

/**
 * Keeps the first item per key.
 * @param {Array<object>} list - Items.
 * @param {(item: object) => string} keyOf - Key.
 * @returns {Array<object>} Items.
 */
const dedupe = (list, keyOf) => {
  const seen = new Set();
  return list.filter((item) => {
    const k = keyOf(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * Cleans label overrides (plain text, bounded).
 * @param {object} labels - Labels.
 * @returns {object} Clean labels.
 */
const cleanLabels = (labels) => {
  const out = {};
  for (const [name, text] of Object.entries(labels))
    if (typeof text === 'string' && /^[A-Za-z][A-Za-z0-9]{0,40}$/.test(name)) {
      const clean = clipText(text, 300);
      if (clean) out[name] = clean;
    }
  return out;
};

/**
 * Complete schema.org nodes for the document: the article (only with a title, so it never
 * describes a page it cannot name), the FAQ page and nodes from blocks (offers, products).
 * @param {object} identity - Clean identity.
 * @param {object} digest - Digest.
 * @param {Array<object>} blockNodes - schema.org nodes of blocks.
 * @param {boolean} premium - Whether the document has a paywall.
 * @returns {Array<object>} JSON-LD nodes.
 */
const structuredDataOf = (identity, digest, blockNodes, premium, accessOffers = []) => {
  const nodes = [];
  if (identity.title) {
    const article = {
      '@context': 'https://schema.org',
      '@type': identity.schemaType || 'Article',
      headline: identity.title,
      ...(identity.canonicalUrl
        ? { url: identity.canonicalUrl, mainEntityOfPage: identity.canonicalUrl }
        : {}),
      ...(identity.locale ? { inLanguage: identity.locale } : {}),
      ...(identity.description ? { description: identity.description } : {}),
      ...(identity.datePublished ? { datePublished: identity.datePublished } : {}),
      ...(identity.dateModified ? { dateModified: identity.dateModified } : {}),
      ...(identity.authors
        ? {
            author: identity.authors.map((person) => ({
              '@type': person.type || 'Person',
              name: person.name,
              ...(person.url ? { url: person.url } : {}),
            })),
          }
        : {}),
      ...(identity.publisher
        ? {
            publisher: {
              '@type': 'Organization',
              name: identity.publisher.name,
              ...(identity.publisher.url ? { url: identity.publisher.url } : {}),
            },
          }
        : {}),
      ...digest.structuredData.article,
      // 2.29: the representative images of the identity first (as URLs, like Google's example),
      // then the images of the content that are not the same file.
      ...(identity.images
        ? {
            image: [
              ...identity.images,
              ...(digest.structuredData.article.image || []).filter(
                (item) => !identity.images.includes(item.contentUrl)
              ),
            ],
          }
        : {}),
    };
    if (premium && article.isAccessibleForFree === undefined) article.isAccessibleForFree = false;
    // 2.21: how to get access (schema.org `CreativeWork.offers`).
    if (accessOffers.length) article.offers = accessOffers.map(offerJsonLd);
    nodes.push(article);
  }
  if (digest.structuredData.faqPage) nodes.push(digest.structuredData.faqPage);
  nodes.push(...blockNodes);
  return nodes;
};
