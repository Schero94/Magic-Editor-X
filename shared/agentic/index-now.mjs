/**
 * IndexNow rules (2.25; https://www.indexnow.org/documentation and https://www.indexnow.org/faq,
 * checked 2026-12-09). Pure functions; the server's `index-now` service sends the requests.
 *
 * - Endpoints: only the fixed list of the indexnow.org FAQ (the global endpoint and Amazon, Bing,
 *   Naver, Seznam.cz, Yandex, Yep). One is enough: participating engines share submitted URLs.
 * - Key: 8 to 128 characters `a-z`, `A-Z`, `0-9` and `-`. The site serves it as a UTF-8 text file,
 *   by default `https://<host>/<key>.txt`; with `keyLocation` elsewhere on the same host, and then
 *   only URLs below that file's directory may be submitted.
 * - URLs: only `https:` URLs of the configured public site's host (a rule of this plugin; the
 *   protocol also takes `http:`, and URLs of other hosts answer 422), at most 10,000 per POST.
 *
 * A submission only tells the engines that a URL changed; it guarantees neither crawling nor
 * indexing, and no AI assistant is notified.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { cleanActionUrl, cleanBaseUrl } from './urls.mjs';

/** Endpoints listed in the indexnow.org FAQ (bulk POST to `<endpoint>`). The first is the default. */
export const INDEXNOW_ENDPOINTS = Object.freeze([
  'https://api.indexnow.org/indexnow',
  'https://www.bing.com/indexnow',
  'https://yandex.com/indexnow',
  'https://search.seznam.cz/indexnow',
  'https://searchadvisor.naver.com/indexnow',
  'https://indexnow.yep.com/indexnow',
  'https://indexnow.amazonbot.amazon/indexnow',
]);

/** Key format of the protocol. */
export const INDEXNOW_KEY = /^[A-Za-z0-9-]{8,128}$/;

/** URLs per POST (protocol limit). */
export const INDEXNOW_MAX_URLS = 10000;

/** Bounds of the request time limit (ms). */
export const INDEXNOW_TIMEOUT = Object.freeze({ min: 1000, max: 30000, default: 5000 });

/**
 * Settings of the IndexNow notification from the plugin's `agentic` config.
 * `requested` mirrors `agentic.indexNow.enabled`; `enabled` is true only when everything needed
 * is valid. `problem` names the first missing piece (never a value): `agentic_off`, `public_url`
 * (missing or not https), `key`, `key_location` (not https, another host, or with a query),
 * `endpoint`.
 * @param {unknown} agentic - `plugin::magic-editor-x.agentic` config.
 * @returns {{ requested: boolean, enabled: boolean, problem: string|null, endpoint: string, key: string, keyLocation: string, siteUrl: string, host: string, origin: string, scope: string, contentTypes: string[], timeoutMs: number }} Settings.
 */
export const indexNowSettings = (agentic) => {
  const config = agentic && typeof agentic === 'object' ? agentic : {};
  const input = config.indexNow && typeof config.indexNow === 'object' ? config.indexNow : {};
  const requested = input.enabled === true;
  const endpoint =
    input.endpoint === undefined || input.endpoint === ''
      ? INDEXNOW_ENDPOINTS[0]
      : INDEXNOW_ENDPOINTS.includes(input.endpoint)
        ? input.endpoint
        : '';
  const key = typeof input.key === 'string' && INDEXNOW_KEY.test(input.key) ? input.key : '';
  // https only: IndexNow URLs and key files are public pages, never local development hosts.
  const siteUrl = cleanBaseUrl(config.publicUrl);
  const site = siteUrl ? new URL(siteUrl) : null;
  let keyLocation = '';
  let scope = '/';
  let keyProblem = false;
  if (typeof input.keyLocation === 'string' && input.keyLocation.trim()) {
    const resolved = site ? cleanActionUrl(input.keyLocation.trim(), { baseUrl: siteUrl }) : '';
    const url = resolved ? new URL(resolved) : null;
    if (!url || url.protocol !== 'https:' || url.host !== site.host || url.search || url.hash)
      keyProblem = true;
    else {
      keyLocation = url.href;
      scope = url.pathname.slice(0, url.pathname.lastIndexOf('/') + 1) || '/';
    }
  }
  const timeout = input.timeoutMs;
  const timeoutMs =
    Number.isInteger(timeout) && timeout >= INDEXNOW_TIMEOUT.min && timeout <= INDEXNOW_TIMEOUT.max
      ? timeout
      : INDEXNOW_TIMEOUT.default;
  const contentTypes = Array.isArray(input.contentTypes)
    ? input.contentTypes.filter((uid) => typeof uid === 'string' && /^api::[a-z0-9-]+\.[a-z0-9-]+$/.test(uid))
    : [];
  let problem = null;
  if (requested) {
    if (config.enabled !== true) problem = 'agentic_off';
    else if (!site) problem = 'public_url';
    else if (!key) problem = 'key';
    else if (keyProblem) problem = 'key_location';
    else if (!endpoint) problem = 'endpoint';
  }
  return {
    requested,
    enabled: requested && !problem,
    problem,
    endpoint,
    key,
    keyLocation,
    siteUrl,
    host: site ? site.host : '',
    origin: site ? site.origin : '',
    scope,
    contentTypes,
    timeoutMs,
  };
};

/**
 * A page URL that may be submitted, or ''. Site-relative paths are resolved with the public site
 * URL; the result must be https, on the site's host and below the key file's directory.
 * @param {unknown} value - Absolute URL or site-relative path.
 * @param {{ siteUrl: string, host: string, scope: string }} settings - From `indexNowSettings`.
 * @returns {string} URL or ''.
 */
export const indexNowUrl = (value, settings) => {
  if (!settings || !settings.siteUrl) return '';
  const absolute = cleanActionUrl(value, { baseUrl: settings.siteUrl });
  if (!absolute) return '';
  const url = new URL(absolute);
  if (url.protocol !== 'https:' || url.host !== settings.host) return '';
  if (!url.pathname.startsWith(settings.scope || '/')) return '';
  url.hash = '';
  return url.href;
};

/**
 * The JSON body of one bulk submission.
 * @param {{ host: string, key: string, keyLocation?: string }} settings - From `indexNowSettings`.
 * @param {string[]} urls - Checked URLs (at most `INDEXNOW_MAX_URLS`).
 * @returns {{ host: string, key: string, keyLocation?: string, urlList: string[] }} Body.
 */
export const indexNowPayload = (settings, urls) => ({
  host: settings.host,
  key: settings.key,
  ...(settings.keyLocation ? { keyLocation: settings.keyLocation } : {}),
  urlList: urls.slice(0, INDEXNOW_MAX_URLS),
});
