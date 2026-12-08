/**
 * Paywall offers (MAW 1.0, 2.21): what a reader can do to read on, described once and shown the
 * same way in HTML, Markdown, text, Schema.org and the MAW document.
 *
 * - `cleanOfferDefinition(input, rules)` checks an offer as a site owner writes it (config
 *   `paywall.offers` or the settings page) and lists the problems per field.
 * - `publicOffer(definition, { now })` is the offer a teaser carries (`paywall.offer`): only while
 *   it is valid and available, with a price text in integer minor units. URLs may still be
 *   site-relative; `agenticOffer` makes them absolute for the MAW document.
 * - Nothing here fetches, charges or grants access: an offer is a link that needs a user click.
 *   Access is decided by the paywall (`paywall.roles`, `paywall.apiTokens`, `paywall.isEntitled`)
 *   on the server, never by a client-supplied payment result.
 */
import { BILLING_MODELS, INTERVAL_UNITS, AVAILABILITY, MAX_URL } from './constants.mjs';
import { cleanCurrency, currencyDigits, parseAmount, formatAmount } from './money.mjs';
import { cleanActionUrl, actionUrlProblem } from './urls.mjs';

/** Offer ids: lower-case letters, digits and dashes. */
export const OFFER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Offer kinds. A paywall offer is `access`; product and service offers come from blocks. */
export const OFFER_KINDS = Object.freeze(['access', 'product', 'service']);

/** Most offers a site can define. */
export const MAX_OFFERS = 50;

/** Action label of each billing model when the offer has none. */
export const DEFAULT_OFFER_LABELS = Object.freeze({
  one_time: 'Buy access',
  subscription: 'Subscribe',
  free_registration: 'Register for free',
  external_access: 'Get access',
  custom: 'See the offer',
});

/** Action type of each billing model. */
const ACTION_OF = Object.freeze({
  one_time: 'open_checkout',
  subscription: 'subscribe',
  free_registration: 'register',
  external_access: 'visit_website',
  custom: 'learn_more',
});

/** Access type of a locked document per billing model. */
const ACCESS_OF = Object.freeze({
  one_time: 'payment_required',
  subscription: 'subscription_required',
  free_registration: 'registration_required',
  external_access: 'access_required',
  custom: 'access_required',
});

/** schema.org availability per offer availability. */
const SCHEMA_AVAILABILITY = Object.freeze({
  available: 'https://schema.org/InStock',
  limited: 'https://schema.org/LimitedAvailability',
  preorder: 'https://schema.org/PreOrder',
  sold_out: 'https://schema.org/SoldOut',
  discontinued: 'https://schema.org/Discontinued',
});

/** UN/CEFACT unit codes of billing intervals (schema.org `unitCode`). */
const UNIT_CODE = Object.freeze({ day: 'DAY', week: 'WEE', month: 'MON', year: 'ANN' });

const isPlainObject = (value) =>
  value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype;

/**
 * Plain one-line text: no control characters, no markup brackets, trimmed and bounded.
 * @param {unknown} value - Candidate.
 * @param {number} max - Longest length.
 * @returns {string} Text or ''.
 */
const line = (value, max) => {
  if (typeof value !== 'string') return '';
  const text = value
    // eslint-disable-next-line no-control-regex -- control characters never belong in offer text
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/**
 * An ISO 8601 date or date-time, normalised to an ISO string, or ''.
 * @param {unknown} value - Candidate.
 * @returns {string} ISO string or ''.
 */
const isoDate = (value) => {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(value.trim())
  )
    return '';
  const time = Date.parse(value.trim());
  return Number.isFinite(time) ? new Date(time).toISOString() : '';
};

/**
 * Checks an offer as a site owner writes it.
 *
 * Price: `price: { amount: '4.99', currency: 'EUR' }` (a decimal string with at most the
 * currency's digits) or `price: { amountMinor: 499, currency: 'EUR' }` (integer minor units).
 * A free registration may have no price.
 * @param {unknown} input - Offer definition.
 * @param {{ allowHttpLocalhost?: boolean, hosts?: string[] }} [rules] - URL rules (`agentic.allowHttpLocalhost`, `agentic.actionHosts`).
 * @returns {{ offer: object|null, problems: Array<{ field: string, code: string }> }} Clean definition (null when unusable) and problems.
 */
