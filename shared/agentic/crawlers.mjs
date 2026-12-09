/**
 * Known AI and search crawlers, by the product token their operators document for the
 * `User-Agent` header (2.24). Used ONLY to count requests in the opt-in agentic analytics: the
 * list never grants or refuses access, never changes a response, and the header is never stored
 * (only the crawler's short name below is counted).
 *
 * A `User-Agent` is set by the client and can be forged; counts are a rough signal, not proof.
 * Matching is a case-insensitive substring test on the first 512 characters, so it stays linear.
 *
 * Sources (operator documentation, checked 2026-12):
 * - OpenAI: GPTBot, OAI-SearchBot, ChatGPT-User (https://platform.openai.com/docs/bots)
 * - Anthropic: ClaudeBot, Claude-User, Claude-SearchBot
 * - Perplexity: PerplexityBot, Perplexity-User (https://docs.perplexity.ai/guides/bots)
 * - Google: Googlebot; Microsoft: bingbot; Apple: Applebot; Amazon: Amazonbot
 * - Common Crawl: CCBot; ByteDance: Bytespider; Meta: meta-externalagent, FacebookBot
 * - DuckDuckGo: DuckAssistBot; Mistral: MistralAI-User; You.com: YouBot
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

/** Crawler names (counter suffix) and the token searched for in the `User-Agent`. */
export const KNOWN_CRAWLERS = Object.freeze([
  { name: 'gptbot', token: 'gptbot' },
  { name: 'oai-searchbot', token: 'oai-searchbot' },
  { name: 'chatgpt-user', token: 'chatgpt-user' },
  { name: 'claudebot', token: 'claudebot' },
  { name: 'claude-user', token: 'claude-user' },
  { name: 'claude-searchbot', token: 'claude-searchbot' },
  { name: 'perplexitybot', token: 'perplexitybot' },
  { name: 'perplexity-user', token: 'perplexity-user' },
  { name: 'googlebot', token: 'googlebot' },
  { name: 'bingbot', token: 'bingbot' },
  { name: 'applebot', token: 'applebot' },
  { name: 'amazonbot', token: 'amazonbot' },
  { name: 'ccbot', token: 'ccbot' },
  { name: 'bytespider', token: 'bytespider' },
  { name: 'meta-externalagent', token: 'meta-externalagent' },
  { name: 'facebookbot', token: 'facebookbot' },
  { name: 'duckassistbot', token: 'duckassistbot' },
  { name: 'mistralai-user', token: 'mistralai-user' },
  { name: 'youbot', token: 'youbot' },
]);

/**
 * The known crawler named by a `User-Agent` header, or null. Only the returned short name may be
 * stored (as a counter suffix); the header itself never is.
 * @param {unknown} userAgent - Header value.
 * @returns {string|null} Crawler name.
 */
export const crawlerOf = (userAgent) => {
  if (typeof userAgent !== 'string' || !userAgent) return null;
  const text = userAgent.slice(0, 512).toLowerCase();
  for (const crawler of KNOWN_CRAWLERS) if (text.includes(crawler.token)) return crawler.name;
  return null;
};
