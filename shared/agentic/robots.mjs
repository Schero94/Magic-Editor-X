/**
 * `robots.txt` for the public site (2.25): keep a site findable in AI assistants' search and
 * user-requested fetches while opting out of AI training crawlers, or the other way round.
 *
 * robots.txt is a request, not access control: a crawler follows it voluntarily, and the
 * providers document different behaviour for different agents (below). Nothing here fetches,
 * blocks or serves anything; `buildRobotsTxt` returns the file's text for your front end.
 *
 * Group rules (RFC 9309, section 2.2.1): a crawler obeys only the group that names its product
 * token and falls back to `User-agent: *` only when no group names it. So every named group
 * repeats the site-wide `disallow` paths; otherwise naming an agent would open those paths to it.
 *
 * Agent list checked 2026-12-09 against the operators' own documentation:
 * - OpenAI (https://developers.openai.com/api/docs/bots): OAI-SearchBot (ChatGPT search
 *   results), ChatGPT-User (user-initiated fetches; "robots.txt rules may not apply"), GPTBot
 *   (training of OpenAI's foundation models). "Each setting is independent of the others."
 * - Anthropic (https://support.claude.com/en/articles/8896518): Claude-SearchBot (search result
 *   quality), Claude-User (fetches for a user's question), ClaudeBot (training).
 * - Perplexity (https://docs.perplexity.ai/guides/bots): PerplexityBot (search results; "not used
 *   to crawl content for AI foundation models"), Perplexity-User (user-triggered; "generally
 *   ignores robots.txt rules").
 * - Google (https://developers.google.com/crawling/docs/google-extended): Google-Extended, a
 *   robots.txt token without its own crawler, for Gemini training and grounding; it "doesn't
 *   impact a site's inclusion in Google Search nor is it used as a ranking signal".
 * - Apple (https://support.apple.com/en-us/119829): Applebot-Extended, a token without its own
 *   crawler, for training Apple foundation models; such pages "can still be included in search
 *   results".
 * - Common Crawl (https://commoncrawl.org/ccbot): CCBot, which builds an open web archive that
 *   anyone can download and analyse.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { cleanActionUrl, cleanBaseUrl } from './urls.mjs';

/** Date the agent list was last checked against the operators' documentation. */
export const ROBOTS_AGENTS_CHECKED = '2026-12-09';

/**
 * Freezes an agent list.
 * @param {Array<{ token: string, operator: string, purpose: string, source: string }>} list - Agents.
 * @returns {ReadonlyArray<Readonly<{ token: string, operator: string, purpose: string, source: string }>>} Frozen list.
 */
const frozen = (list) => Object.freeze(list.map((item) => Object.freeze({ ...item })));

const OPENAI = 'https://developers.openai.com/api/docs/bots';
const ANTHROPIC = 'https://support.claude.com/en/articles/8896518';
const PERPLEXITY = 'https://docs.perplexity.ai/guides/bots';

/**
 * Product tokens per purpose. `search`: AI search indexes and fetches a person asked for (an
 * assistant can only cite or link a page these agents may read). `training`: crawlers and tokens
 * that decide whether content may be used to train models or to build open datasets. Search
 * engines (Googlebot, bingbot, Applebot) are not listed: they serve people and assistants alike
 * and follow the `*` group.
 */
export const ROBOTS_AGENTS = Object.freeze({
  search: frozen([
    { token: 'OAI-SearchBot', operator: 'OpenAI', purpose: 'ChatGPT search results', source: OPENAI },
    {
      token: 'ChatGPT-User',
      operator: 'OpenAI',
      purpose: 'Pages a ChatGPT user asks for (OpenAI: robots.txt rules may not apply)',
      source: OPENAI,
    },
    { token: 'Claude-SearchBot', operator: 'Anthropic', purpose: 'Claude search results', source: ANTHROPIC },
    {
      token: 'Claude-User',
      operator: 'Anthropic',
      purpose: 'Pages a Claude user asks for',
      source: ANTHROPIC,
    },
    {
      token: 'PerplexityBot',
      operator: 'Perplexity',
      purpose: 'Perplexity search results',
      source: PERPLEXITY,
    },
    {
      token: 'Perplexity-User',
      operator: 'Perplexity',
      purpose: 'Pages a Perplexity user asks for (Perplexity: generally ignores robots.txt)',
      source: PERPLEXITY,
    },
  ]),
  training: frozen([
    { token: 'GPTBot', operator: 'OpenAI', purpose: 'Training of OpenAI foundation models', source: OPENAI },
    { token: 'ClaudeBot', operator: 'Anthropic', purpose: 'Training of Anthropic models', source: ANTHROPIC },
    {
      token: 'Google-Extended',
      operator: 'Google',
      purpose: 'Gemini training and grounding (no crawler of its own; Google Search is not affected)',
      source: 'https://developers.google.com/crawling/docs/google-extended',
    },
    {
      token: 'Applebot-Extended',
      operator: 'Apple',
      purpose: 'Training of Apple foundation models (no crawler of its own; Apple search is not affected)',
      source: 'https://support.apple.com/en-us/119829',
    },
    {
      token: 'CCBot',
      operator: 'Common Crawl',
      purpose: 'Open web archive that anyone can download',
      source: 'https://commoncrawl.org/ccbot',
    },
  ]),
});