export const cleanOfferDefinition = (input, rules = {}) => {
  const problems = [];
  const problem = (field, code) => problems.push({ field, code });
  if (!isPlainObject(input)) return { offer: null, problems: [{ field: '', code: 'invalid' }] };
  const d = /** @type {Record<string, any>} */ (input);
  const offer = {};

  if (typeof d.id === 'string' && OFFER_ID.test(d.id)) offer.id = d.id;
  else problem('id', d.id === undefined || d.id === '' ? 'required' : 'invalid');

  offer.kind = OFFER_KINDS.includes(d.kind) ? d.kind : 'access';
  if (d.kind !== undefined && !OFFER_KINDS.includes(d.kind)) problem('kind', 'invalid');

  const title = line(d.title, 300);
  if (title) offer.title = title;
  else problem('title', 'required');
  const description = line(d.description, 2000);
  if (description) offer.description = description;

  if (BILLING_MODELS.includes(d.billingModel)) offer.billingModel = d.billingModel;
  else problem('billingModel', d.billingModel === undefined ? 'required' : 'invalid');

  if (d.price !== undefined && d.price !== null && d.price !== '') {
    const price = isPlainObject(d.price) ? d.price : {};
    const currency = cleanCurrency(price.currency);
    if (!currency) problem('price.currency', price.currency ? 'invalid' : 'required');
    let amountMinor = null;
    if (Number.isSafeInteger(price.amountMinor) && price.amountMinor >= 0) amountMinor = price.amountMinor;
    else if (typeof price.amount === 'string' || typeof price.amount === 'number') {
      if (currency) amountMinor = parseAmount(String(price.amount), currency);
      if (currency && amountMinor === null) problem('price.amount', 'invalid');
    } else problem('price.amount', 'required');
    if (
      price.amountMinor !== undefined &&
      !(Number.isSafeInteger(price.amountMinor) && price.amountMinor >= 0)
    )
      problem('price.amount', 'invalid');
    if (currency && amountMinor !== null) offer.price = { amountMinor, currency };
  } else if (offer.billingModel === 'one_time' || offer.billingModel === 'subscription') {
    problem('price', 'required');
  }

  if (offer.billingModel === 'subscription') {
    const interval = isPlainObject(d.billingInterval) ? d.billingInterval : null;
    const unit = interval && INTERVAL_UNITS.includes(interval.unit) ? interval.unit : '';
    const count = interval && interval.count === undefined ? 1 : interval && interval.count;
    if (!unit) problem('billingInterval.unit', interval ? 'invalid' : 'required');
    else if (!Number.isInteger(count) || count < 1 || count > 36) problem('billingInterval.count', 'invalid');
    else offer.billingInterval = { unit, count };
  }

  offer.availability = AVAILABILITY.includes(d.availability) ? d.availability : 'available';
  if (d.availability !== undefined && !AVAILABILITY.includes(d.availability))
    problem('availability', 'invalid');

  for (const key of ['validFrom', 'validUntil']) {
    if (d[key] === undefined || d[key] === null || d[key] === '') continue;
    const date = isoDate(d[key]);
    if (date) offer[key] = date;
    else problem(key, 'invalid');
  }
  if (offer.validFrom && offer.validUntil && offer.validFrom >= offer.validUntil)
    problem('validUntil', 'before_start');

  const urlRules = { allowHttpLocalhost: rules.allowHttpLocalhost === true, hosts: rules.hosts };
  /** Keeps a site-relative path or an absolute URL that passes the action URL rules. */
  const url = (key, value, required) => {
    if (value === undefined || value === null || value === '') {
      if (required) problem(key, 'required');
      return '';
    }
    if (typeof value !== 'string' || value.length > MAX_URL) {
      problem(key, 'invalid');
      return '';
    }
    const trimmed = value.trim();
    if (/^\/(?![/\\])/.test(trimmed) && !/[\s\\]/.test(trimmed)) return trimmed;
    const reason = actionUrlProblem(trimmed, urlRules);
    if (reason) {
      problem(key, reason);
      return '';
    }
    return cleanActionUrl(trimmed, urlRules);
  };
  const checkout = url('url', d.url, offer.billingModel !== 'custom');
  if (checkout) offer.url = checkout;
  const terms = url('termsUrl', d.termsUrl, false);
  if (terms) offer.termsUrl = terms;

  if (isPlainObject(d.publisher) && line(d.publisher.name, 300)) {
    offer.publisher = { name: line(d.publisher.name, 300) };
    const publisherUrl = url('publisher.url', d.publisher.url, false);
    if (publisherUrl) offer.publisher.url = publisherUrl;
  }
  for (const [key, max] of [
    ['brand', 200],
    ['sku', 100],
  ]) {
    const text = line(d[key], max);
    if (text) offer[key] = text;
  }
  if (isPlainObject(d.tax)) {
    const tax = {};
    if (typeof d.tax.included === 'boolean') tax.included = d.tax.included;
    const note = line(d.tax.note, 200);
    if (note) tax.note = note;
    if (Object.keys(tax).length) offer.tax = tax;
  }
  if (isPlainObject(d.image)) {
    const imageUrl = url('image.url', d.image.url, false);
    if (imageUrl) offer.image = { url: imageUrl, alt: line(d.image.alt, 300) };
  }
  const actionLabel = line(d.actionLabel, 120);
  if (actionLabel) offer.actionLabel = actionLabel;

  const usable = offer.id && offer.title && offer.billingModel;
  return { offer: usable && !problems.length ? offer : null, problems };
};

