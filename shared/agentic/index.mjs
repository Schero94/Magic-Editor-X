/**
 * `magic-editor-x/agentic` (2.21): Magic Agentic Web (MAW) 1.0, an experimental Magic Editor X
 * specification for AI-readable, AI-presentable and actionable public content.
 *
 * - `renderAgentic(value, options)`: the MAW document of a field value (also `renderDigest(value,
 *   { agentic })` and `?mex=agent` on the server).
 * - Discovery for the public front end: `negotiateRepresentation`, `alternateLinks`,
 *   `jsonLdScript`, `serializeJsonLd`, `buildLlmsTxt`, `buildSitemap`, `agenticHeaders`,
 *   `buildManifest`.
 * - Sponsored content (2.23): `sponsoredState`, `isSponsoredActive`, `sponsoredDisclosure`, ...
 * - Prices and URLs: `parseAmount`, `formatAmount`, `formatPrice`, `currencyDigits`,
 *   `cleanActionUrl`.
 * - `validateAgentic(value, kind)`: checks a document, manifest or feed against the published
 *   JSON Schema (`magic-editor-x/schema/maw`).
 * - Discoverability (2.25): `buildRobotsTxt` with the verified `ROBOTS_AGENTS`,
 *   `reportCrawlerVisit` / `crawlerVisitRequest` (count crawler page views of a server-rendered
 *   site), and the IndexNow rules the server uses (`indexNowSettings`, `indexNowUrl`, ...).
 * - News (2.29): `buildNewsSitemap` and `newsSitemapPageCount` (Google News sitemap: articles of
 *   the last 48 hours, at most 1,000 per sitemap).
 *
 * Framework-free, no dependencies, no Node built-ins.
 */

import { validate } from '../json-schema-check.mjs';
import { buildAgenticSchema } from './schema.mjs';

export * from './constants.mjs';
export { renderAgentic, cleanDocumentInfo, AGENTIC_LABELS, SCHEMA_TYPES } from './document.mjs';
export { renderDigest } from './digest.mjs';
export { registerAgenticMapping, unregisterAgenticMapping, MAPPED_TYPES } from './mapping.mjs';
export { cleanActionUrl, cleanBaseUrl, cleanHostList, actionUrlProblem } from './urls.mjs';
export {
  cleanOfferDefinition,
  publicOffer,
  cleanPublicOffer,
  offerState,
  offerPriceText,
  offerPriceLine,
  offerActionType,
  accessTypeOf,
  agenticOffer,
  offerJsonLd,
  OFFER_ID,
  OFFER_KINDS,
  MAX_OFFERS,
  DEFAULT_OFFER_LABELS,
} from './offers.mjs';
export {
  SPONSORED_TYPE,
  SPONSORED_KEYS,
  SPONSORED_STATUS,
  DEFAULT_DISCLOSURE,
  DEFAULT_SPONSORED_CTA,
  sponsoredState,
  isSponsoredActive,
  sponsoredDisclosure,
  sponsoredHeadline,
  sponsoredOffer,
  sponsoredPriceLine,
} from './sponsored.mjs';
export {
  cleanCurrency,
  cleanPrice,
  currencyDigits,
  parseAmount,
  formatAmount,
  formatPrice,
  formatPriceLocalized,
  MAX_AMOUNT_MINOR,
} from './money.mjs';
export {
  parseAccept,
  negotiateRepresentation,
  alternateLinks,
  serializeJsonLd,
  jsonLdScript,
  buildLlmsTxt,
  buildSitemap,
  buildNewsSitemap,
  newsSitemapPageCount,
  NEWS_SITEMAP_NAMESPACE,
  NEWS_SITEMAP_MAX_URLS,
  NEWS_SITEMAP_MAX_AGE_HOURS,
  agenticHeaders,
  buildManifest,
  REPRESENTATION_TYPES,
} from './discovery.mjs';
export { KNOWN_CRAWLERS, crawlerOf } from './crawlers.mjs';
export { buildRobotsTxt, ROBOTS_AGENTS, ROBOTS_AGENTS_CHECKED } from './robots.mjs';
export { crawlerVisitRequest, reportCrawlerVisit, CRAWLER_VISIT_PATH } from './visits.mjs';
export {
  indexNowSettings,
  indexNowUrl,
  indexNowPayload,
  INDEXNOW_ENDPOINTS,
  INDEXNOW_KEY,
  INDEXNOW_MAX_URLS,
  INDEXNOW_TIMEOUT,
} from './index-now.mjs';
export { buildAgenticSchema };

let schema = null;

/**
 * Validates a MAW object against the published JSON Schema.
 * @param {unknown} value - Document, manifest or feed.
 * @param {'document'|'manifest'|'feed'} [kind] - Which definition to check (default `document`).
 * @returns {string[]} Error messages (`<pointer>: <reason>`), empty when valid.
 */
export const validateAgentic = (value, kind = 'document') => {
  schema = schema || buildAgenticSchema();
  const name = ['document', 'manifest', 'feed'].includes(kind) ? kind : 'document';
  return validate(schema, schema.$defs[name], value);
};
