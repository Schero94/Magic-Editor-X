'use strict';

const { createHash } = require('node:crypto');
const { buildManifest } = require('../../../shared/agentic/discovery.mjs');
const { renderAgentic, urlRulesOf } = require('../../../shared/agentic/document.mjs');
const { publicOffer, agenticOffer } = require('../../../shared/agentic/offers.mjs');
const { MAW_VERSION, MAW_NAME, MAW_SPEC_URL } = require('../../../shared/agentic/constants.mjs');
const { teaserValue, paywallFallbackOf } = require('../../../shared/paywall.mjs');
const { isEditorAttribute } = require('../utils/editor-fields');

/**
 * 2.24 public agentic feeds and the site manifest (`agentic.manifest`, `agentic.feeds`).
 *
 * Everything here is the anonymous view: offers are the available `paywall.offers`; sponsored
 * items come from published entries of the configured content types whose `find` is granted to
 * the users-permissions Public role, read from top-level Magic Editor X fields that are not
 * private and not opted out (`agentic: 'off'`), always cut at the paywall (as an anonymous reader
 * sees them) and mapped by the shared MAW renderer, which keeps only active campaigns and never
 * carries budgets, targeting or billing. Nothing is logged with content, nothing is fetched.
 *
 * Results are cached in this process for `agentic.feeds.maxAge` seconds (at least 30).
 */