/**
 * Whether an offer can be shown now.
 * @param {{ availability?: string, validFrom?: string, validUntil?: string }} offer - Clean definition.
 * @param {number} [now] - Current time (ms).
 * @returns {'active'|'scheduled'|'expired'|'unavailable'} State.
 */
export const offerState = (offer, now = Date.now()) => {
  if (offer.validFrom && Date.parse(offer.validFrom) > now) return 'scheduled';
  if (offer.validUntil && Date.parse(offer.validUntil) <= now) return 'expired';
  if (offer.availability === 'sold_out' || offer.availability === 'discontinued') return 'unavailable';
  return 'active';
};

/**
 * Locale-neutral price text: `EUR 4.99`, `EUR 4.99 per month`, `EUR 49.00 every 12 months`, `Free`.
 * @param {{ price?: { amountMinor: number, currency: string }, billingModel: string, billingInterval?: { unit: string, count: number } }} offer - Offer.
 * @returns {string} Text or ''.
 */
export const offerPriceText = (offer) => {
  if (!offer.price) return offer.billingModel === 'free_registration' ? 'Free' : '';
  const amount = formatAmount(offer.price.amountMinor, offer.price.currency);
  if (!amount) return '';
  if (offer.price.amountMinor === 0 && offer.billingModel !== 'subscription') return 'Free';
  const base = `${offer.price.currency} ${amount}`;
  const interval = offer.billingModel === 'subscription' ? offer.billingInterval : null;
  if (!interval) return base;
  return interval.count === 1
    ? `${base} per ${interval.unit}`
    : `${base} every ${interval.count} ${interval.unit}s`;
};

/**
 * Tax note: the editor's note, else "incl. tax" / "plus tax" when known.
 * @param {{ tax?: { included?: boolean, note?: string } }} offer - Offer.
 * @returns {string} Note or ''.
 */
const taxText = (offer) => {
  if (!offer.tax) return '';
  if (offer.tax.note) return offer.tax.note;
  if (offer.tax.included === true) return 'incl. tax';
  if (offer.tax.included === false) return 'plus tax';
  return '';
};

/**
 * Price line of a public offer for renderers: `EUR 4.99 per month (incl. tax)`, or ''.
 * @param {object} offer - Public offer.
 * @returns {string} Line.
 */
export const offerPriceLine = (offer) => {
  if (!offer) return '';
  const price = offer.price && offer.price.text ? offer.price.text : offerPriceText(offer);
  const tax = price ? taxText(offer) : '';
  return [price, tax ? `(${tax})` : ''].filter(Boolean).join(' ');
};

/**
 * The offer a teaser carries (`paywall.offer`), or null when it is not active.
 * @param {object|null} definition - Clean definition from `cleanOfferDefinition`.
 * @param {{ now?: number }} [options] - Options.
 * @returns {object|null} Public offer.
 */
