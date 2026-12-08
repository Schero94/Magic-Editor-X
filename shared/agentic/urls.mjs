/**
 * URL rules of the agentic layer (MAW 1.0). Action and canonical URLs leave the site as plain
 * links that an assistant may show to a person, so they are stricter than ordinary content links:
 *
 * - absolute `https:` URLs only; `http:` only for `localhost`, `127.0.0.1` and `[::1]` when the
 *   caller allows it (development);
 * - a site-relative path (`/pricing`) is resolved against the configured public site URL and
 *   dropped when there is none (an agent cannot use a relative link);
 * - no credentials, no control characters, whitespace or backslashes, at most 2048 characters;
 * - an optional host allowlist (`hosts`: exact names or `*.example.com` for subdomains); the
 *   public site's own host is always allowed.
 *
 * The functions never fetch anything and never follow redirects: there is no server-side
 * request, so there is nothing to protect against SSRF here. Links are written as they are
 * configured; the layer never builds a redirect endpoint (no open redirects).
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { MAX_URL } from './constants.mjs';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// eslint-disable-next-line no-control-regex -- control characters are exactly what must be rejected
const UNSAFE = /[\u0000- \u007f-\u009f\\]/;
const HOST_RULE = /^(\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * Parses an absolute URL, or null.
 * @param {string} value - Candidate.
 * @returns {URL|null} URL.
 */
const parse = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

/**
 * Normalises the public site URL (`agentic.publicUrl`): an https origin with an optional path
 * prefix, without query, fragment or trailing slash; `http:` only for local hosts with
 * `allowHttpLocalhost`. Returns '' for anything else.
 * @param {unknown} value - Candidate.
 * @param {{ allowHttpLocalhost?: boolean }} [options] - Options.
 * @returns {string} Base URL or ''.
 */
export const cleanBaseUrl = (value, options = {}) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > MAX_URL || UNSAFE.test(text)) return '';
  const url = parse(text);
  if (!url || url.username || url.password || url.search || url.hash) return '';
  if (!protocolAllowed(url, options)) return '';
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
};

/**
 * True when the URL's protocol is allowed (https, or http on a local host when allowed).
 * @param {URL} url - URL.
 * @param {{ allowHttpLocalhost?: boolean }} options - Options.
 * @returns {boolean} Result.
 */
const protocolAllowed = (url, options) =>
  url.protocol === 'https:' ||
  (url.protocol === 'http:' && options.allowHttpLocalhost === true && LOCAL_HOSTS.has(url.hostname));

/**
 * Cleans a host allowlist: lower-case names or `*.name` patterns; invalid entries are dropped.
 * @param {unknown} list - Candidate list.
 * @returns {string[]} Hosts.
 */
export const cleanHostList = (list) =>
  Array.isArray(list)
    ? [
        ...new Set(
          list
            .filter((item) => typeof item === 'string')
            .map((item) => item.trim().toLowerCase())
            .filter((item) => item.length <= 253 && HOST_RULE.test(item))
        ),
      ].slice(0, 200)
    : [];

/**
 * True when a host matches the allowlist.
 * @param {string} hostname - Host of the URL (lower case).
 * @param {string[]} hosts - Allowlist.
 * @returns {boolean} Result.
 */
const hostAllowed = (hostname, hosts) =>
  hosts.some((rule) =>
    rule.startsWith('*.')
      ? hostname.endsWith(rule.slice(1)) && hostname.length > rule.length - 1
      : hostname === rule
  );

/**
 * Cleans an action, canonical or offer URL for public agentic output.
 * @param {unknown} value - Candidate (absolute URL or a site-relative path starting with one `/`).
 * @param {{ baseUrl?: string, allowHttpLocalhost?: boolean, hosts?: string[] }} [options] - Public
 *   site URL (from `cleanBaseUrl`), the development switch and the host allowlist (empty: any host).
 * @returns {string} Absolute URL, or '' when the value is not allowed.
 */
export const cleanActionUrl = (value, options = {}) => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (!text || text.length > MAX_URL || UNSAFE.test(text)) return '';
  let url;
  if (text.startsWith('/')) {
    if (text.startsWith('//') || !options.baseUrl) return '';
    const base = parse(`${options.baseUrl}/`);
    if (!base) return '';
    url = parse(`${base.origin}${base.pathname.replace(/\/+$/, '')}${text}`);
  } else {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) return '';
    url = parse(text);
  }
  if (!url || url.username || url.password || !url.hostname) return '';
  if (!protocolAllowed(url, options)) return '';
  if (url.href.length > MAX_URL) return '';
  const hosts = Array.isArray(options.hosts) ? options.hosts : [];
  if (hosts.length) {
    const own = options.baseUrl ? parse(options.baseUrl) : null;
    if (!(own && own.hostname === url.hostname) && !hostAllowed(url.hostname, hosts)) return '';
  }
  return url.href;
};

/**
 * Why a URL is refused (for editor validation messages), or null when it is allowed.
 * @param {unknown} value - Candidate.
 * @param {{ baseUrl?: string, allowHttpLocalhost?: boolean, hosts?: string[] }} [options] - As for `cleanActionUrl`.
 * @returns {null|'empty'|'too_long'|'invalid'|'relative_without_base'|'protocol'|'credentials'|'host'} Reason.
 */
export const actionUrlProblem = (value, options = {}) => {
  if (typeof value !== 'string' || !value.trim()) return 'empty';
  const text = value.trim();
  if (text.length > MAX_URL) return 'too_long';
  if (UNSAFE.test(text)) return 'invalid';
  if (text.startsWith('/') && !text.startsWith('//')) return options.baseUrl ? null : 'relative_without_base';
  const url = /^[a-z][a-z0-9+.-]*:/i.test(text) ? parse(text) : null;
  if (!url || !url.hostname) return 'invalid';
  if (url.username || url.password) return 'credentials';
  if (!protocolAllowed(url, options)) return 'protocol';
  return cleanActionUrl(text, options) ? null : 'host';
};
