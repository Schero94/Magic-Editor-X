/**
 * `magic-editor-x/agentic` (2.21): Magic Agentic Web (MAW) 1.0, an experimental Magic Editor X
 * specification (not an adopted standard). JSON Schema: `magic-editor-x/schema/maw`.
 */

import type { RenderOptions } from './render.js';

export const MAW_VERSION: '1.0';
export const MAW_NAME: 'Magic Agentic Web';
export const MAW_SPEC_URL: string;
export const MAW_SCHEMA_ID: string;
/** Experimental media type for `Accept` negotiation; responses use `application/json`. */
export const MAW_MEDIA_TYPE: 'application/vnd.mex-agentic+json';
export const WELL_KNOWN_PATH: '/.well-known/mex-agentic.json';

export type MawBlockType =
  | 'heading'
  | 'paragraph'
  | 'list'
  | 'quote'
  | 'code'
  | 'table'
  | 'image'
  | 'gallery'
  | 'video'
  | 'audio'
  | 'embed'
  | 'link'
  | 'download'
  | 'action'
  | 'faq'
  | 'details'
  | 'note'
  | 'math'
  | 'person'
  | 'group'
  | 'offer'
  | 'sponsoredContent'
  | 'custom';

export type MawPresentationName =
  | 'article'
  | 'text'
  | 'heading'
  | 'card'
  | 'product_card'
  | 'premium_content_card'
  | 'sponsored_card'
  | 'list'
  | 'table'
  | 'comparison'
  | 'chart'
  | 'gallery'
  | 'media'
  | 'timeline'
  | 'faq'
  | 'pricing_table'
  | 'action_link'
  | 'code'
  | 'quote'
  | 'note'
  | 'math';

export type MawActionType =
  | 'open_checkout'
  | 'subscribe'
  | 'register'
  | 'read'
  | 'buy'
  | 'book'
  | 'download'
  | 'contact'
  | 'use_tool'
  | 'visit_website'
  | 'learn_more';

export type MawBillingModel =
  'one_time' | 'subscription' | 'free_registration' | 'external_access' | 'custom';
export type MawAvailability =
  'available' | 'limited' | 'preorder' | 'sold_out' | 'discontinued' | 'expired' | 'scheduled';

export const BLOCK_TYPES: readonly MawBlockType[];
export const PRESENTATIONS: readonly MawPresentationName[];
export const ACTION_TYPES: readonly MawActionType[];
export const BUTTON_ACTIONS: readonly MawActionType[];
export const BILLING_MODELS: readonly MawBillingModel[];
export const INTERVAL_UNITS: readonly ('day' | 'week' | 'month' | 'year')[];
export const AVAILABILITY: readonly MawAvailability[];
export const TUNE_PRESENTATIONS: Readonly<Record<string, readonly MawPresentationName[]>>;

/** Descriptive hint; the receiving assistant decides. */
export interface MawPresentation {
  preferred: MawPresentationName;
  alternatives: MawPresentationName[];
}

/** A link a person can follow. Always GET, always needs a user decision. */
export interface MawAction {
  type: MawActionType;
  label: string;
  url: string;
  method: 'GET';
  requiresUserInteraction: true;
  offerId?: string;
  /** 2.23: the link of a sponsored content block (never the document's primary action). */
  sponsored?: true;
}

/** Integer minor units with the currency's own precision (EUR 499 = 4.99, JPY 500 = 500). */
export interface MawPrice {
  amountMinor: number;
  currency: string;
  /** Decimal text (`"4.99"`). */
  decimal: string;
  /** Locale-neutral text (`"EUR 4.99"`). */
  text: string;
}

export interface MawParty {
  name: string;
  url?: string;
}

/** 2.29: an author of the identity input; `type: 'Organization'` marks an organisation. */
export interface MawAuthor extends MawParty {
  type?: 'Person' | 'Organization';
}

export interface MawImage {
  url: string;
  alt?: string;
  decorative?: true;
  caption?: string;
  width?: number;
  height?: number;
}

