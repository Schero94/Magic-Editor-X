/**
 * Sponsored Content block (`sponsored`, MAW 1.0, 2.23): a clearly disclosed advertisement inside
 * editorial content, described once and shown the same way in HTML, Markdown, text, the digest,
 * Schema.org and the MAW document.
 *
 * - The block stores public facts only (advertiser, disclosure, headline, landing page, image,
 *   optional price, campaign dates and status). Budgets, internal targeting and billing are not
 *   part of the block: the content policy keeps only the keys listed in `SPONSORED_KEYS`, so they
 *   are never stored and never reach any output.
 * - Every rendering starts with the disclosure (`Sponsored` unless the editor wrote another
 *   label). It cannot be switched off.
 * - A campaign renders only while it is active: status `active`, inside its start and end dates
 *   (checked against the render time, option `now`), with an advertiser and a headline. Anything
 *   else renders as nothing, so an inactive or expired campaign never looks available.
 * - No ratings, reviews, rankings or endorsements exist in the data model; nothing is invented.
 * - Links are plain links that need a person's click; nothing is fetched or tracked here.
 *
 * No dependencies besides other MAW modules; runs in browsers, edge runtimes and Node.
 */

import { INTERVAL_UNITS, MAX_LABEL, MAX_TITLE, MAX_DESCRIPTION } from './constants.mjs';
import { cleanOfferDefinition, publicOffer, offerPriceText } from './offers.mjs';
import { parseAmount } from './money.mjs';

/** Stored block type. */
export const SPONSORED_TYPE = 'sponsored';

/** Disclosure used when the editor leaves the field empty. */
export const DEFAULT_DISCLOSURE = 'Sponsored';

/** Call to action used when the editor leaves the field empty. */
export const DEFAULT_SPONSORED_CTA = 'Learn more';

/** Text shown for an affiliate link when the editor gives no own affiliate disclosure. */
export const DEFAULT_AFFILIATE_DISCLOSURE = 'Affiliate link: the publisher may earn a commission.';

/** Campaign status an editor sets; dates decide `scheduled` and `expired`. */
export const SPONSORED_STATUS = Object.freeze(['active', 'inactive']);

/** Billing models of the optional sponsored price (a subset of the offer billing models). */
export const SPONSORED_BILLING = Object.freeze(['one_time', 'subscription']);

/** Campaign ids: lower-case letters, digits and dashes (same rule as offer ids). */
export const CAMPAIGN_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Bounds of the stored fields. */
export const SPONSORED_LIMITS = Object.freeze({
  advertiser: 200,
  sponsor: 200,
  disclosure: 120,
  headline: MAX_TITLE,
  description: MAX_DESCRIPTION,
  product: 200,
  cta: MAX_LABEL,
  imageAlt: 300,
  affiliateDisclosure: 300,
  categories: 10,
  topics: 20,
  tag: 80,
});

/**
 * Every key the stored block may hold. Anything else (budget, targeting, billing, internal
 * notes) is dropped by the content policy.
 */
export const SPONSORED_KEYS = Object.freeze([
  'campaignId',
  'advertiser',
  'advertiserUrl',
  'sponsor',
  'disclosure',
  'headline',
  'description',
  'product',
  'url',
  'cta',
  'image',
  'offer',
  'language',
  'categories',
  'topics',
  'startsAt',
  'endsAt',
  'status',
  'affiliate',
  'affiliateDisclosure',
  'termsUrl',
]);

const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
export const SPONSORED_LANGUAGE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
const AMOUNT = /^\d{1,12}(?:\.\d{1,4})?$/;

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

/**
 * One line of plain text: HTML-like tags are removed (2.24), control characters and runs of
 * whitespace become one space, bounded.
 * @param {unknown} value - Candidate.
 * @param {number} max - Longest length.
 * @returns {string} Text or ''.
 */
/** HTML-like tags (`<b>`, `</a>`, `<img ...>`, `<!-- -->`); `<` followed by a digit or space stays. */
const TAG = /<[a-z!/?][^<>]{0,2000}>/gi;

