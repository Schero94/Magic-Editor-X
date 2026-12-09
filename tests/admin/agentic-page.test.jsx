/**
 * 2.26 Settings > Magic Editor X > AI & Agentic Web in React StrictMode with the real Strapi admin
 * providers: the overview of the config-only agentic features (state, what is missing, snippet),
 * the analytics tab behind `analytics.read` (totals, indicative crawlers, offers, empty state)
 * and the robots.txt helper (generator with inline validation; nothing is saved). Synthetic data.
 */
import './editor-layout.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { checkStrictEntry, network, permission } from './harness/index.jsx';
import { ALL, waitFor } from './fixtures.mjs';
import AgenticPage from '../../admin/src/pages/AgenticPage';

const PATH = '/settings/magic-editor-x/agentic';
const text = () => document.body.textContent;
const tabs = () => [...document.querySelectorAll('[role="tab"]')].map((el) => el.textContent.trim());

/**
 * A status answer of `GET /agentic/status` (no secrets: counts and switches only).
 * @param {object} [overrides] - Top-level overrides.
 * @returns {object} Status.
 */
const statusDto = (overrides = {}) => ({
  agentic: {
    enabled: true,
    publicUrl: 'https://www.example.test',
    publicUrlInvalid: false,
    allowHttpLocalhost: false,
    actionHosts: [],
    publisher: { name: 'Example Publishing', url: 'https://www.example.test/' },
    schemaType: 'Article',
    pagePattern: '/articles/{slug}',
  },
  manifest: { requested: true, enabled: true, llmsTxt: true, sitemap: true },
  feeds: {
    offers: { requested: false, enabled: false },
    sponsored: { requested: false, enabled: false, sources: [] },
    pageSize: 20,
    maxAge: 300,
    rateLimit: { max: 60, windowSeconds: 60 },
  },
  analytics: { requested: true, enabled: true, retentionDays: 90, clicks: true },
  indexNow: {
    requested: true,
    enabled: false,
    problem: 'key',
    keySet: false,
    endpoint: 'https://api.indexnow.org/indexnow',
    contentTypes: [],
  },
  paywall: {
    fields: 1,
    roles: 1,
    apiTokens: 0,
    customCheck: false,
    continueUrl: '/articles/{slug}',
    continueLabel: 'Continue reading',
    marker: '…',
    offers: [{ id: 'monthly-pass', title: 'Monthly pass', state: 'active' }],
  },
  api: { noindex: false },
  fields: { total: 2, paywall: 1, paywallOffer: 0, agenticOff: 0, actionsOff: 0 },
  problems: [{ feature: 'indexNow', code: 'key' }],
  ...overrides,
});

/**
 * An analytics answer with counters on two days.
 * @param {object} [overrides] - Overrides.
 * @returns {object} Summary.
 */
const analyticsDto = (overrides = {}) => ({
  enabled: true,
  retentionDays: 90,
  from: '2026-11-10',
  to: '2026-12-09',
  days: [
    { date: '2026-12-01', counts: { agent_request: 3, offer_click: 1 } },
    { date: '2026-12-08', counts: { agent_request: 5, markdown_request: 2, conversion: 1 } },
  ],
  totals: { agent_request: 8, markdown_request: 2, offer_click: 1, conversion: 1, crawler_request: 4 },
  crawlers: { gptbot: 3, claudebot: 1 },
  crawlerVisits: { gptbot: 2 },
  offers: { 'monthly-pass': { offer_click: 1, conversion: 1 } },
  campaigns: {},
  ...overrides,
});

/**
 * Clicks a Radix trigger (tabs activate on mousedown).
 * @param {Element} element - Trigger.
 */
const press = async (element) => {
  await act(async () => {
    element.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
  });
};

const tab = (label) =>
  [...document.querySelectorAll('[role="tab"]')].find((el) => el.textContent.includes(label));

test('AI & Agentic Web: overview lists every feature with its state and what is missing', async () => {
  network.on('GET', '/magic-editor-x/agentic/status', { data: statusDto() });
  await checkStrictEntry(<AgenticPage />, {
    path: PATH,
    permissions: ALL,
    whileMounted: async () => {
      await waitFor(() => text().includes('1 feature needs attention'), 'the summary');
      assert.deepEqual(tabs(), ['Overview', 'Analytics', 'robots.txt']);
      assert.ok(text().includes('Open IndexNow below to see what is missing.'));
      for (const id of [
        'agentic',
        'manifest',
        'offers',
        'sponsored',
        'analytics',
        'indexNow',
        'paywall',
        'noindex',
      ])
        assert.ok(document.querySelector(`[data-testid="mex-agentic-feature-${id}"]`), id);
      const item = document.querySelector('[data-testid="mex-agentic-feature-indexNow"]');
      assert.ok(item.textContent.includes('Check setup'), 'IndexNow needs attention');
      assert.ok(
        document.querySelector('[data-testid="mex-agentic-feature-agentic"]').textContent.includes('On')
      );
      assert.ok(
        document.querySelector('[data-testid="mex-agentic-feature-offers"]').textContent.includes('Off')
      );
      // Collapsed until opened: details and snippets do not overwhelm the page.
      assert.equal(document.querySelector('[data-testid="mex-agentic-snippet-indexNow"]'), null);
      const trigger = item.querySelector('button[aria-expanded]');
      await act(async () => {
        trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });
      await waitFor(
        () => document.querySelector('[data-testid="mex-agentic-snippet-indexNow"]'),
        'the opened IndexNow item'
      );
      assert.ok(item.textContent.includes('Set agentic.indexNow.key'));
      assert.ok(item.textContent.includes('The key itself is never shown here.'));
      const snippet = document.querySelector('[data-testid="mex-agentic-snippet-indexNow"]').textContent;
      assert.ok(
        snippet.includes("key: env('INDEXNOW_KEY')"),
        'the snippet reads the key from the environment'
      );
      assert.equal(document.querySelectorAll('button').length > 0, true);
    },
  });
});