export const publicOffer = (definition, options = {}) => {
  if (!definition || !definition.id || offerState(definition, options.now) !== 'active') return null;
  const priceText = offerPriceText(definition);
  const tax = taxText(definition);
  const summary = [definition.title, [priceText, tax ? `(${tax})` : ''].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(': ');
  const out = {
    id: definition.id,
    kind: definition.kind || 'access',
    title: definition.title,
    ...(definition.description ? { description: definition.description } : {}),
    billingModel: definition.billingModel,
    ...(definition.billingInterval ? { billingInterval: { ...definition.billingInterval } } : {}),
    ...(definition.price
      ? {
          price: {
            amountMinor: definition.price.amountMinor,
            currency: definition.price.currency,
            decimal: formatAmount(definition.price.amountMinor, definition.price.currency),
            text: priceText.slice(0, 40),
          },
        }
      : {}),
    availability: definition.availability || 'available',
    ...(definition.validFrom ? { validFrom: definition.validFrom } : {}),
    ...(definition.validUntil ? { validUntil: definition.validUntil } : {}),
    ...(definition.publisher ? { publisher: { ...definition.publisher } } : {}),
    ...(definition.brand ? { brand: definition.brand } : {}),
    ...(definition.sku ? { sku: definition.sku } : {}),
    ...(definition.url ? { url: definition.url } : {}),
    ...(definition.termsUrl ? { termsUrl: definition.termsUrl } : {}),
    ...(definition.tax ? { tax: { ...definition.tax } } : {}),
    ...(definition.image ? { image: { ...definition.image } } : {}),
    actionLabel: definition.actionLabel || DEFAULT_OFFER_LABELS[definition.billingModel] || 'See the offer',
    summary: summary.slice(0, 600),
    text: [summary, definition.description, definition.termsUrl ? `Terms: ${definition.termsUrl}` : '']
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000),
  };
  return out;
};

/**
 * Cleans a public offer read back from a teaser value (`paywall.offer` in a response). Text is
 * re-bounded, URLs keep only site-relative paths and http(s) URLs (renderers sanitise again).
 * @param {unknown} input - Candidate.
 * @returns {object|null} Offer or null.
 */
export const cleanPublicOffer = (input) => {
  if (!isPlainObject(input)) return null;
  const d = /** @type {Record<string, any>} */ (input);
  if (typeof d.id !== 'string' || !OFFER_ID.test(d.id) || !BILLING_MODELS.includes(d.billingModel))
    return null;
  const title = line(d.title, 300);
  if (!title) return null;
  const urlOf = (value) =>
    typeof value === 'string' && value.length <= MAX_URL && /^(https?:\/\/|\/(?![/\\]))[^\s\\]*$/i.test(value)
      ? value
      : '';
  const out = { id: d.id, kind: OFFER_KINDS.includes(d.kind) ? d.kind : 'access', title };
  const description = line(d.description, 2000);
  if (description) out.description = description;
  out.billingModel = d.billingModel;
  if (
    isPlainObject(d.billingInterval) &&
    INTERVAL_UNITS.includes(d.billingInterval.unit) &&
    Number.isInteger(d.billingInterval.count) &&
    d.billingInterval.count >= 1 &&
    d.billingInterval.count <= 36
  )
    out.billingInterval = { unit: d.billingInterval.unit, count: d.billingInterval.count };
  if (isPlainObject(d.price)) {
    const currency = cleanCurrency(d.price.currency);
    const minor = d.price.amountMinor;
    if (
      currency &&
      currency === d.price.currency &&
      Number.isSafeInteger(minor) &&
      minor >= 0 &&
      currencyDigits(currency) !== null
    ) {
      out.price = { amountMinor: minor, currency, decimal: formatAmount(minor, currency) };
      out.price.text = offerPriceText(out).slice(0, 40);
    }
  }
  out.availability = AVAILABILITY.includes(d.availability) ? d.availability : 'available';
  for (const key of ['validFrom', 'validUntil']) {
    const date = isoDate(d[key]);
    if (date) out[key] = date;
  }
  if (isPlainObject(d.publisher) && line(d.publisher.name, 300)) {
    out.publisher = { name: line(d.publisher.name, 300) };
    if (urlOf(d.publisher.url)) out.publisher.url = d.publisher.url;
  }
  for (const [key, max] of [
    ['brand', 200],
    ['sku', 100],
  ])
    if (line(d[key], max)) out[key] = line(d[key], max);
  if (urlOf(d.url)) out.url = d.url;
  if (urlOf(d.termsUrl)) out.termsUrl = d.termsUrl;
  if (isPlainObject(d.tax)) {
    const tax = {};
    if (typeof d.tax.included === 'boolean') tax.included = d.tax.included;
    if (line(d.tax.note, 200)) tax.note = line(d.tax.note, 200);
    if (Object.keys(tax).length) out.tax = tax;
  }
  if (isPlainObject(d.image) && urlOf(d.image.url))
    out.image = { url: d.image.url, alt: line(d.image.alt, 300) };
  out.actionLabel = line(d.actionLabel, 120) || DEFAULT_OFFER_LABELS[out.billingModel];
  const priceText = out.price ? out.price.text : offerPriceText(out);
  const tax = taxText(out);
  out.summary = [title, [priceText, tax ? `(${tax})` : ''].filter(Boolean).join(' ')]
    .filter(Boolean)
    .join(': ')
    .slice(0, 600);
  out.text = [out.summary, out.description, out.termsUrl ? `Terms: ${out.termsUrl}` : '']
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
  return out;
};

