'use strict';

const { isEditorAttribute } = require('../utils/editor-fields');
const { offerState } = require('../../../shared/agentic/offers.mjs');

const PLUGIN = 'plugin::magic-editor-x';

/**
 * @typedef {object} AgenticProblem
 * @property {'agentic'|'manifest'|'offers'|'sponsored'|'analytics'|'indexNow'|'paywall'} feature - Feature.
 * @property {string} code - Machine code (the admin shows a translated hint per feature and code).
 */

/**
 * Read-only status of the agentic features (2.26) for Settings > Magic Editor X > AI & Agentic Web.
 *
 * Built from `config/plugins.js` on every call, with the same normalisation the features use at
 * runtime (the services' own `settings()`), so what the page shows is what the server does. These
 * options stay config-only: several act at startup (`register`), some are read synchronously on
 * every Content API request, and the paywall and IndexNow options are security-relevant.
 *
 * Never part of the result: the IndexNow key, the paywall roles and API token types (counts only),
 * the `isEntitled` function (only whether one is set), offer prices or URLs.
 * @param {{ strapi: object }} deps - Strapi.
 * @returns {{ status: (options?: { now?: number }) => object }} Service.
 */
module.exports = ({ strapi }) => {
  const conf = (key) => strapi.config.get(`${PLUGIN}.${key}`);
  const plainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  /**
   * Counts the Magic Editor X field definitions of the `api::` content types and the components
   * by their agentic options (field definitions, not entries).
   * @returns {{ total: number, paywall: number, paywallOffer: number, agenticOff: number, actionsOff: number }} Counts.
   */
  const fieldSummary = () => {
    const out = { total: 0, paywall: 0, paywallOffer: 0, agenticOff: 0, actionsOff: 0 };
    const schemas = [
      ...Object.entries(plainObject(strapi.contentTypes) ? strapi.contentTypes : {})
        .filter(([uid]) => uid.startsWith('api::'))
        .map(([, schema]) => schema),
      ...Object.values(plainObject(strapi.components) ? strapi.components : {}),
    ];
    for (const schema of schemas) {
      const attributes = schema && plainObject(schema.attributes) ? schema.attributes : {};
      for (const attribute of Object.values(attributes)) {
        if (!isEditorAttribute(attribute)) continue;
        const options = plainObject(attribute.options) ? attribute.options : {};
        out.total += 1;
        if (options.paywall && options.paywall !== 'off') out.paywall += 1;
        if (typeof options.paywallOffer === 'string' && options.paywallOffer) out.paywallOffer += 1;
        if (options.agentic === 'off') out.agenticOff += 1;
        if (options.agenticActions === false) out.actionsOff += 1;
      }
    }
    return out;
  };

  /**
   * The status of every agentic feature and the problems found.
   * @param {{ now?: number }} [options] - Clock (tests).
   * @returns {object} Status (no secrets).
   */
  const status = ({ now = Date.now() } = {}) => {
    const plugin = strapi.plugin('magic-editor-x');
    const raw = plainObject(conf('agentic')) ? conf('agentic') : {};
    const agentic = plugin.service('agentic').settings();
    const pattern = plugin.service('agentic').pagePattern();
    const feeds = plugin.service('agentic-feeds').settings();
    const analytics = plugin.service('agentic-analytics').settings();
    const indexNow = plugin.service('index-now').settings();
    const paywall = plugin.service('paywall').settings();
    const fields = fieldSummary();

    const rawManifest = plainObject(raw.manifest) ? raw.manifest : {};
    const rawFeeds = plainObject(raw.feeds) ? raw.feeds : {};
    const rawAnalytics = plainObject(raw.analytics) ? raw.analytics : {};
    const offersRequested = plainObject(rawFeeds.offers) && rawFeeds.offers.enabled === true;
    const sponsoredRequested = plainObject(rawFeeds.sponsored) && rawFeeds.sponsored.enabled === true;
    const offers = [...paywall.offers.values()].map((offer) => ({
      id: offer.id,
      title: offer.title,
      state: offerState(offer, now),
    }));
    const manifestEnabled = feeds.manifest.enabled && Boolean(agentic.baseUrl);

    /** @type {AgenticProblem[]} */
    const problems = [];
    const problem = (feature, code) => problems.push({ feature, code });
    if (agentic.enabled) {
      if (!agentic.baseUrl) problem('agentic', 'public_url');
      if (!pattern) problem('agentic', 'page_pattern');
    }
    if (rawManifest.enabled === true) {
      if (!agentic.enabled) problem('manifest', 'agentic_off');
      else if (!agentic.baseUrl) problem('manifest', 'public_url');
    }
    if (offersRequested) {
      if (!agentic.enabled) problem('offers', 'agentic_off');
      else if (!offers.length) problem('offers', 'no_offers');
      else if (!offers.some((offer) => offer.state === 'active')) problem('offers', 'none_active');
    }
    if (sponsoredRequested) {
      if (!agentic.enabled) problem('sponsored', 'agentic_off');
      else if (!feeds.sources.length) problem('sponsored', 'no_sources');
    }
    if (rawAnalytics.enabled === true && !agentic.enabled) problem('analytics', 'agentic_off');
    if (indexNow.requested && !indexNow.enabled) problem('indexNow', indexNow.problem || 'unknown');
    if (fields.paywall && !paywall.continueUrl) problem('paywall', 'continue_url');

    return {
      agentic: {
        enabled: agentic.enabled,
        publicUrl: agentic.baseUrl,
        publicUrlInvalid:
          typeof raw.publicUrl === 'string' && raw.publicUrl.trim() !== '' && !agentic.baseUrl,
        allowHttpLocalhost: agentic.allowHttpLocalhost,
        actionHosts: agentic.hosts,
        publisher: agentic.publisher,
        schemaType: agentic.schemaType,
        pagePattern: pattern,
      },
      manifest: {
        requested: rawManifest.enabled === true,
        enabled: manifestEnabled,
        llmsTxt: manifestEnabled && typeof rawManifest.llmsTxt === 'string' && rawManifest.llmsTxt !== '',
        sitemap: manifestEnabled && typeof rawManifest.sitemap === 'string' && rawManifest.sitemap !== '',
      },
      feeds: {
        offers: { requested: offersRequested, enabled: feeds.offersOn },
        sponsored: {
          requested: sponsoredRequested,
          enabled: feeds.sponsoredOn,
          sources: feeds.sources,
        },
        pageSize: feeds.pageSize,
        maxAge: feeds.maxAge,
        rateLimit: { max: feeds.rateLimit.max, windowSeconds: feeds.rateLimit.windowMs / 1000 },
      },
      analytics: {
        requested: rawAnalytics.enabled === true,
        enabled: analytics.enabled,
        retentionDays: analytics.retentionDays,
        clicks: analytics.clicks,
      },
      indexNow: {
        requested: indexNow.requested,
        enabled: indexNow.enabled,
        problem: indexNow.enabled ? null : indexNow.problem,
        keySet: Boolean(indexNow.key),
        endpoint: indexNow.endpoint,
        contentTypes: indexNow.contentTypes,
      },
      paywall: {
        fields: fields.paywall,
        roles: paywall.roles.size,
        apiTokens: paywall.apiTokens.size,
        customCheck: Boolean(paywall.isEntitled),
        continueUrl: paywall.continueUrl,
        continueLabel: paywall.continueLabel,
        marker: paywall.marker,
        offers,
      },
      api: { noindex: conf('api.noindex') === true },
      fields,
      problems,
    };
  };

  return { status };
};
