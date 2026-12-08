/**
 * Prices of the agentic layer (MAW 1.0): integer minor units with the currency's own precision.
 *
 * - A price is `{ amountMinor, currency }`: `amountMinor` is a non-negative safe integer in the
 *   currency's minor unit (cents for EUR, yen for JPY, fils for BHD), `currency` an ISO 4217 code
 *   that the runtime's Intl data knows.
 * - The number of minor digits comes from Intl (`Intl.NumberFormat(..., { style: 'currency' })`
 *   `maximumFractionDigits`), so JPY has 0, EUR 2, BHD 3 and CLF 4.
 * - Amounts are never handled as floating-point numbers: parsing and formatting work on the
 *   decimal digits as text.
 * - Text output is deterministic and locale-neutral (`EUR 4.99`), so an agent reads the same
 *   price in every language and every Intl version.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

/** Largest amount in minor units (keeps integer arithmetic exact). */
export const MAX_AMOUNT_MINOR = Number.MAX_SAFE_INTEGER;

let known = null;

/**
 * Currency codes the runtime's Intl data knows (cached), or null when the runtime cannot list them.
 * @returns {Set<string>|null} Codes.
 */
const knownCurrencies = () => {
  if (known !== null) return known || null;
  try {
    known =
      typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function'
        ? new Set(Intl.supportedValuesOf('currency'))
        : false;
  } catch {
    known = false;
  }
  return known || null;
};

/**
 * Normalises a currency code (upper case, ISO 4217 form, known to Intl when Intl can say).
 * @param {unknown} value - Candidate.
 * @returns {string} Code or ''.
 */
export const cleanCurrency = (value) => {
  if (typeof value !== 'string') return '';
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return '';
  const list = knownCurrencies();
  if (list && !list.has(code)) return '';
  return code;
};

/**
 * Minor digits of a currency from Intl (0 to 4), or null for an unknown code.
 * @param {string} currency - ISO 4217 code.
 * @returns {number|null} Digits.
 */
export const currencyDigits = (currency) => {
  const code = cleanCurrency(currency);
  if (!code) return null;
  try {
    const digits = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
      .maximumFractionDigits;
    return Number.isInteger(digits) && digits >= 0 && digits <= 4 ? digits : null;
  } catch {
    return null;
  }
};

/**
 * Cleans a stored price: `{ amountMinor, currency }` with a safe integer amount.
 * @param {unknown} value - Candidate.
 * @returns {{ amountMinor: number, currency: string }|null} Price or null.
 */
export const cleanPrice = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const currency = cleanCurrency(/** @type {any} */ (value).currency);
  const amount = /** @type {any} */ (value).amountMinor;
  if (!currency || currencyDigits(currency) === null) return null;
  if (!Number.isSafeInteger(amount) || amount < 0) return null;
  return { amountMinor: amount, currency };
};

/**
 * Parses a decimal amount as an editor types it (`4.99`, `4,99`, `1200`) into minor units of the
 * currency. More decimals than the currency has, signs, exponents, grouping separators and
 * amounts above `MAX_AMOUNT_MINOR` are refused.
 * @param {unknown} text - Typed amount.
 * @param {string} currency - ISO 4217 code.
 * @returns {number|null} Amount in minor units, or null.
 */
export const parseAmount = (text, currency) => {
  const digits = currencyDigits(currency);
  if (digits === null || (typeof text !== 'string' && typeof text !== 'number')) return null;
  const value = String(text).trim();
  const match = /^(\d{1,15})(?:[.,](\d+))?$/.exec(value);
  if (!match) return null;
  const fraction = match[2] || '';
  if (fraction.length > digits) return null;
  const minorText = `${match[1]}${fraction.padEnd(digits, '0')}`.replace(/^0+(?=\d)/, '');
  if (minorText.length > 16) return null;
  const minor = Number(minorText);
  return Number.isSafeInteger(minor) ? minor : null;
};

/**
 * Decimal text of an amount in minor units (`499`, EUR -> `4.99`; `500`, JPY -> `500`).
 * @param {number} amountMinor - Amount in minor units.
 * @param {string} currency - ISO 4217 code.
 * @returns {string} Decimal text, or '' when the input is not a valid price.
 */
export const formatAmount = (amountMinor, currency) => {
  const price = cleanPrice({ amountMinor, currency });
  if (!price) return '';
  const digits = /** @type {number} */ (currencyDigits(price.currency));
  const text = String(price.amountMinor);
  if (!digits) return text;
  const padded = text.padStart(digits + 1, '0');
  return `${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
};

/**
 * Locale-neutral price text: `EUR 4.99`.
 * @param {unknown} price - Price.
 * @returns {string} Text, or '' for an invalid price.
 */
export const formatPrice = (price) => {
  const clean = cleanPrice(price);
  return clean ? `${clean.currency} ${formatAmount(clean.amountMinor, clean.currency)}` : '';
};

/**
 * Localised price for people (`4,99 €` in German) through Intl, formatted from the decimal
 * text (Intl.NumberFormat accepts decimal strings exactly), or the neutral form when Intl fails.
 * @param {unknown} price - Price.
 * @param {string} [locale] - BCP 47 locale (default `en`).
 * @returns {string} Text, or '' for an invalid price.
 */
export const formatPriceLocalized = (price, locale = 'en') => {
  const clean = cleanPrice(price);
  if (!clean) return '';
  const amount = formatAmount(clean.amountMinor, clean.currency);
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: clean.currency }).format(
      /** @type {any} */ (amount)
    );
  } catch {
    return formatPrice(clean);
  }
};