/**
 * Action type of an offer.
 * @param {{ billingModel: string }} offer - Offer.
 * @returns {string} Action type.
 */
export const offerActionType = (offer) => ACTION_OF[offer.billingModel] || 'learn_more';

/**
 * Access type of a document locked behind an offer.
 * @param {{ billingModel: string }|null} offer - Offer.
 * @returns {string} Access type.
 */
export const accessTypeOf = (offer) => (offer && ACCESS_OF[offer.billingModel]) || 'access_required';

/**
 * The MAW form of a public offer: URLs made absolute with the URL rules (an unusable URL is
 * dropped), so agents get only links they can follow.
 * @param {object} offer - Public offer.
 * @param {{ baseUrl?: string, allowHttpLocalhost?: boolean, hosts?: string[] }} urls - URL rules.
 * @returns {object} MAW offer (with `actionLabel`).
 */
export const agenticOffer = (offer, urls) => {
  const out = { ...offer };
  for (const key of ['url', 'termsUrl']) {
    const url = cleanActionUrl(offer[key], urls);
    if (url) out[key] = url;
    else delete out[key];
  }
  if (offer.publisher) {
    out.publisher = { name: offer.publisher.name };
    const url = cleanActionUrl(offer.publisher.url, urls);
    if (url) out.publisher.url = url;
  }
  if (offer.image) {
    const url = cleanActionUrl(offer.image.url, urls);
    if (url) out.image = { url, alt: offer.image.alt || '' };
    else delete out.image;
  }
  if (out.termsUrl !== offer.termsUrl)
    out.text = [out.summary, out.description, out.termsUrl ? `Terms: ${out.termsUrl}` : '']
      .filter(Boolean)
      .join('\n');
  return out;
};

/**
 * schema.org `Offer` node of an offer (absolute URLs only).
 * @param {object} offer - MAW offer.
 * @returns {object} Node.
 */
export const offerJsonLd = (offer) => {
  const node = { '@type': 'Offer', name: offer.title };
  if (offer.description) node.description = offer.description;
  if (offer.url) node.url = offer.url;
  if (offer.sku) node.sku = offer.sku;
  if (offer.price) {
    node.price = offer.price.decimal;
    node.priceCurrency = offer.price.currency;
    if (offer.billingModel === 'subscription' && offer.billingInterval)
      node.priceSpecification = {
        '@type': 'UnitPriceSpecification',
        price: offer.price.decimal,
        priceCurrency: offer.price.currency,
        referenceQuantity: {
          '@type': 'QuantitativeValue',
          value: offer.billingInterval.count,
          unitCode: UNIT_CODE[offer.billingInterval.unit],
        },
        ...(offer.tax && typeof offer.tax.included === 'boolean'
          ? { valueAddedTaxIncluded: offer.tax.included }
          : {}),
      };
  } else if (offer.billingModel === 'free_registration') {
    node.price = '0';
  }
  node.availability = SCHEMA_AVAILABILITY[offer.availability] || SCHEMA_AVAILABILITY.available;
  if (offer.validFrom) node.validFrom = offer.validFrom;
  if (offer.validUntil) node.priceValidUntil = offer.validUntil.slice(0, 10);
  if (offer.publisher)
    node.seller = {
      '@type': 'Organization',
      name: offer.publisher.name,
      ...(offer.publisher.url ? { url: offer.publisher.url } : {}),
    };
  return node;
};
