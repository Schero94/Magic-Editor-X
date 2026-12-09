/**
 * Settings > Magic Editor X > AI & Agentic Web > Analytics (2.26): turns the answer of
 * `GET /magic-editor-x/agentic/analytics?days=` (aggregate counters per UTC day and kind) into
 * what the tab shows. No React, so `node --test` covers it.
 */

/** Periods the tab offers, in days. */
export const PERIODS = Object.freeze([7, 30, 90]);

/** Request kinds (one per public request; `crawler_request` is a detail of these, never added). */
export const REQUEST_KINDS = Object.freeze([
  'agent_request',
  'markdown_request',
  'manifest_request',
  'offer_feed_request',
  'sponsored_feed_request',
]);

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Sum of some kinds of a counts object.
 * @param {Record<string, number>|undefined} counts - Counts by kind.
 * @param {string[]} kinds - Kinds.
 * @returns {number} Sum.
 */
export const sumOf = (counts, kinds) =>
  kinds.reduce((sum, kind) => sum + (counts && Number.isFinite(counts[kind]) ? counts[kind] : 0), 0);

/**
 * Every day of the period, oldest first, with its requests, clicks and conversions (days
 * without counters are 0; the server lists only days that have counters).
 * @param {{ from: string, to: string, days: Array<{ date: string, counts: Record<string, number> }> }} summary - Summary.
 * @returns {Array<{ date: string, requests: number, clicks: number, conversions: number }>} Days.
 */
export const dailySeries = (summary) => {
  const byDate = new Map((summary.days || []).map((day) => [day.date, day.counts]));
  const out = [];
  const start = Date.parse(`${summary.from}T00:00:00Z`);
  const end = Date.parse(`${summary.to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return out;
  for (let time = start; time <= end && out.length < 400; time += DAY_MS) {
    const date = new Date(time).toISOString().slice(0, 10);
    const counts = byDate.get(date);
    out.push({
      date,
      requests: sumOf(counts, REQUEST_KINDS),
      clicks: sumOf(counts, ['offer_click', 'sponsored_click']),
      conversions: sumOf(counts, ['conversion', 'payment_completed']),
    });
  }
  return out;
};

/**
 * Totals of the period for the summary tiles.
 * @param {{ totals: Record<string, number> }} summary - Summary.
 * @returns {{ agent: number, markdown: number, manifest: number, feeds: number, clicks: number, conversions: number, crawlerVisits: number }} Totals.
 */
export const totalsOf = (summary) => {
  const totals = summary.totals || {};
  return {
    agent: sumOf(totals, ['agent_request']),
    markdown: sumOf(totals, ['markdown_request']),
    manifest: sumOf(totals, ['manifest_request']),
    feeds: sumOf(totals, ['offer_feed_request', 'sponsored_feed_request']),
    clicks: sumOf(totals, ['offer_click', 'sponsored_click']),
    conversions: sumOf(totals, ['conversion', 'payment_completed']),
    crawlerVisits: sumOf(totals, ['crawler_visit']),
  };
};

/**
 * Crawlers by requests to the API (identified by `User-Agent`) and page views your front end
 * reported, most active first.
 * @param {{ crawlers: Record<string, number>, crawlerVisits: Record<string, number> }} summary - Summary.
 * @returns {Array<{ name: string, requests: number, visits: number }>} Rows.
 */
export const crawlerRows = (summary) => {
  const requests = summary.crawlers || {};
  const visits = summary.crawlerVisits || {};
  return [...new Set([...Object.keys(requests), ...Object.keys(visits)])]
    .map((name) => ({ name, requests: requests[name] || 0, visits: visits[name] || 0 }))
    .sort((a, b) => b.requests + b.visits - (a.requests + a.visits) || a.name.localeCompare(b.name));
};

/**
 * Offers or campaigns with their clicks and conversions, most clicked first.
 * @param {Record<string, Record<string, number>>} map - `offers` or `campaigns` of the summary.
 * @returns {Array<{ id: string, clicks: number, conversions: number, payments: number }>} Rows.
 */
export const targetRows = (map) =>
  Object.entries(map || {})
    .map(([id, counts]) => ({
      id,
      clicks: sumOf(counts, ['offer_click', 'sponsored_click']),
      conversions: sumOf(counts, ['conversion']),
      payments: sumOf(counts, ['payment_completed']),
    }))
    .sort((a, b) => b.clicks - a.clicks || b.conversions - a.conversions || a.id.localeCompare(b.id));

/**
 * Whether the period has no counter at all.
 * @param {{ totals: Record<string, number> }} summary - Summary.
 * @returns {boolean} Empty.
 */
export const isEmptySummary = (summary) =>
  !summary || Object.values(summary.totals || {}).every((value) => !value);
