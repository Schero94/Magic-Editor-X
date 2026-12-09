/**
 * Crawler visits counted by the public front end (2.25).
 *
 * With a server-rendered site (Next.js, Nuxt, Astro, ...) Strapi only sees the front end's own
 * requests, so the `crawler_request` counter stays near zero even when assistants read the site.
 * These helpers let the front end count a page view by a known crawler instead:
 *
 * 1. the front end classifies the request's `User-Agent` with `crawlerOf` itself;
 * 2. only for a known crawler it posts `{ crawler: '<short name>' }` to
 *    `POST /api/magic-editor-x/agentic/visits` with an API token (the route refuses everything
 *    else); people's requests cause no request at all;
 * 3. Strapi adds one to an aggregate daily counter. The `User-Agent`, the IP address, the page
 *    URL and any cookie never leave the front end.
 *
 * A `User-Agent` is set by the client and can be faked: the counts are indicative only and must
 * never decide access. Nothing here retries; a failed report is lost.
 *
 * Standard Fetch API only; runs in edge runtimes, serverless functions and Node.
 */

import { crawlerOf } from './crawlers.mjs';

/** Path of the counting route below the REST prefix. */
export const CRAWLER_VISIT_PATH = '/magic-editor-x/agentic/visits';

/** Default time limit of one report. */
const DEFAULT_TIMEOUT_MS = 2000;
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const TOKEN = /^[^\s\u0000-\u001f\u007f]{1,512}$/;
const PREFIX = /^\/[A-Za-z0-9._~\-/]{0,100}$/;

/**
 * Strapi's base URL: absolute http(s), no credentials, query or fragment; no trailing slash.
 * `http:` is allowed because front ends often reach Strapi on an internal address.
 * @param {unknown} value - Candidate.
 * @returns {string} Base URL or ''.
 */
const cleanStrapiUrl = (value) => {
  if (typeof value !== 'string' || value.length > 2048) return '';
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return '';
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
  if (url.search || url.hash) return '';
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
};

/**
 * The request that reports one crawler visit, or null when the `User-Agent` names no known
 * crawler or an input is invalid. Use it when you send the request yourself (a queue, a
 * framework's own fetch); `reportCrawlerVisit` sends it for you.
 * @param {{ userAgent?: unknown, strapiUrl?: string, token?: string, restPrefix?: string }} [input] -
 *   The page request's `User-Agent`, Strapi's URL (for example `https://cms.example.com`), an API
 *   token allowed to call `plugin::magic-editor-x.agentic.visit`, and Strapi's REST prefix
 *   (default `/api`).
 * @returns {{ crawler: string, url: string, init: { method: 'POST', headers: Record<string, string>, body: string } }|null} Request.
 */
export const crawlerVisitRequest = (input = {}) => {
  const crawler = crawlerOf(input.userAgent);
  if (!crawler) return null;
  const base = cleanStrapiUrl(input.strapiUrl);
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  const prefix = input.restPrefix === undefined ? '/api' : input.restPrefix;
  if (!base || !TOKEN.test(token) || typeof prefix !== 'string' || !PREFIX.test(prefix)) return null;
  return {
    crawler,
    url: `${base}${prefix.replace(/\/+$/, '')}${CRAWLER_VISIT_PATH}`,
    init: {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ crawler }),
    },
  };
};

/**
 * Reports one page view by a known crawler to Strapi's aggregate counters. Does nothing (and
 * sends nothing) for other user agents. Never throws and never retries; call it without awaiting
 * the page render (Next.js `event.waitUntil` in `proxy.js`, Nuxt `event.waitUntil`).
 * @param {{ userAgent?: unknown, strapiUrl?: string, token?: string, restPrefix?: string, timeoutMs?: number, fetch?: typeof fetch }} [input] -
 *   As for `crawlerVisitRequest`, plus a time limit (100 to 10000 ms, default 2000) and a fetch
 *   implementation (default: the global `fetch`).
 * @returns {Promise<{ crawler: string|null, reported: boolean, status?: number }>} `reported` is
 *   true when Strapi counted it (204).
 */
export const reportCrawlerVisit = async (input = {}) => {
  const request = crawlerVisitRequest(input);
  if (!request) return { crawler: crawlerOf(input.userAgent), reported: false };
  const send = typeof input.fetch === 'function' ? input.fetch : globalThis.fetch;
  if (typeof send !== 'function') return { crawler: request.crawler, reported: false };
  const timeout =
    Number.isInteger(input.timeoutMs) && input.timeoutMs >= 100 && input.timeoutMs <= 10000
      ? input.timeoutMs
      : DEFAULT_TIMEOUT_MS;
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(timeout)
        : undefined;
    const response = await send(request.url, { ...request.init, redirect: 'error', signal });
    if (response && response.body && typeof response.body.cancel === 'function')
      await response.body.cancel().catch(() => {});
    const status = response && Number.isInteger(response.status) ? response.status : 0;
    return { crawler: request.crawler, reported: status === 204, status };
  } catch {
    return { crawler: request.crawler, reported: false };
  }
};
