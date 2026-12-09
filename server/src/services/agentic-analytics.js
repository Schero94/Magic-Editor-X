'use strict';

const { createLogger } = require('../utils/logger');

/**
 * 2.24 agentic analytics (`agentic.analytics`, off by default): aggregate counters per day and
 * kind, nothing else. No IP address, user agent, cookie, token, user id, URL or content is ever
 * stored; a counter key is `agentic:<YYYY-MM-DD>:<kind>[:<detail>]` where the detail is a known
 * crawler name, an offer id or a campaign id. Counts are buffered in memory and added to the
 * shared counter table (`magic_editor_x_counters`) every 30 seconds and on shutdown, so every
 * process adds its own share; rows expire after `retentionDays`.
 *
 * Kinds (see docs/guides/agentic-web.md):
 * - requests: `manifest_request`, `offer_feed_request`, `sponsored_feed_request`,
 *   `agent_request` (`?mex=agent`), `markdown_request` (`?mex=markdown`), `crawler_request`
 *   (any of these plus Content API reads by a known crawler, detail = crawler name).
 * - front-end reports (2.25, API token only): `crawler_visit` (a page view of the public site by
 *   a known crawler, classified by the front end; detail = crawler name).
 * - clicks (publisher beacon or click route): `offer_click`, `sponsored_click`.
 * - server-side reports (API token only): `conversion`, `payment_completed`.
 * A request is never an impression, and a retrieval is never a purchase.
 */

const KEY_PREFIX = 'agentic:';
const DAY_MS = 86400000;
const FLUSH_MS = 30000;
const MAX_BUFFER_KEYS = 5000;
const PRUNE_EVERY_MS = 3600000;

/** Counter kinds and whether (and which) detail they take. */
const KINDS = Object.freeze({
  manifest_request: null,
  offer_feed_request: null,
  sponsored_feed_request: null,
  agent_request: null,
  markdown_request: null,
  crawler_request: 'crawler',
  crawler_visit: 'crawler',
  offer_click: 'offer',
  sponsored_click: 'campaign',
  conversion: 'target',
  payment_completed: 'target',
});