export interface MawOffer {
  id?: string;
  kind: 'access' | 'product' | 'service';
  title: string;
  description?: string;
  price?: MawPrice;
  billingModel: MawBillingModel;
  billingInterval?: { unit: 'day' | 'week' | 'month' | 'year'; count: number };
  availability: MawAvailability;
  validFrom?: string;
  validUntil?: string;
  publisher?: MawParty;
  brand?: string;
  sku?: string;
  url?: string;
  termsUrl?: string;
  tax?: { included?: boolean; note?: string };
  image?: MawImage;
  /** 2.21: text of the offer's action link (default per billing model, for example 'Subscribe'). */
  actionLabel?: string;
  /** One-line summary (`"Monthly pass: EUR 4.99 per month (incl. tax)"`). */
  summary: string;
  /** Multi-line text fallback. */
  text: string;
}

export interface MawSponsorship {
  paid: true;
  advertiser: string;
  sponsor?: string;
  disclosure: string;
  affiliate?: boolean;
  affiliateDisclosure?: string;
  campaignId?: string;
  termsUrl?: string;
  blockId?: string | null;
}

/** 2.23: a `sponsoredContent` block (block type `sponsored`). */
export interface MawSponsoredBlock extends MawBlock {
  type: 'sponsoredContent';
  sponsorship: MawSponsorship;
  headline: string;
  description?: string;
  product?: string;
  advertiserUrl?: string;
  url?: string;
  image?: MawImage;
  /** The advertiser's price; stays inside the block (not in the document's `offers`). */
  offer?: MawOffer;
  language?: string;
  categories: string[];
  topics: string[];
  validFrom?: string;
  validUntil?: string;
}

/** A semantic block; keys beyond the common ones depend on `type` (see docs/guides/agentic-web.md). */
export interface MawBlock {
  id: string | null;
  type: MawBlockType;
  presentation: MawPresentation;
  /** Plain-text fallback. */
  text: string;
  actions?: MawAction[];
  [key: string]: unknown;
}

export interface MawDocument {
  schemaVersion: '1.0';
  type: 'document' | 'premiumContent';
  spec: { name: 'Magic Agentic Web'; url: string; status: 'experimental' };
  id: string | null;
  canonicalUrl: string | null;
  contentType: string;
  locale: string | null;
  title: string | null;
  description?: string;
  publisher: MawParty | null;
  authors: MawParty[];
  datePublished: string | null;
  dateModified: string | null;
  access: {
    status: 'open' | 'locked' | 'unlocked';
    isAccessibleForFree: boolean;
    type?: 'payment_required' | 'subscription_required' | 'registration_required' | 'access_required';
  };
  preview?: { text: string; blocks: number; words: number };
  presentation: MawPresentation;
  blocks: MawBlock[];
  outline: Array<{ level: number; text: string; anchor?: string }>;
  links: Array<{ url: string; text: string; kind: string; blockId: string | null }>;
  media: Array<{
    type: 'image' | 'video' | 'audio' | 'file';
    url: string;
    blockId: string | null;
    [key: string]: unknown;
  }>;
  offers: MawOffer[];
  actions: MawAction[];
  sponsorships: MawSponsorship[];
  /** 2.30 (MAW extension): how AI contributed, present only where the site records it. */
  provenance?: import('./render.js').MagicEditorXProvenanceInfo;
  structuredData: Array<Record<string, unknown>>;
  fallback: { text: string; markdown: string; actionLabel?: string; actionUrl?: string };
  stats: { blocks: number; words: number; readingMinutes: number; approxTokens: number };
  truncated?: true;
}

export interface MawDocumentInfo {
  id?: string;
  canonicalUrl?: string;
  contentType?: string;
  locale?: string;
  title?: string;
  description?: string;
  publisher?: MawParty | string;
  /** People, or (2.29) organisations such as a news agency with `type: 'Organization'`. */
  authors?: Array<MawAuthor | string>;
  /**
   * 2.29: representative images of the article for schema.org `image` (Google recommends several
   * high-resolution crops, 16x9, 4x3 and 1x1): URLs or `{ url }` objects such as a Strapi media
   * object, at most ten. Same URL rules as other links.
   */
  image?: string | { url: string } | Array<string | { url: string }>;
  /** 2.29: the cleaned `image` URLs (output of `cleanDocumentInfo`). */
  images?: string[];
  datePublished?: string | Date;
  dateModified?: string | Date;
  schemaType?: 'Article' | 'NewsArticle' | 'BlogPosting' | 'WebPage' | 'TechArticle' | 'Report';
}