/**
 * Plain text without HTML-like tags (2.24): sponsored fields are plain text everywhere, so markup
 * pasted into them is removed instead of being passed on to agents and feeds.
 * @param {unknown} value - Candidate.
 * @param {number} max - Longest length.
 * @returns {string} Text or '' (line breaks kept).
 */
export const sponsoredText = (value, max) => {
  if (typeof value !== 'string') return '';
  const text = value
    .slice(0, max * 2 + 4000)
    .replace(TAG, '')
    // eslint-disable-next-line no-control-regex -- control characters (but line breaks) are dropped
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max).trimEnd() : text;
};

export const sponsoredLine = (value, max) => {
  if (typeof value !== 'string') return '';
  const text = value
    .slice(0, max * 2 + 4000)
    .replace(TAG, '')
    // eslint-disable-next-line no-control-regex -- control characters never belong in a disclosure
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max).trimEnd() : text;
};

/**
 * An ISO 8601 date or date-time as written, or '' when it is not one.
 * @param {unknown} value - Candidate.
 * @returns {string} Date or ''.
 */
export const sponsoredDate = (value) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return DATE.test(text) && Number.isFinite(Date.parse(text)) ? text : '';
};

/**
 * A list of short tags (categories, topics): plain one-line strings, de-duplicated, bounded.
 * @param {unknown} list - Candidate.
 * @param {number} max - Most entries.
 * @returns {string[]} Tags.
 */
export const sponsoredTags = (list, max) =>
  Array.isArray(list)
    ? [
        ...new Set(
          list.map((item) => sponsoredLine(item, SPONSORED_LIMITS.tag)).filter((item) => item.length > 0)
        ),
      ].slice(0, max)
    : [];

/**
 * Cleans the optional price of a sponsored block: `{ amount: '19.00', currency: 'EUR',
 * billingModel: 'one_time'|'subscription', interval?: 'day'|'week'|'month'|'year' }`. The amount
 * stays a decimal string (converted to integer minor units only when rendered).
 * @param {unknown} value - Candidate.
 * @returns {{ amount: string, currency: string, billingModel: string, interval?: string }|undefined} Price or undefined.
 */
export const cleanSponsoredOffer = (value) => {
  if (!isPlainObject(value)) return undefined;
  const amount = typeof value.amount === 'string' ? value.amount.trim() : '';
  const currency = typeof value.currency === 'string' ? value.currency.trim().toUpperCase() : '';
  if (!AMOUNT.test(amount) || !/^[A-Z]{3}$/.test(currency)) return undefined;
  const billingModel = SPONSORED_BILLING.includes(value.billingModel) ? value.billingModel : 'one_time';
  const out = { amount, currency, billingModel };
  if (billingModel === 'subscription')
    out.interval = INTERVAL_UNITS.includes(value.interval) ? value.interval : 'month';
  return out;
};

/**
 * Converts a render option `now` (milliseconds, Date or ISO string) to milliseconds.
 * @param {unknown} now - Option.
 * @returns {number} Milliseconds.
 */
export const nowOf = (now) => {
  if (typeof now === 'number' && Number.isFinite(now)) return now;
  if (now instanceof Date && Number.isFinite(now.getTime())) return now.getTime();
  if (typeof now === 'string' && Number.isFinite(Date.parse(now))) return Date.parse(now);
  return Date.now();
};

/**
 * Whether a sponsored block may be shown now.
 * @param {object} data - Clean block data (content policy).
 * @param {unknown} [now] - Render time (ms, Date or ISO string; default: now).
 * @returns {'active'|'inactive'|'scheduled'|'expired'|'incomplete'} State.
 */
export const sponsoredState = (data, now) => {
  if (!isPlainObject(data) || !data.headline || !data.advertiser) return 'incomplete';
  if (data.status !== 'active') return 'inactive';
  const time = nowOf(now);
  if (data.startsAt && Date.parse(data.startsAt) > time) return 'scheduled';
  if (data.endsAt && Date.parse(data.endsAt) <= time) return 'expired';
  return 'active';
};