/** Detail values: crawler names, offer ids, campaign ids (`offer.<id>`/`campaign.<id>` for targets). */
const DETAIL = /^(?:(?:offer|campaign)\.)?[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * UTC calendar day of a time.
 * @param {number} time - Epoch ms.
 * @returns {string} `YYYY-MM-DD`.
 */
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  const logger = createLogger(strapi);
  let buffer = new Map();
  let timer = null;
  let lastPrune = 0;
  let flushing = null;

  /**
   * Analytics settings.
   * @returns {{ enabled: boolean, retentionDays: number, clicks: boolean }} Settings.
   */
  const settings = () => {
    const agentic = strapi.config.get('plugin::magic-editor-x.agentic') || {};
    const analytics = agentic.analytics && typeof agentic.analytics === 'object' ? agentic.analytics : {};
    const days = analytics.retentionDays;
    return {
      enabled: agentic.enabled === true && analytics.enabled === true,
      retentionDays: Number.isInteger(days) && days >= 1 && days <= 730 ? days : 90,
      clicks: analytics.clicks !== false,
    };
  };

  /**
   * Counter key of an event, or '' when the kind or detail is not allowed.
   * @param {string} kind - Kind.
   * @param {string} [detail] - Detail.
   * @param {number} [now] - Time.
   * @returns {string} Key.
   */
  const keyOf = (kind, detail, now = Date.now()) => {
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) return '';
    const base = `${KEY_PREFIX}${dayOf(now)}:${kind}`;
    if (detail === undefined || detail === null || detail === '')
      return KINDS[kind] === 'crawler' ? '' : base;
    if (!KINDS[kind] || typeof detail !== 'string' || !DETAIL.test(detail)) return '';
    return `${base}:${detail}`;
  };

  /**
   * Adds the buffered counts to the store.
   * @returns {Promise<void>}
   */
  const flush = async () => {
    if (flushing) return flushing;
    if (!buffer.size) return undefined;
    const pending = buffer;
    buffer = new Map();
    const { retentionDays } = settings();
    flushing = (async () => {
      const store = strapi.plugin('magic-editor-x').service('store');
      try {
        for (const [key, count] of pending) {
          const day = Date.parse(`${key.slice(KEY_PREFIX.length, KEY_PREFIX.length + 10)}T00:00:00Z`);
          await store.addCount(key, count, day + (retentionDays + 1) * DAY_MS);
        }
        if (Date.now() - lastPrune > PRUNE_EVERY_MS) {
          lastPrune = Date.now();
          await store.pruneCounters();
        }
      } catch (error) {
        // Counts are a best-effort signal; they are dropped, never retried with request data.
        logger.warn('agentic analytics: counters could not be saved', { name: error && error.name });
      }
    })();
    try {
      await flushing;
    } finally {
      flushing = null;
    }
    return undefined;
  };

  /**
   * Counts one event (no-op while analytics is off or the kind/detail is not allowed).
   * @param {string} kind - Kind (see KINDS).
   * @param {string} [detail] - Crawler name, offer id or campaign id.
   * @returns {boolean} Whether it was counted.
   * @sideeffect Starts the flush timer (unref'd).
   */
  const count = (kind, detail) => {
    if (!settings().enabled) return false;
    const key = keyOf(kind, detail);
    if (!key) return false;
    if (!buffer.has(key) && buffer.size >= MAX_BUFFER_KEYS) return false;
    buffer.set(key, (buffer.get(key) || 0) + 1);
    if (!timer) {
      timer = setInterval(() => {
        flush().catch(() => {});
      }, FLUSH_MS);
      if (typeof timer.unref === 'function') timer.unref();
    }
    return true;
  };

  /**
   * Daily counters of the last `days` days (UTC), newest last.
   * @param {{ days?: number, now?: number }} [input] - Range (1 to 366 days, default 30).
   * @returns {Promise<{ enabled: boolean, retentionDays: number, from: string, to: string, days: Array<{ date: string, counts: Record<string, number> }>, totals: Record<string, number>, crawlers: Record<string, number>, crawlerVisits: Record<string, number>, offers: Record<string, Record<string, number>>, campaigns: Record<string, Record<string, number>> }>} Summary.
   *   `crawlers`: Strapi requests by crawler; `crawlerVisits`: site page views reported by the
   *   front end (2.25).
   */
  const summary = async ({ days = 30, now = Date.now() } = {}) => {
    const span = Number.isInteger(days) && days >= 1 && days <= 366 ? days : 30;
    const current = settings();
    await flush();
    const from = dayOf(now - (span - 1) * DAY_MS);
    const to = dayOf(now);
    const rows = await strapi
      .plugin('magic-editor-x')
      .service('store')
      .countersBetween(`${KEY_PREFIX}${from}`, `${KEY_PREFIX}${to}~`);
    const byDay = new Map();
    const totals = {};
    const crawlers = {};
    const crawlerVisits = {};
    const offers = {};
    const campaigns = {};
    const bump = (map, id, kind, n) => {
      map[id] = map[id] || {};
      map[id][kind] = (map[id][kind] || 0) + n;
    };
    for (const { key, count: n } of rows) {
      const [, date, kind, detail] = key.split(':');
      if (!Object.prototype.hasOwnProperty.call(KINDS, kind) || !n) continue;
      const counts = byDay.get(date) || {};
      counts[kind] = (counts[kind] || 0) + n;
      byDay.set(date, counts);
      totals[kind] = (totals[kind] || 0) + n;
      if (!detail) continue;
      if (kind === 'crawler_request') crawlers[detail] = (crawlers[detail] || 0) + n;
      else if (kind === 'crawler_visit') crawlerVisits[detail] = (crawlerVisits[detail] || 0) + n;
      else if (kind === 'offer_click') bump(offers, detail, kind, n);
      else if (kind === 'sponsored_click') bump(campaigns, detail, kind, n);
      else if (detail.startsWith('offer.')) bump(offers, detail.slice(6), kind, n);
      else if (detail.startsWith('campaign.')) bump(campaigns, detail.slice(9), kind, n);
    }
    return {
      enabled: current.enabled,
      retentionDays: current.retentionDays,
      from,
      to,
      days: [...byDay.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, counts]) => ({ date, counts })),
      totals,
      crawlers,
      crawlerVisits,
      offers,
      campaigns,
    };
  };

  /**
   * Stops the timer and saves what is buffered (destroy).
   * @returns {Promise<void>}
   */
  const stop = async () => {
    if (timer) clearInterval(timer);
    timer = null;
    await flush();
  };

  return { settings, count, flush, summary, stop, keyOf, KINDS };
};