export interface AgenticOptions extends RenderOptions {
  document?: MawDocumentInfo;
  /** Public site URL (https) for site-relative links. */
  baseUrl?: string;
  /** Allow http://localhost URLs (development). */
  allowHttpLocalhost?: boolean;
  /** Host allowlist for action links (`example.com`, `*.example.com`). */
  actionHosts?: string[];
  /** false leaves every action out (default true). */
  publicActions?: boolean;
  /** Overrides of the English fallback labels. */
  labels?: Record<string, string>;
  /** Reference time for offer and campaign dates (default now). */
  now?: Date | number | string;
  wordsPerMinute?: number;
}

export function renderAgentic(value: unknown, options?: AgenticOptions): MawDocument;
export function renderDigest(
  value: unknown,
  options?: AgenticOptions & { agentic?: boolean | AgenticOptions }
): Record<string, unknown>;
export function cleanDocumentInfo(input: unknown, urls?: object): MawDocumentInfo;
export const AGENTIC_LABELS: Readonly<Record<string, string>>;
export const SCHEMA_TYPES: readonly string[];
export const MAPPED_TYPES: readonly string[];
export function registerAgenticMapping(
  type: string,
  map: (block: {
    id: string;
    type: string;
    data: Record<string, unknown>;
  }) => { text: string; title?: string; description?: string; url?: string; [key: string]: unknown } | null
): void;
export function unregisterAgenticMapping(type: string): boolean;

export interface UrlRules {
  baseUrl?: string;
  allowHttpLocalhost?: boolean;
  hosts?: string[];
}
export function cleanActionUrl(value: unknown, options?: UrlRules): string;
export function cleanBaseUrl(value: unknown, options?: { allowHttpLocalhost?: boolean }): string;
export function cleanHostList(list: unknown): string[];
export function actionUrlProblem(
  value: unknown,
  options?: UrlRules
): null | 'empty' | 'too_long' | 'invalid' | 'relative_without_base' | 'protocol' | 'credentials' | 'host';

export const MAX_AMOUNT_MINOR: number;
export function cleanCurrency(value: unknown): string;
export function cleanPrice(value: unknown): { amountMinor: number; currency: string } | null;
export function currencyDigits(currency: string): number | null;
export function parseAmount(text: unknown, currency: string): number | null;
export function formatAmount(amountMinor: number, currency: string): string;
export function formatPrice(price: unknown): string;
export function formatPriceLocalized(price: unknown, locale?: string): string;