const PLUGIN = 'plugin::magic-editor-x';
const ROUTE_BASE = '/magic-editor-x/agentic';
/** Most pages a client may ask for. */
const MAX_PAGE = 1000;
/** Most sponsored items kept per scan (all sources together). */
const MAX_ITEMS = 2000;
const SPONSORED_DISCLOSURE = 'Every item is a paid placement (advertising).';
const OFFER_DISCLOSURE = 'Offers of this site; prices and terms as shown on the linked pages.';

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  const cache = new Map();

  /**
   * Feed and manifest settings with defaults and bounds applied.
   * @returns {{ agentic: object, manifest: object, offersOn: boolean, sponsoredOn: boolean, sources: string[], scanLimit: number, pageSize: number, maxAge: number, rateLimit: { max: number, windowMs: number } }} Settings.
   */
  const settings = () => {
    const agentic = strapi.config.get(`${PLUGIN}.agentic`) || {};
    const on = agentic.enabled === true;
    const manifest = isPlainObject(agentic.manifest) ? agentic.manifest : {};
    const feeds = isPlainObject(agentic.feeds) ? agentic.feeds : {};
    const sponsored = isPlainObject(feeds.sponsored) ? feeds.sponsored : {};
    const int = (value, min, max, fallback) =>
      Number.isInteger(value) && value >= min && value <= max ? value : fallback;
    const rate = isPlainObject(feeds.rateLimit) ? feeds.rateLimit : {};
    const sources = (Array.isArray(sponsored.sources) ? sponsored.sources : [])
      .map((source) => (isPlainObject(source) && typeof source.uid === 'string' ? source.uid : ''))
      .filter((uid) => /^api::[a-z0-9-]+\.[a-z0-9-]+$/.test(uid))
      .slice(0, 10);
    return {
      agentic,
      manifest: { ...manifest, enabled: on && manifest.enabled === true },
      offersOn: on && isPlainObject(feeds.offers) && feeds.offers.enabled === true,
      sponsoredOn: on && sponsored.enabled === true,
      sources: [...new Set(sources)],
      scanLimit: int(sponsored.scanLimit, 1, 500, 200),
      pageSize: int(feeds.pageSize, 1, 100, 20),
      maxAge: int(feeds.maxAge, 0, 86400, 300),
      rateLimit: { max: int(rate.max, 1, 10000, 60), windowMs: int(rate.windowSeconds, 1, 3600, 60) * 1000 },
    };
  };

  /**
   * Absolute URL of one of the plugin's public routes (`server.absoluteUrl` + REST prefix), or ''.
   * @param {string} path - Route path below `/agentic`.
   * @returns {string} URL.
   */
  const routeUrl = (path) => {
    const origin = String(strapi.config.get('server.absoluteUrl', '') || '').replace(/\/+$/, '');
    const prefix = String(strapi.config.get('api.rest.prefix', '/api') || '/api').replace(/\/+$/, '');
    return origin ? `${origin}${prefix}${ROUTE_BASE}${path}` : '';
  };

  /**
   * Memoises a value for `maxAge` seconds (at least 30) in this process.
   * @template T
   * @param {string} key - Cache key.
   * @param {number} maxAge - Seconds.
   * @param {() => Promise<T>} build - Builder.
   * @returns {Promise<T>} Value.
   */
  const cached = async (key, maxAge, build) => {
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) return hit.value;
    const value = await build();
    cache.set(key, { value, expiresAt: now + Math.max(30, maxAge) * 1000 });
    return value;
  };

  /**
   * The site manifest, or null when it is off or `agentic.publicUrl` is missing.
   * @returns {object|null} Manifest.
   */
  const manifest = () => {
    const current = settings();
    if (!current.manifest.enabled) return null;
    const base = strapi.plugin('magic-editor-x').service('agentic').settings();
    const m = current.manifest;
    const policies = isPlainObject(m.policies) ? m.policies : {};
    return buildManifest({
      site: { url: base.baseUrl, name: typeof m.siteName === 'string' ? m.siteName : '' },
      ...(base.publisher ? { publisher: base.publisher } : {}),
      markdown: m.markdown,
      agent: m.agent,
      llmsTxt: m.llmsTxt,
      sitemap: m.sitemap,
      feeds: {
        ...(current.offersOn ? { offers: routeUrl('/feeds/offers') } : {}),
        ...(current.sponsoredOn ? { sponsored: routeUrl('/feeds/sponsored') } : {}),
      },
      policies: {
        advertising: policies.advertising,
        contact: policies.contact,
        terms: policies.terms,
      },
      disclosure: typeof m.disclosure === 'string' ? m.disclosure : '',
      allowHttpLocalhost: base.allowHttpLocalhost,
    });
  };

  /**
   * One page of a list.
   * @param {Array<object>} items - All items.
   * @param {number} page - Page number (1-based).
   * @param {number} size - Page size.
   * @returns {{ items: Array<object>, page: { number: number, size: number, total: number, pages: number } }} Page.
   */
  const pageOf = (items, page, size) => {
    const total = items.length;
    const pages = Math.max(1, Math.ceil(total / size));
    const number = Math.min(Math.max(1, page), MAX_PAGE);
    return {
      items: items.slice((number - 1) * size, number * size),
      page: { number, size, total, pages },
    };
  };

  /**
   * Feed document.
   * @param {'offerFeed'|'sponsoredFeed'} type - Feed type.
   * @param {string} disclosure - Disclosure line.
   * @param {ReturnType<typeof pageOf>} paged - Page.
   * @returns {object} Feed.
   */
  const feedOf = (type, disclosure, paged) => ({
    schemaVersion: MAW_VERSION,
    type,
    spec: { name: MAW_NAME, url: MAW_SPEC_URL, status: 'experimental' },
    generatedAt: new Date().toISOString(),
    disclosure,
    page: paged.page,
    items: paged.items,
  });

  /**
   * Available paywall offers in their MAW form (anything scheduled, expired or unavailable is
   * left out; `publicOffer` keeps only public fields).
   * @returns {Array<object>} Offers.
   */
  const offerItems = () => {
    const base = strapi.plugin('magic-editor-x').service('agentic').settings();
    const urls = urlRulesOf({
      baseUrl: base.baseUrl,
      allowHttpLocalhost: base.allowHttpLocalhost,
      actionHosts: base.hosts,
    });
    const now = Date.now();
    const definitions = strapi.plugin('magic-editor-x').service('paywall').settings().offers;
    const items = [];
    for (const definition of definitions.values()) {
      const offer = publicOffer(definition, { now });
      if (offer) items.push(agenticOffer(offer, urls));
    }
    return items;
  };

  /**
   * The offer feed page, or null when it is off.
   * @param {number} page - Page number.
   * @returns {object|null} Feed.
   */
  const offerFeed = (page) => {
    const current = settings();
    if (!current.offersOn) return null;
    return feedOf('offerFeed', OFFER_DISCLOSURE, pageOf(offerItems(), page, current.pageSize));
  };

  /**
   * Whether the users-permissions Public role may `find` a content type. Without
   * users-permissions nothing counts as public.
   * @param {string} uid - Content type.
   * @returns {Promise<boolean>} Result.
   */
  const publicCanFind = async (uid) => {
    if (!strapi.plugin('users-permissions')) return false;
    try {
      const permission = await strapi.db
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action: `${uid}.find`, role: { type: 'public' } } });
      return Boolean(permission);
    } catch {
      return false;
    }
  };

  /**
   * Sponsored items of one content type (anonymous view).
   * @param {string} uid - Content type.
   * @param {number} limit - Entries scanned.
   * @returns {Promise<Array<object>>} Items.
   */
  const sponsoredOf = async (uid, limit) => {
    const model = strapi.getModel(uid);
    if (!model || !(await publicCanFind(uid))) return [];
    const fields = Object.entries(model.attributes || {})
      .filter(
        ([, attribute]) =>
          isEditorAttribute(attribute) &&
          attribute.private !== true &&
          !(attribute.options && attribute.options.agentic === 'off')
      )
      .map(([name, attribute]) => ({ name, options: attribute.options || {} }));
    if (!fields.length) return [];
    const privateKeys = Object.entries(model.attributes || {})
      .filter(([, attribute]) => attribute && attribute.private === true)
      .map(([name]) => name);
    const draftAndPublish = Boolean(model.options && model.options.draftAndPublish);
    const entries = await strapi.documents(uid).findMany({
      ...(draftAndPublish ? { status: 'published' } : {}),
      sort: { updatedAt: 'desc' },
      limit,
    });
    const agentic = strapi.plugin('magic-editor-x').service('agentic');
    const now = Date.now();
    const items = [];
    for (const entry of Array.isArray(entries) ? entries : []) {
      if (!isPlainObject(entry)) continue;
      const attributes = { ...entry };
      for (const key of privateKeys) delete attributes[key];
      for (const field of fields) {
        const value = entry[field.name];
        if (!value || typeof value !== 'object') continue;
        const options = agentic.renderOptions({
          entry: { uid, documentId: entry.documentId || null, locale: entry.locale || null, attributes },
          options: field.options,
        });
        if (!options) continue;
        // Always the anonymous cut: nothing after a paywall break or field fallback.
        const cut = teaserValue(value, { fallback: paywallFallbackOf(field.options) }).value;
        let doc;
        try {
          doc = renderAgentic(cut, { ...options, now });
        } catch {
          continue;
        }
        for (const block of doc.blocks) {
          if (block.type !== 'sponsoredContent') continue;
          items.push({
            ...block,
            source: {
              contentType: (model.info && model.info.singularName) || '',
              ...(entry.documentId ? { id: entry.documentId } : {}),
              ...(entry.locale ? { locale: entry.locale } : {}),
              ...(doc.canonicalUrl ? { url: doc.canonicalUrl } : {}),
              field: field.name,
            },
          });
          if (items.length >= MAX_ITEMS) return items;
        }
      }
    }
    return items;
  };

  /**
   * All sponsored items of the configured sources (cached).
   * @returns {Promise<Array<object>>} Items.
   */
  const sponsoredItems = async () => {
    const current = settings();
    if (!current.sponsoredOn || !current.sources.length) return [];
    const key = `sponsored:${createHash('sha256')
      .update(JSON.stringify([current.sources, current.scanLimit]))
      .digest('hex')}`;
    return cached(key, current.maxAge, async () => {
      const items = [];
      for (const uid of current.sources) {
        if (items.length >= MAX_ITEMS) break;
        items.push(...(await sponsoredOf(uid, current.scanLimit)));
      }
      return items.slice(0, MAX_ITEMS);
    });
  };

  /**
   * The sponsored feed page, or null when it is off.
   * @param {number} page - Page number.
   * @returns {Promise<object|null>} Feed.
   */
  const sponsoredFeed = async (page) => {
    const current = settings();
    if (!current.sponsoredOn) return null;
    return feedOf(
      'sponsoredFeed',
      SPONSORED_DISCLOSURE,
      pageOf(await sponsoredItems(), page, current.pageSize)
    );
  };

  /**
   * Campaign ids of the active sponsored items (for click counting), or null when the sponsored
   * feed is off (then no campaign id can be checked).
   * @returns {Promise<Set<string>|null>} Ids.
   */
  const knownCampaigns = async () => {
    const current = settings();
    if (!current.sponsoredOn) return null;
    const ids = new Set();
    for (const item of await sponsoredItems())
      if (item.sponsorship && item.sponsorship.campaignId) ids.add(item.sponsorship.campaignId);
    return ids;
  };

  /**
   * Ids of the available paywall offers (for click and conversion counting).
   * @returns {Set<string>} Ids.
   */
  const knownOffers = () => new Set(offerItems().map((offer) => offer.id));

  return {
    settings,
    manifest,
    offerFeed,
    sponsoredFeed,
    knownCampaigns,
    knownOffers,
    MAX_PAGE,
    /** Drops the cached scans (tests, config reload). */
    clear: () => cache.clear(),
  };
};