/**
 * True when the block renders now (`sponsoredState` is `active`).
 * @param {object} data - Clean block data.
 * @param {unknown} [now] - Render time.
 * @returns {boolean} Result.
 */
export const isSponsoredActive = (data, now) => sponsoredState(data, now) === 'active';

/**
 * The disclosure label (`Sponsored` unless the editor wrote another one).
 * @param {object} data - Clean block data.
 * @returns {string} Label.
 */
export const sponsoredDisclosure = (data) =>
  sponsoredLine(data && data.disclosure, SPONSORED_LIMITS.disclosure) || DEFAULT_DISCLOSURE;

/**
 * Who pays: the advertiser, and the sponsor brand when the editor named a different one.
 * @param {object} data - Clean block data.
 * @returns {string} `Example Hosting` or `Example Cloud (advertiser: Example Hosting)`.
 */
export const sponsoredBy = (data) => {
  const advertiser = sponsoredLine(data.advertiser, SPONSORED_LIMITS.advertiser);
  const sponsor = sponsoredLine(data.sponsor, SPONSORED_LIMITS.sponsor);
  return sponsor && sponsor !== advertiser ? `${sponsor} (advertiser: ${advertiser})` : advertiser;
};

/**
 * First line of every rendering: `Sponsored · Example Hosting`.
 * @param {object} data - Clean block data.
 * @returns {string} Line.
 */
export const sponsoredHeadline = (data) => `${sponsoredDisclosure(data)} · ${sponsoredBy(data)}`;

/**
 * Affiliate note, or '' for a block that is not an affiliate link.
 * @param {object} data - Clean block data.
 * @returns {string} Note.
 */
export const sponsoredAffiliateText = (data) =>
  data && data.affiliate === true
    ? sponsoredLine(data.affiliateDisclosure, SPONSORED_LIMITS.affiliateDisclosure) ||
      DEFAULT_AFFILIATE_DISCLOSURE
    : '';

/**
 * The public offer of a sponsored block's price, or null. Built with the paywall offer rules
 * (integer minor units, campaign dates as validity) and only while it is valid.
 * @param {object} data - Clean block data.
 * @param {{ now?: unknown, id?: string|null, url?: string }} [options] - Render time, block id and
 *   the landing URL to use (renderers pass the URL they write).
 * @returns {object|null} Public offer (`offers.mjs` `publicOffer`) or null.
 */
export const sponsoredOffer = (data, options = {}) => {
  const price = cleanSponsoredOffer(data && data.offer);
  if (!price) return null;
  const idSource = (data.campaignId || options.id || 'sponsored').toLowerCase().replace(/[^a-z0-9-]/g, '-');
  const id = CAMPAIGN_ID.test(idSource) ? idSource : 'sponsored';
  const { offer } = cleanOfferDefinition({
    id,
    kind: 'product',
    title: data.product || data.headline,
    billingModel: price.billingModel,
    ...(price.billingModel === 'subscription' ? { billingInterval: { unit: price.interval, count: 1 } } : {}),
    price: { amount: price.amount, currency: price.currency },
    url: options.url || undefined,
    ...(data.startsAt ? { validFrom: data.startsAt } : {}),
    ...(data.endsAt ? { validUntil: data.endsAt } : {}),
    actionLabel: data.cta || DEFAULT_SPONSORED_CTA,
    ...(data.advertiser ? { brand: data.advertiser } : {}),
  });
  return offer ? publicOffer(offer, { now: nowOf(options.now) }) : null;
};

/**
 * Price line of a sponsored block (`EUR 19.00`, `EUR 9.00 per month`), or '' without a valid price.
 * @param {object} data - Clean block data.
 * @returns {string} Line.
 */
export const sponsoredPriceLine = (data) => {
  const price = cleanSponsoredOffer(data && data.offer);
  if (!price) return '';
  const amountMinor = parseAmount(price.amount, price.currency);
  if (amountMinor === null) return '';
  return offerPriceText({
    price: { amountMinor, currency: price.currency },
    billingModel: price.billingModel,
    ...(price.interval ? { billingInterval: { unit: price.interval, count: 1 } } : {}),
  });
};