export const REPRESENTATION_TYPES: Readonly<{
  html: 'text/html';
  markdown: 'text/markdown';
  agent: 'application/json';
}>;
export function parseAccept(header: unknown): Array<{ type: string; q: number }>;
export function negotiateRepresentation(
  accept: unknown,
  options?: { available?: Array<'html' | 'markdown' | 'agent'> }
): 'html' | 'markdown' | 'agent';
export function alternateLinks(input?: {
  canonicalUrl?: string;
  markdownUrl?: string;
  agentUrl?: string;
  title?: string;
  baseUrl?: string;
  allowHttpLocalhost?: boolean;
}): {
  links: Array<{ rel: string; type?: string; href: string; title?: string }>;
  html: string;
  header: string;
};
export function serializeJsonLd(value: unknown): string;
export function jsonLdScript(value: unknown): string;
export function buildLlmsTxt(input?: {
  title: string;
  summary?: string;
  details?: string;
  sections?: Array<{ title: string; links: Array<{ title: string; url: string; description?: string }> }>;
  baseUrl?: string;
  allowHttpLocalhost?: boolean;
}): string;
export function buildSitemap(
  entries: Array<{
    url: string;
    lastModified?: string | Date;
    alternates?: Array<{ hreflang: string; url: string }>;
  }>,
  options?: { baseUrl?: string; allowHttpLocalhost?: boolean }
): string;
/** 2.29: namespace of Google's news sitemap extension. */
export const NEWS_SITEMAP_NAMESPACE: 'http://www.google.com/schemas/sitemap-news/0.9';
/** 2.29: at most this many articles per news sitemap (Google). */
export const NEWS_SITEMAP_MAX_URLS: 1000;
/** 2.29: only articles first published within this many hours (Google: the last two days). */
export const NEWS_SITEMAP_MAX_AGE_HOURS: 48;
export interface NewsSitemapEntry {
  /** Page URL (absolute https, or site-relative with `baseUrl`). */
  url: string;
  /** Title as it appears on the page (no author, publication or date). */
  title: string;
  /** First publication (W3C Datetime: a date, or a date and time with a time zone). */
  datePublished: string | Date;
  /** Language of this article (ISO 639, a BCP 47 locale, `zh-cn`/`zh-tw`); default the publication's. */
  language?: string;
  /** Last modification for `<lastmod>`. */
  lastModified?: string | Date;
}
export interface NewsSitemapOptions {
  /** Name as it appears on news.google.com (anything in parentheses is left out) and default language. */
  publication: { name: string; language?: string };
  baseUrl?: string;
  allowHttpLocalhost?: boolean;
  /** Reference time for the 48 hours (default now). */
  now?: Date | number | string;
  /** 1-based page of 1,000 articles (default 1). */
  page?: number;
}
/** 2.29: a Google News sitemap of the articles first published in the last 48 hours. Throws without `publication.name`. */
export function buildNewsSitemap(entries: NewsSitemapEntry[], options: NewsSitemapOptions): string;
/** 2.29: how many news sitemap pages the entries fill (at least 1). */
export function newsSitemapPageCount(
  entries: NewsSitemapEntry[],
  options: Omit<NewsSitemapOptions, 'page'>
): number;
export function agenticHeaders(input?: {
  representation?: 'html' | 'markdown' | 'agent' | 'manifest' | 'feed';
  gated?: boolean;
  negotiated?: boolean;
  maxAge?: number;
  approxTokens?: number;
  link?: string;
}): Record<string, string>;
export interface MawManifest {
  schemaVersion: '1.0';
  type: 'manifest';
  spec: { name: 'Magic Agentic Web'; url: string; status: 'experimental' };
  site: { url: string; name?: string };
  publisher: MawParty | null;
  representations: Array<{
    format: string;
    mediaType: string;
    description?: string;
    urlTemplate?: string;
    url?: string;
  }>;
  feeds?: { content?: string; offers?: string; sponsored?: string };
  policies?: { advertising?: string; contact?: string; terms?: string };
  disclosure?: string;
}
export function buildManifest(input: {
  site: { url: string; name?: string };
  publisher?: MawParty;
  markdown?: string;
  agent?: string;
  llmsTxt?: string;
  sitemap?: string;
  feeds?: { content?: string; offers?: string; sponsored?: string };
  policies?: { advertising?: string; contact?: string; terms?: string };
  disclosure?: string;
  allowHttpLocalhost?: boolean;
}): MawManifest | null;

export function buildAgenticSchema(): Record<string, unknown>;
export function validateAgentic(value: unknown, kind?: 'document' | 'manifest' | 'feed'): string[];

/** 2.21: a paywall offer as a site owner writes it (config `paywall.offers`). */
export interface MawOfferDefinition {
  /** Lower-case letters, digits and dashes (1 to 64). */
  id: string;
  kind?: 'access' | 'product' | 'service';
  title: string;
  description?: string;
  billingModel: MawBillingModel;
  /** Decimal string (`'4.99'`, at most the currency's digits) or integer minor units. */
  price?: { amount?: string; amountMinor?: number; currency: string };
  billingInterval?: { unit: 'day' | 'week' | 'month' | 'year'; count?: number };
  /** Checkout, subscription or registration page: https, or a site-relative path. */
  url?: string;
  termsUrl?: string;
  availability?: 'available' | 'limited' | 'preorder' | 'sold_out' | 'discontinued';
  validFrom?: string;
  validUntil?: string;
  publisher?: { name: string; url?: string };
  brand?: string;
  sku?: string;
  tax?: { included?: boolean; note?: string };
  image?: { url: string; alt?: string };
  actionLabel?: string;
}
export interface MawOfferProblem {
  /** Field path, for example `price.amount`. */
  field: string;
  /** `required`, `invalid`, `duplicate`, `before_start` or a URL problem (`protocol`, `host`, `credentials`, ...). */
  code: string;
}
export function cleanOfferDefinition(
  input: unknown,
  rules?: { allowHttpLocalhost?: boolean; hosts?: string[] }
): { offer: MawOfferDefinition | null; problems: MawOfferProblem[] };
/** The offer a teaser carries (`paywall.offer`): null while scheduled, expired, sold out or discontinued. */
export function publicOffer(
  definition: MawOfferDefinition | null,
  options?: { now?: number }
): MawOffer | null;
export function cleanPublicOffer(input: unknown): MawOffer | null;
export function offerState(
  offer: Pick<MawOfferDefinition, 'availability' | 'validFrom' | 'validUntil'>,
  now?: number
): 'active' | 'scheduled' | 'expired' | 'unavailable';
export function offerPriceText(
  offer: Pick<MawOffer, 'billingModel' | 'billingInterval'> & {
    price?: { amountMinor: number; currency: string };
  }
): string;
export function offerPriceLine(offer: MawOffer | null): string;

