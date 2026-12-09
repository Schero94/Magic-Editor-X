'use strict';

const { createLogger } = require('../utils/logger');
const { publicCanFind } = require('../utils/public-access');
const {
  indexNowSettings,
  indexNowUrl,
  indexNowPayload,
  INDEXNOW_MAX_URLS,
} = require('../../../shared/agentic/index-now.mjs');

/**
 * 2.25 IndexNow (`agentic.indexNow`, off by default): tells the IndexNow search engines that a
 * public page changed when an entry with a Magic Editor X field is published, unpublished,
 * deleted or (without Draft & Publish) saved. The only outgoing request of the agentic layer.
 *
 * - Only content types the users-permissions Public role can `find` (utils/public-access.js, the
 *   rule of the sponsored feed): checked when a change is collected and again right before the
 *   request. `contentTypes` narrows that set and never widens it; a failed lookup submits nothing.
 * - Fixed endpoint: one of `INDEXNOW_ENDPOINTS` (default `https://api.indexnow.org/indexnow`);
 *   no other host is ever contacted, redirects are not followed.
 * - Only `https:` URLs of the public site's host (`agentic.publicUrl`), built from the entry's
 *   page pattern (`links.urlPattern`, else `paywall.continueUrl`) and below the key file.
 * - URLs are collected for 2 seconds and sent in one POST (at most 10,000), one request at a time,
 *   with a time limit. A failed request is never retried; after 429 nothing is sent until the
 *   endpoint's `Retry-After` (1 minute to 24 hours, default 10 minutes) has passed.
 * - Logs carry the HTTP status and the number of URLs only: never the key or a URL.
 * - Publishing never waits for the request and never fails because of it.
 *
 * A submission guarantees neither crawling nor indexing, and no AI assistant is notified.
 */

/** Time URLs are collected before one request. */
const DELAY_MS = 2000;
/** Pause after 429 without a usable `Retry-After`, and its bounds. */
const DEFAULT_PAUSE_MS = 10 * 60 * 1000;
const MIN_PAUSE_MS = 60 * 1000;
const MAX_PAUSE_MS = 24 * 60 * 60 * 1000;

/**
 * Pause requested by a 429 answer (`Retry-After` in seconds or as an HTTP date).
 * @param {{ headers?: { get?: (name: string) => string|null } }} response - Response.
 * @param {number} now - Current time.
 * @returns {number} Milliseconds.
 */
