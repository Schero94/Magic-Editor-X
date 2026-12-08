/**
 * Magic Agentic Web (MAW) 1.0: the fixed vocabulary of the semantic representation.
 *
 * MAW is an experimental Magic Editor X specification, not an adopted internet standard. It is
 * independent of AI providers, front-end frameworks, MCP and payment providers. Every list is
 * closed: consumers that meet a value they do not know fall back to the text form
 * (`fallback.text`, `text` of a block), which every object carries.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

/** Schema version written into every MAW object (`schemaVersion`). */
export const MAW_VERSION = '1.0';
/** Human name of the specification. */
export const MAW_NAME = 'Magic Agentic Web';
/** Where the specification is published (documentation, JSON Schema). */
export const MAW_SPEC_URL = 'https://schero94.github.io/Magic-Editor-X/maw/1.0/';
/** `$id` of the published JSON Schema (`magic-editor-x/schema/maw`). */
export const MAW_SCHEMA_ID = 'https://schero94.github.io/Magic-Editor-X/maw/1.0/schema.json';
/** Experimental media type for content negotiation (`Accept`); responses use `application/json`. */
export const MAW_MEDIA_TYPE = 'application/vnd.mex-agentic+json';
/** Suggested public discovery path of the site manifest (experimental MEX convention). */
export const WELL_KNOWN_PATH = '/.well-known/mex-agentic.json';

/** Top-level object types. */
export const DOCUMENT_TYPES = Object.freeze(['document', 'premiumContent']);

/**
 * Semantic block types. `custom` is any block without a specific mapping (custom blocks, the
 * component block); its `text` keeps it understandable.
 */
export const BLOCK_TYPES = Object.freeze([
  'heading',
  'paragraph',
  'list',
  'quote',
  'code',
  'table',
  'image',
  'gallery',
  'video',
  'audio',
  'embed',
  'link',
  'download',
  'action',
  'faq',
  'details',
  'note',
  'math',
  'person',
  'group',
  'offer',
  'sponsoredContent',
  'custom',
]);

/**
 * Presentation capabilities. Descriptive hints only: the receiving assistant decides how (and
 * whether) to present anything; unknown or unsupported values degrade to `text`.
 */
export const PRESENTATIONS = Object.freeze([
  'article',
  'text',
  'heading',
  'card',
  'product_card',
  'premium_content_card',
  'sponsored_card',
  'list',
  'table',
  'comparison',
  'chart',
  'gallery',
  'media',
  'timeline',
  'faq',
  'pricing_table',
  'action_link',
  'code',
  'quote',
  'note',
  'math',
]);

/** Presentations an editor can choose for a block (agentic tune), per semantic type. */
export const TUNE_PRESENTATIONS = Object.freeze({
  table: Object.freeze(['table', 'comparison', 'chart', 'pricing_table', 'timeline']),
  list: Object.freeze(['list', 'timeline', 'comparison']),
  gallery: Object.freeze(['gallery', 'card']),
  link: Object.freeze(['card', 'action_link']),
  action: Object.freeze(['action_link', 'card']),
  download: Object.freeze(['action_link', 'card']),
  person: Object.freeze(['card', 'text']),
});

/** Action types. `method` is always GET and every action needs a user decision. */
export const ACTION_TYPES = Object.freeze([
  'open_checkout',
  'subscribe',
  'register',
  'read',
  'buy',
  'book',
  'download',
  'contact',
  'use_tool',
  'visit_website',
  'learn_more',
]);

/** Action types an editor can give a button block (agentic tune). */
export const BUTTON_ACTIONS = Object.freeze([
  'learn_more',
  'visit_website',
  'buy',
  'book',
  'download',
  'contact',
  'use_tool',
  'subscribe',
  'register',
]);

/** Billing models of an offer. */
export const BILLING_MODELS = Object.freeze([
  'one_time',
  'subscription',
  'free_registration',
  'external_access',
  'custom',
]);

/** Units of a subscription's billing interval. */
export const INTERVAL_UNITS = Object.freeze(['day', 'week', 'month', 'year']);

/** Availability an editor can set; `expired` and `scheduled` are computed from the dates. */
export const AVAILABILITY = Object.freeze(['available', 'limited', 'preorder', 'sold_out', 'discontinued']);

/** Access states of a document. */
export const ACCESS_STATUS = Object.freeze(['open', 'locked', 'unlocked']);

/** Why a locked document is locked (from the offer's billing model). */
export const ACCESS_TYPES = Object.freeze([
  'payment_required',
  'subscription_required',
  'registration_required',
  'access_required',
]);

/** Most semantic blocks in one MAW document; the rest is in `fallback.markdown` (`truncated: true`). */
export const MAX_BLOCKS = 1000;
/** Longest text of one block (characters). */
export const MAX_BLOCK_TEXT = 5000;
/** Longest code of a code block (characters). */
export const MAX_CODE = 20000;
/** Most rows and cells of a table. */
export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLS = 30;
/** Longest action URL. */
export const MAX_URL = 2048;
/** Longest action label, title and short texts. */
export const MAX_LABEL = 120;
export const MAX_TITLE = 300;
export const MAX_DESCRIPTION = 2000;