/** 2.23: stored type of the Sponsored content block. */
export const SPONSORED_TYPE: 'sponsored';
/** 2.23: every key a stored sponsored block may hold (anything else is dropped). */
export const SPONSORED_KEYS: readonly string[];
export const SPONSORED_STATUS: readonly ['active', 'inactive'];
/** 2.23: `'Sponsored'`. */
export const DEFAULT_DISCLOSURE: string;
/** 2.23: `'Learn more'`. */
export const DEFAULT_SPONSORED_CTA: string;
/** 2.23: whether a sponsored block renders at `now` (default: the current time). */
export function sponsoredState(
  data: import('./index.js').SponsoredData | Record<string, unknown>,
  now?: Date | number | string
): 'active' | 'inactive' | 'scheduled' | 'expired' | 'incomplete';
export function isSponsoredActive(
  data: import('./index.js').SponsoredData | Record<string, unknown>,
  now?: Date | number | string
): boolean;
/** 2.23: the disclosure label ('Sponsored' unless the editor wrote another one). */
export function sponsoredDisclosure(data: import('./index.js').SponsoredData): string;
/** 2.23: `'Sponsored · Example Hosting'`. */
export function sponsoredHeadline(data: import('./index.js').SponsoredData): string;
/** 2.23: the public offer of the block's price (needs a landing URL), or null. */
export function sponsoredOffer(
  data: import('./index.js').SponsoredData,
  options?: { now?: Date | number | string; id?: string | null; url?: string }
): MawOffer | null;
/** 2.23: `'EUR 19.00 per month'`, or '' without a valid price. */
export function sponsoredPriceLine(data: import('./index.js').SponsoredData): string;
export function offerActionType(offer: Pick<MawOffer, 'billingModel'>): MawAction['type'];
export function accessTypeOf(offer: Pick<MawOffer, 'billingModel'> | null): string;
export function agenticOffer(
  offer: MawOffer,
  urls: { baseUrl?: string; allowHttpLocalhost?: boolean; hosts?: string[] }
): MawOffer;
export function offerJsonLd(offer: MawOffer): Record<string, unknown>;
export const OFFER_ID: RegExp;
export const OFFER_KINDS: readonly ['access', 'product', 'service'];
export const MAX_OFFERS: number;
export const DEFAULT_OFFER_LABELS: Readonly<Record<MawBillingModel, string>>;
/** 2.24: known crawlers (`User-Agent` product tokens), used only for counting in the agentic analytics. */
export const KNOWN_CRAWLERS: ReadonlyArray<{ name: string; token: string }>;
/** 2.24: the known crawler named by a `User-Agent` header (short name), or null. */
export function crawlerOf(userAgent: unknown): string | null;
/** 2.25: one agent in `ROBOTS_AGENTS` (operator documentation, see `ROBOTS_AGENTS_CHECKED`). */
export interface RobotsAgent {
  /** `User-agent` product token. */
  token: string;
  operator: string;
  purpose: string;
  /** Operator documentation the entry was checked against. */
  source: string;
}
/** 2.25: AI search and user-requested fetchers, and AI training and dataset crawlers. */
export const ROBOTS_AGENTS: Readonly<{
  search: ReadonlyArray<Readonly<RobotsAgent>>;
  training: ReadonlyArray<Readonly<RobotsAgent>>;
}>;
/** 2.25: date (`YYYY-MM-DD`) the agent list was last checked against the operators' documentation. */
export const ROBOTS_AGENTS_CHECKED: string;
/**
 * 2.25: a `robots.txt` with one group for AI search agents, one for AI training crawlers and
 * `User-agent: *`. Every group repeats the `disallow` paths; `Sitemap:` lines come last.
 * robots.txt is a request that crawlers follow voluntarily, not access control.
 */