test('AI & Agentic Web: analytics only with analytics.read; totals, indicative crawlers, offers', async () => {
  network.on('GET', '/magic-editor-x/agentic/analytics', (call) => ({
    data: analyticsDto(call.path.includes('days=7') ? { totals: { agent_request: 1 } } : {}),
  }));
  await checkStrictEntry(<AgenticPage />, {
    path: PATH,
    permissions: [permission('plugin::magic-editor-x.analytics.read')],
    whileMounted: async () => {
      await waitFor(() => document.querySelector('[data-testid="mex-analytics"]'), 'the analytics');
      assert.deepEqual(tabs(), ['Analytics'], 'no settings.read: no overview, no robots.txt helper');
      assert.equal(
        network.calls.some((call) => call.pathname === '/magic-editor-x/agentic/status'),
        false,
        'the status needs settings.read'
      );
      assert.ok(document.querySelector('[data-testid="mex-analytics-agent"]').textContent.includes('8'));
      assert.ok(text().includes('a user agent can be faked'));
      const crawlers = document.querySelector('[data-testid="mex-analytics-crawlers"]').textContent;
      assert.ok(crawlers.includes('gptbot') && crawlers.includes('claudebot'));
      assert.ok(
        document.querySelector('[data-testid="mex-analytics-offers"]').textContent.includes('monthly-pass')
      );
      const chart = document.querySelector('[data-testid="mex-analytics-chart"]');
      assert.equal(chart.getAttribute('role'), 'img');
      assert.ok(chart.getAttribute('aria-label').includes('Highest: 7'));
      assert.equal(chart.children.length, 30, 'one bar per day of the period');
    },
  });
});

test('AI & Agentic Web: analytics off shows how to turn it on', async () => {
  network.on('GET', '/magic-editor-x/agentic/status', { data: statusDto() });
  network.on('GET', '/magic-editor-x/agentic/analytics', {
    data: analyticsDto({ enabled: false, days: [], totals: {}, crawlers: {}, crawlerVisits: {}, offers: {} }),
  });
  await checkStrictEntry(<AgenticPage />, {
    path: PATH,
    permissions: ALL,
    whileMounted: async () => {
      await waitFor(() => tab('Analytics'), 'the tabs');
      await press(tab('Analytics'));
      await waitFor(() => text().includes('Analytics is off.'), 'the empty state');
      assert.ok(
        document.querySelector('[data-testid="mex-analytics-snippet"]').textContent.includes('analytics: {')
      );
    },
  });
});

test('AI & Agentic Web: robots.txt helper builds the file and validates the sitemap inline', async () => {
  network.on('GET', '/magic-editor-x/agentic/status', { data: statusDto() });
  await checkStrictEntry(<AgenticPage />, {
    path: PATH,
    permissions: ALL,
    whileMounted: async () => {
      await waitFor(() => tab('robots.txt'), 'the tabs');
      await press(tab('robots.txt'));
      await waitFor(() => document.querySelector('[data-testid="mex-robots-output"]'), 'the helper');
      const output = () => document.querySelector('[data-testid="mex-robots-output"]').textContent;
      assert.ok(output().includes('User-agent: CCBot\nDisallow: /'), 'training blocked by default');
      assert.ok(output().includes('User-agent: OAI-SearchBot'));
      const input = document.querySelector('[data-testid="mex-robots-sitemap"]');
      const type = async (value) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
        await act(async () => {
          setter.call(input, value);
          input.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
      };
      await type('ftp://files.example.test/sitemap.xml');
      await waitFor(() => text().includes('Use an https URL.'), 'the inline error');
      assert.equal(input.getAttribute('aria-invalid'), 'true');
      assert.equal(output().includes('Sitemap:'), false);
      // A path is resolved with agentic.publicUrl.
      await type('/sitemap.xml');
      await waitFor(() => output().includes('Sitemap: https://www.example.test/sitemap.xml'), 'the line');
      assert.equal(text().includes('Use an https URL.'), false);
      assert.equal(
        network.calls.some((call) => call.method !== 'GET' && call.fromPlugin),
        false,
        'nothing is saved'
      );
    },
  });
});

test('AI & Agentic Web: without settings.read and analytics.read the page says so', async () => {
  await checkStrictEntry(<AgenticPage />, {
    path: PATH,
    permissions: [permission('plugin::magic-editor-x.access')],
    whileMounted: async () => {
      await waitFor(() => text().includes("You don't have the permissions"), 'the notice');
      assert.equal(
        network.calls.some((call) => call.pathname.startsWith('/magic-editor-x/agentic')),
        false
      );
    },
  });
});