const pauseOf = (response, now) => {
  const value =
    response && response.headers && typeof response.headers.get === 'function'
      ? response.headers.get('retry-after')
      : null;
  let ms = DEFAULT_PAUSE_MS;
  if (typeof value === 'string' && /^\d{1,9}$/.test(value.trim())) ms = Number(value.trim()) * 1000;
  else if (typeof value === 'string' && value.trim()) {
    const date = Date.parse(value);
    if (Number.isFinite(date)) ms = date - now;
  }
  return Math.min(MAX_PAUSE_MS, Math.max(MIN_PAUSE_MS, ms));
};

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  const logger = createLogger(strapi);
  /** Waiting URLs and the content type each came from. */
  let pending = new Map();
  let timer = null;
  let sending = null;
  let pausedUntil = 0;

  /**
   * Current settings (`indexNowSettings`) plus the page pattern; `enabled` is false with the
   * problem `url_pattern` while no page pattern is configured.
   * @returns {ReturnType<typeof indexNowSettings> & { pattern: string }} Settings.
   */
  const settings = () => {
    const current = indexNowSettings(strapi.config.get('plugin::magic-editor-x.agentic'));
    const pattern = strapi.plugin('magic-editor-x').service('agentic').pagePattern();
    if (current.enabled && !pattern)
      return { ...current, enabled: false, problem: 'url_pattern', pattern: '' };
    return { ...current, pattern: pattern || '' };
  };

  /**
   * Whether changes of a content type may be submitted: an `api::` type, listed in
   * `contentTypes` when that list is set, and readable by the Public role.
   * @param {string} uid - Content type.
   * @param {ReturnType<typeof settings>} [current] - Settings.
   * @returns {Promise<boolean>} Result (false when the lookup fails).
   */
  const allows = async (uid, current = settings()) => {
    if (!current.enabled || typeof uid !== 'string' || !uid.startsWith('api::')) return false;
    if (current.contentTypes.length && !current.contentTypes.includes(uid)) return false;
    return publicCanFind(strapi, uid);
  };

  /**
   * Public page URLs of entries that may be submitted.
   * @param {string} uid - Content type.
   * @param {Array<{ documentId?: unknown, locale?: unknown }>} rows - Entries (with their `uid` attribute).
   * @param {ReturnType<typeof settings>} [current] - Settings.
   * @returns {string[]} URLs (unique).
   */
  const pageUrls = (uid, rows, current = settings()) => {
    if (!current.enabled || !Array.isArray(rows)) return [];
    const paywall = strapi.plugin('magic-editor-x').service('paywall');
    const urls = new Set();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || typeof row.documentId !== 'string') continue;
      const url = indexNowUrl(
        paywall.continueUrlOf(current.pattern, {
          uid,
          documentId: row.documentId,
          locale: typeof row.locale === 'string' ? row.locale : null,
          attributes: row,
        }),
        current
      );
      if (url) urls.add(url);
    }
    return [...urls];
  };

  /**
   * Schedules the next request.
   * @param {number} delay - Milliseconds.
   */
  const schedule = (delay) => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush().catch(() => {});
    }, delay);
    if (typeof timer.unref === 'function') timer.unref();
  };

  /**
   * Sends one batch.
   * @param {ReturnType<typeof settings>} current - Settings.
   * @param {string[]} urls - Checked URLs.
   * @returns {Promise<{ sent: number, status?: number }>} Result.
   */
  const submit = async (current, urls) => {
    const send = typeof strapi.fetch === 'function' ? strapi.fetch : globalThis.fetch;
    try {
      const response = await send(current.endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify(indexNowPayload(current, urls)),
        redirect: 'error',
        signal: AbortSignal.timeout(current.timeoutMs),
      });
      if (response && response.body && typeof response.body.cancel === 'function')
        await response.body.cancel().catch(() => {});
      const status = response && Number.isInteger(response.status) ? response.status : 0;
      if (status === 200 || status === 202) {
        logger.debug('IndexNow: URLs submitted', { status, urls: urls.length });
        return { sent: urls.length, status };
      }
      if (status === 429) pausedUntil = Date.now() + pauseOf(response, Date.now());
      // 400 bad request, 403 key not valid (key file missing), 422 URLs not of the host, 429.
      logger.warn('IndexNow: the endpoint refused the submission', { status, urls: urls.length });
      return { sent: 0, status };
    } catch (error) {
      logger.warn('IndexNow: the submission failed', { name: error && error.name });
      return { sent: 0 };
    }
  };

  /**
   * Sends the collected URLs now (one request; nothing while paused after 429).
   * @returns {Promise<{ sent: number, status?: number, paused?: boolean }>} Result.
   * @sideeffect One POST to the configured IndexNow endpoint.
   */
  const flush = async () => {
    if (sending) return sending;
    if (timer) clearTimeout(timer);
    timer = null;
    if (!pending.size) return { sent: 0 };
    const current = settings();
    if (!current.enabled) {
      pending = new Map();
      return { sent: 0 };
    }
    const now = Date.now();
    if (now < pausedUntil) {
      schedule(pausedUntil - now);
      return { sent: 0, paused: true };
    }
    const waiting = pending;
    pending = new Map();
    sending = (async () => {
      // Checked again: the settings or the Public role may have changed since the URLs were collected.
      const allowed = new Map();
      for (const uid of new Set(waiting.values())) allowed.set(uid, await allows(uid, current));
      const urls = [...waiting]
        .filter(([, uid]) => allowed.get(uid) === true)
        .map(([url]) => indexNowUrl(url, current))
        .filter(Boolean);
      if (!urls.length) return { sent: 0 };
      return submit(current, urls.slice(0, INDEXNOW_MAX_URLS));
    })();
    try {
      return await sending;
    } finally {
      sending = null;
    }
  };

  /**
   * Collects page URLs of one content type for the next request (no-op while IndexNow is off or
   * without a content type). URLs that are not https, not on the site's host or outside the key
   * file's directory are left out; past 10,000 waiting URLs new ones are dropped. Whether the type
   * may be submitted (`allows`) is checked before the request.
   * @param {string[]} urls - Absolute URLs or site-relative paths.
   * @param {string} uid - Content type the pages belong to.
   * @returns {number} URLs added.
   * @sideeffect Starts the 2-second timer (unref'd).
   */
  const queue = (urls, uid) => {
    const current = settings();
    if (!current.enabled || !Array.isArray(urls) || typeof uid !== 'string' || !uid) return 0;
    let added = 0;
    for (const value of urls) {
      const url = indexNowUrl(value, current);
      if (!url || pending.has(url) || pending.size >= INDEXNOW_MAX_URLS) continue;
      pending.set(url, uid);
      added += 1;
    }
    if (pending.size) schedule(Math.max(DELAY_MS, pausedUntil - Date.now()));
    return added;
  };

  /**
   * Sends what is waiting and stops the timer (destroy). Waits at most the request time limit.
   * @returns {Promise<void>}
   */
  const stop = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (sending) await sending.catch(() => {});
    if (pending.size && Date.now() >= pausedUntil) await flush().catch(() => {});
    pending = new Map();
  };

  return { settings, allows, pageUrls, queue, flush, stop };
};