export function buildRobotsTxt(input?: {
  search?: 'allow' | 'disallow';
  training?: 'allow' | 'disallow';
  disallow?: string | string[];
  sitemaps?: string | string[];
  baseUrl?: string;
  allowHttpLocalhost?: boolean;
  comments?: boolean;
}): string;
/** 2.25: path of the counting route below the REST prefix (`/magic-editor-x/agentic/visits`). */
export const CRAWLER_VISIT_PATH: string;
export interface CrawlerVisitInput {
  /** `User-Agent` of the page request (classified with `crawlerOf`; never sent). */
  userAgent?: unknown;
  /** Strapi's URL, for example `https://cms.example.com`. */
  strapiUrl?: string;
  /** API token with `plugin::magic-editor-x.agentic.visit` (server-side only). */
  token?: string;
  /** Strapi's REST prefix (default `/api`). */
  restPrefix?: string;
}
/** 2.25: the request that counts one crawler page view, or null (no known crawler, invalid input). */
export function crawlerVisitRequest(input?: CrawlerVisitInput): {
  crawler: string;
  url: string;
  init: { method: 'POST'; headers: Record<string, string>; body: string };
} | null;
/**
 * 2.25: counts one page view by a known crawler (`POST /api/magic-editor-x/agentic/visits`).
 * Sends nothing for other user agents; never throws, never retries.
 */
export function reportCrawlerVisit(
  input?: CrawlerVisitInput & { timeoutMs?: number; fetch?: typeof fetch }
): Promise<{ crawler: string | null; reported: boolean; status?: number }>;
/** 2.25: endpoints listed on indexnow.org; the first is the default. */
export const INDEXNOW_ENDPOINTS: readonly string[];
/** 2.25: IndexNow key format (8 to 128 of `a-z`, `A-Z`, `0-9`, `-`). */
export const INDEXNOW_KEY: RegExp;
/** 2.25: URLs per IndexNow request (10,000). */
export const INDEXNOW_MAX_URLS: number;
/** 2.25: bounds and default of the IndexNow time limit in milliseconds. */
export const INDEXNOW_TIMEOUT: Readonly<{ min: number; max: number; default: number }>;
/** 2.25: IndexNow settings resolved from the plugin's `agentic` config. */
export interface IndexNowSettings {
  requested: boolean;
  enabled: boolean;
  problem: 'agentic_off' | 'public_url' | 'key' | 'key_location' | 'endpoint' | null;
  endpoint: string;
  key: string;
  keyLocation: string;
  siteUrl: string;
  host: string;
  origin: string;
  scope: string;
  contentTypes: string[];
  timeoutMs: number;
}
export function indexNowSettings(agentic: unknown): IndexNowSettings;
/** 2.25: an https URL on the site's host below the key file's directory, or ''. */
export function indexNowUrl(
  value: unknown,
  settings: Pick<IndexNowSettings, 'siteUrl' | 'host' | 'scope'>
): string;
export function indexNowPayload(
  settings: Pick<IndexNowSettings, 'host' | 'key' | 'keyLocation'>,
  urls: string[]
): { host: string; key: string; keyLocation?: string; urlList: string[] };
/** 2.24: a page of `GET /api/magic-editor-x/agentic/feeds/offers` or `/feeds/sponsored`. */
export interface MawFeed {
  schemaVersion: '1.0';
  type: 'offerFeed' | 'sponsoredFeed';
  spec: { name: string; url: string; status: 'experimental' };
  generatedAt: string;
  disclosure?: string;
  page?: { number: number; size: number; total: number; pages: number };
  /** `MawOffer` items (offer feed) or `MawSponsoredBlock` items with `source` (sponsored feed). */
  items: Array<
    | MawOffer
    | (MawSponsoredBlock & {
        source: { contentType: string; id?: string; locale?: string; url?: string; field: string };
      })
  >;
}
