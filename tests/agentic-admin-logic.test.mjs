// 2.26 Settings > AI & Agentic Web, the logic without React: feature states from the status
// answer, the config snippets, and the analytics series (every day of the period, requests without
// the crawler detail counted twice, crawlers and targets sorted). Synthetic data.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEATURE_GUIDES,
  FEATURE_IDS,
  FEATURE_SNIPPETS,
  featureState,
  overviewOf,
} from '../admin/src/pages/AgenticPage/features.mjs';
import {
  crawlerRows,
  dailySeries,
  isEmptySummary,
  targetRows,
  totalsOf,
} from '../admin/src/pages/AgenticPage/analytics.mjs';

const base = {
  agentic: { enabled: false },
  manifest: { requested: false },
  feeds: { offers: { requested: false }, sponsored: { requested: false } },
  analytics: { requested: false },
  indexNow: { requested: false },
  paywall: { fields: 0 },
  api: { noindex: false },
  problems: [],
};

test('features: off until requested, attention with a problem, on without', () => {
  assert.deepEqual(featureState(base, 'agentic'), { state: 'off', problems: [] });
  const status = {
    ...base,
    agentic: { enabled: true },
    indexNow: { requested: true },
    api: { noindex: true },
    problems: [{ feature: 'indexNow', code: 'key' }],
  };
  assert.deepEqual(featureState(status, 'agentic'), { state: 'on', problems: [] });
  assert.deepEqual(featureState(status, 'indexNow'), { state: 'attention', problems: ['key'] });
  assert.deepEqual(featureState(status, 'noindex'), { state: 'on', problems: [] });
  assert.deepEqual(overviewOf(status), { on: 3, attention: ['indexNow'] });
  assert.deepEqual(overviewOf(base), { on: 0, attention: [] });
});

test('features: every feature has a guide and a config/plugins.js snippet without secrets', () => {
  for (const id of FEATURE_IDS) {
    assert.match(
      FEATURE_GUIDES[id],
      /^https:\/\/github\.com\/Schero94\/Magic-Editor-X\/blob\/main\/docs\/guides\//
    );
    assert.ok(FEATURE_SNIPPETS[id].startsWith('// config/plugins.js\nmodule.exports'), id);
    assert.ok(FEATURE_SNIPPETS[id].endsWith('});'), id);
  }
  // Keys and site URLs come from the environment, never a literal.
  assert.ok(FEATURE_SNIPPETS.indexNow.includes("key: env('INDEXNOW_KEY')"));
  assert.ok(FEATURE_SNIPPETS.agentic.includes("publicUrl: env('PUBLIC_SITE_URL')"));
});

const summary = {
  enabled: true,
  from: '2026-12-01',
  to: '2026-12-05',
  days: [
    { date: '2026-12-02', counts: { agent_request: 2, crawler_request: 2, offer_click: 1 } },
    { date: '2026-12-05', counts: { markdown_request: 1, manifest_request: 1, payment_completed: 1 } },
  ],
  totals: {
    agent_request: 2,
    crawler_request: 2,
    markdown_request: 1,
    manifest_request: 1,
    offer_click: 1,
    payment_completed: 1,
  },
  crawlers: { gptbot: 2 },
  crawlerVisits: { claudebot: 3, gptbot: 1 },
  offers: { 'monthly-pass': { offer_click: 1, payment_completed: 1 }, 'day-pass': { offer_click: 4 } },
  campaigns: {},
};

test('analytics: every day of the period, crawler requests not counted twice', () => {
  assert.deepEqual(dailySeries(summary), [
    { date: '2026-12-01', requests: 0, clicks: 0, conversions: 0 },
    { date: '2026-12-02', requests: 2, clicks: 1, conversions: 0 },
    { date: '2026-12-03', requests: 0, clicks: 0, conversions: 0 },
    { date: '2026-12-04', requests: 0, clicks: 0, conversions: 0 },
    { date: '2026-12-05', requests: 2, clicks: 0, conversions: 1 },
  ]);
  assert.deepEqual(dailySeries({ ...summary, from: 'x' }), []);
  assert.deepEqual(totalsOf(summary), {
    agent: 2,
    markdown: 1,
    manifest: 1,
    feeds: 0,
    clicks: 1,
    conversions: 1,
    crawlerVisits: 0,
  });
});

test('analytics: crawlers and targets, most active first', () => {
  assert.deepEqual(crawlerRows(summary), [
    { name: 'claudebot', requests: 0, visits: 3 },
    { name: 'gptbot', requests: 2, visits: 1 },
  ]);
  assert.deepEqual(targetRows(summary.offers), [
    { id: 'day-pass', clicks: 4, conversions: 0, payments: 0 },
    { id: 'monthly-pass', clicks: 1, conversions: 0, payments: 1 },
  ]);
  assert.equal(isEmptySummary(summary), false);
  assert.equal(isEmptySummary({ totals: {} }), true);
});