/** At most this many site-wide `disallow` paths and sitemaps. */
const MAX_PATHS = 100;
const MAX_SITEMAPS = 50;
/**
 * A robots.txt path pattern (RFC 9309): starts with `/`, may use `*` and a final `$`; no
 * whitespace, control characters or `#` (which would start a comment).
 */
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const PATH = /^\/[^\s#\u0000-\u001f\u007f]{0,2047}$/;

/**
 * Normalises a list option.
 * @param {unknown} value - A string, a list of strings or nothing.
 * @param {number} max - Bound.
 * @returns {string[]} Strings.
 */
const listOf = (value, max) =>
  (Array.isArray(value) ? value : typeof value === 'string' ? [value] : [])
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, max);

/**
 * Whether a choice is `'disallow'` (anything else allows).
 * @param {unknown} value - `'allow'` or `'disallow'`.
 * @returns {boolean} Disallowed.
 */
const isDisallowed = (value) => value === 'disallow';

/**
 * Rules of one group.
 * @param {boolean} disallowAll - The whole site is closed to the group.
 * @param {string[]} paths - Site-wide disallowed paths.
 * @returns {string[]} Lines.
 */
const rulesOf = (disallowAll, paths) =>
  disallowAll ? ['Disallow: /'] : ['Allow: /', ...paths.map((path) => `Disallow: ${path}`)];

/**
 * Builds a `robots.txt` that separates AI search and user-requested fetches from AI training and
 * dataset crawlers, keeps `disallow` paths closed for every group and lists your sitemaps.
 *
 * Defaults allow everything (the same as no file, plus the sitemap lines). The common choice for
 * "findable in assistants, not used for training" is `{ search: 'allow', training: 'disallow' }`.
 * @param {{ search?: 'allow'|'disallow', training?: 'allow'|'disallow', disallow?: string|string[], sitemaps?: string|string[], baseUrl?: string, allowHttpLocalhost?: boolean, comments?: boolean }} [input] -
 *   `disallow`: paths no crawler may fetch (for example `/preview/`); invalid paths are left out.
 *   `sitemaps`: absolute https URLs, or site-relative paths resolved with `baseUrl` (left out
 *   without one, because a Sitemap line needs a full URL). `comments: false` drops the
 *   descriptive `#` lines.
 * @returns {string} File content (LF line ends, ending with a newline).
 */
export const buildRobotsTxt = (input = {}) => {
  const allow = input.allowHttpLocalhost === true;
  const baseUrl = cleanBaseUrl(input.baseUrl, { allowHttpLocalhost: allow });
  const paths = [...new Set(listOf(input.disallow, MAX_PATHS).filter((path) => PATH.test(path)))];
  const sitemaps = [
    ...new Set(
      listOf(input.sitemaps, MAX_SITEMAPS)
        .map((url) => cleanActionUrl(url, { baseUrl, allowHttpLocalhost: allow }))
        .filter(Boolean)
    ),
  ];
  const comments = input.comments !== false;
  const searchClosed = isDisallowed(input.search);
  const trainingClosed = isDisallowed(input.training);
  const group = (comment, tokens, closed) => [
    ...(comments ? [`# ${comment}`] : []),
    ...tokens.map((agent) => `User-agent: ${agent.token}`),
    ...rulesOf(closed, paths),
  ];
  const blocks = [
    group(
      `AI search and pages people ask assistants for: ${searchClosed ? 'disallowed' : 'allowed'}`,
      ROBOTS_AGENTS.search,
      searchClosed
    ),
    group(
      `AI training and dataset crawlers: ${trainingClosed ? 'disallowed' : 'allowed'}`,
      ROBOTS_AGENTS.training,
      trainingClosed
    ),
    [
      ...(comments ? ['# Every other crawler, search engines included'] : []),
      'User-agent: *',
      ...rulesOf(false, paths),
    ],
  ];
  if (sitemaps.length) blocks.push(sitemaps.map((url) => `Sitemap: ${url}`));
  return `${blocks.map((lines) => lines.join('\n')).join('\n\n')}\n`;
};
