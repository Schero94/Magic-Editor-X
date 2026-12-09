/**
 * Settings > Magic Editor X > AI & Agentic Web (2.26): the features the page lists, their state
 * from `GET /magic-editor-x/agentic/status`, the guide section that explains each one and the
 * `config/plugins.js` snippet that turns it on. No React, so `node --test` covers it.
 *
 * Every agentic option stays in `config/plugins.js` (the server reads several at startup, some
 * on every Content API request, and the paywall and IndexNow options are security-relevant), so
 * the page shows the state and how to change it; it saves nothing.
 */

const GUIDES = 'https://github.com/Schero94/Magic-Editor-X/blob/main/docs/guides/';

/** Feature ids in page order: the core switch first, then what builds on it. */
export const FEATURE_IDS = Object.freeze([
  'agentic',
  'manifest',
  'offers',
  'sponsored',
  'analytics',
  'indexNow',
  'paywall',
  'noindex',
]);

/**
 * Link to a guide section (the anchor is joined here, so section names never read as colours).
 * @param {string} file - Guide file in docs/guides.
 * @param {string} section - Heading anchor.
 * @returns {string} URL.
 */
const guide = (file, section) => `${GUIDES}${file}#${section}`;

/** Guide section of each feature. */
export const FEATURE_GUIDES = Object.freeze({
  agentic: guide('agentic-web.md', 'turn-it-on'),
  manifest: guide('agentic-web.md', 'feeds-manifest-and-analytics'),
  offers: guide('agentic-commerce.md', 'offer-feed-and-conversions'),
  sponsored: guide('sponsored-content.md', 'feed-and-click-counts'),
  analytics: guide('agentic-web.md', 'counting-clicks-and-conversions'),
  indexNow: guide('agentic-web.md', 'indexnow-optional'),
  paywall: guide('agentic-commerce.md', 'define-an-offer'),
  noindex: guide('agentic-web.md', 'api-representations-noindex-and-the-canonical-page'),
  robots: guide('agentic-web.md', 'robotstxt-search-agents-and-training-crawlers'),
  checklist: guide('agentic-web.md', 'checklist'),
});

/**
 * Wraps the plugin config lines of a snippet in the `config/plugins.js` module.
 * @param {string[]} lines - Lines inside `config: { ... }` (indented by six spaces).
 * @returns {string} Snippet.
 */
const pluginsJs = (lines) =>
  [
    '// config/plugins.js',
    'module.exports = ({ env }) => ({',
    "  'magic-editor-x': {",
    '    config: {',
    ...lines,
    '    },',
    '  },',
    '});',
  ].join('\n');

/** Snippet of each feature (code, not translated; synthetic example values). */
export const FEATURE_SNIPPETS = Object.freeze({
  agentic: pluginsJs([
    "      links: { urlPattern: '/{locale}/articles/{slug}' },",
    '      agentic: {',
    '        enabled: true,',
    "        publicUrl: env('PUBLIC_SITE_URL'), // https://www.example.com",
    "        publisher: { name: 'Example Publishing', url: 'https://www.example.com' },",
    "        schemaType: 'Article',",
    '      },',
  ]),
  manifest: pluginsJs([
    '      agentic: {',
    '        enabled: true,',
    "        publicUrl: env('PUBLIC_SITE_URL'),",
    '        manifest: {',
    '          enabled: true,',
    "          siteName: 'Example Publishing',",
    "          llmsTxt: '/llms.txt',",
    "          sitemap: '/sitemap.xml',",
    '        },',
    '      },',
  ]),
  offers: pluginsJs([
    '      paywall: {',
    '        offers: [',
    '          {',
    "            id: 'monthly-pass',",
    "            title: 'Monthly pass',",
    "            billingModel: 'subscription',",
    "            billingInterval: { unit: 'month', count: 1 },",
    "            price: { amount: '4.99', currency: 'EUR' },",
    "            url: '/subscribe?plan=monthly',",
    '          },',
    '        ],',
    '      },',
    '      agentic: {',
    '        enabled: true,',
    "        publicUrl: env('PUBLIC_SITE_URL'),",
    '        feeds: { offers: { enabled: true } },',
    '      },',
  ]),
  sponsored: pluginsJs([
    '      agentic: {',
    '        enabled: true,',
    "        publicUrl: env('PUBLIC_SITE_URL'),",
    "        feeds: { sponsored: { enabled: true, sources: [{ uid: 'api::article.article' }] } },",
    '      },',
  ]),
  analytics: pluginsJs([
    '      agentic: {',
    '        enabled: true,',
    '        analytics: { enabled: true, retentionDays: 90 },',
    '      },',
  ]),
  indexNow: pluginsJs([
    "      links: { urlPattern: '/articles/{slug}' },",
    '      agentic: {',
    '        enabled: true,',
    "        publicUrl: env('PUBLIC_SITE_URL'), // https only",
    "        indexNow: { enabled: true, key: env('INDEXNOW_KEY') },",
    '      },',
  ]),
  paywall: pluginsJs([
    '      paywall: {',
    "        roles: ['subscriber'], // users-permissions role types that read everything",
    "        continueUrl: '/{locale}/articles/{slug}',",
    '      },',
  ]),
  noindex: pluginsJs(['      api: { noindex: true },']),
});

/**
 * Problems of one feature.
 * @param {object} status - Status DTO.
 * @param {string} feature - Feature id.
 * @returns {string[]} Problem codes.
 */
export const problemsOf = (status, feature) =>
  (status && Array.isArray(status.problems) ? status.problems : [])
    .filter((problem) => problem.feature === feature)
    .map((problem) => problem.code);

/**
 * Whether a feature was turned on in the config, whether it works, and its problems.
 * `state`: `on` (turned on and working), `attention` (turned on, but something is missing) or
 * `off` (not turned on).
 * @param {object} status - Status DTO from `GET /agentic/status`.
 * @param {string} feature - Feature id.
 * @returns {{ state: 'on'|'off'|'attention', problems: string[] }} State.
 */
export const featureState = (status, feature) => {
  const problems = problemsOf(status, feature);
  const requested = (() => {
    switch (feature) {
      case 'agentic':
        return status.agentic.enabled;
      case 'manifest':
        return status.manifest.requested;
      case 'offers':
        return status.feeds.offers.requested;
      case 'sponsored':
        return status.feeds.sponsored.requested;
      case 'analytics':
        return status.analytics.requested;
      case 'indexNow':
        return status.indexNow.requested;
      case 'paywall':
        return status.paywall.fields > 0;
      case 'noindex':
        return status.api.noindex;
      default:
        return false;
    }
  })();
  if (!requested) return { state: 'off', problems: [] };
  return { state: problems.length ? 'attention' : 'on', problems };
};

/**
 * Summary of the page: how many features are on and which need attention.
 * @param {object} status - Status DTO.
 * @returns {{ on: number, attention: string[] }} Counts and the features with problems.
 */
export const overviewOf = (status) => {
  const states = FEATURE_IDS.map((id) => [id, featureState(status, id).state]);
  return {
    on: states.filter(([, state]) => state !== 'off').length,
    attention: states.filter(([, state]) => state === 'attention').map(([id]) => id),
  };
};
