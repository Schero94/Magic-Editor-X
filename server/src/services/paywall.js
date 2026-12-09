'use strict';

const {
  isGatedValue,
  paywallFallbackOf,
  teaserValue,
  TEASER_MARKER,
  CONTINUE_LABEL,
} = require('../../../shared/paywall.mjs');
const { renderLinkPattern } = require('../../../shared/link-pattern.mjs');
const { cleanOfferDefinition, publicOffer, OFFER_ID } = require('../../../shared/agentic/offers.mjs');
const { cleanHostList } = require('../../../shared/agentic/urls.mjs');
const { createLogger } = require('../utils/logger');

/**
 * Paywall enforcement for Content API and GraphQL output (2.20).
 *
 * The shared module (`shared/paywall.mjs`) decides where a value is cut; this
 * service decides who sees the cut version. Every caller is "not entitled"
 * unless the configuration says otherwise (`paywall.roles`, `paywall.apiTokens`,
 * `paywall.isEntitled`), so a new break never leaks through a forgotten
 * setting. Decisions are cached per request (entry, locale, field path).
 *
 * The service never logs content, user ids, roles or token data.
 */

/** Content API token strategy names (Strapi 5.0-5.4x: `api-token`, later `content-api-token`). */
const TOKEN_STRATEGIES = new Set(['api-token', 'content-api-token']);
const TOKEN_TYPES = new Set(['full-access', 'read-only', 'custom']);

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  const logger = createLogger(strapi);

  /**
   * Current settings with defaults and bounds applied.
   * @returns {{ roles: Set<string>, apiTokens: Set<string>, isEntitled: Function|null, marker: string, continueUrl: string, continueLabel: string, offers: Map<string, object> }} Settings.
   */
  const settings = () => {
    const config = strapi.config.get('plugin::magic-editor-x.paywall') || {};
    const linkPattern = strapi.config.get('plugin::magic-editor-x.links.urlPattern') || '';
    const strings = (list) =>
      Array.isArray(list) ? list.filter((item) => typeof item === 'string' && item) : [];
    return {
      roles: new Set(strings(config.roles)),
      apiTokens: new Set(strings(config.apiTokens).filter((type) => TOKEN_TYPES.has(type))),
      isEntitled: typeof config.isEntitled === 'function' ? config.isEntitled : null,
      marker: typeof config.marker === 'string' && config.marker ? config.marker : TEASER_MARKER,
      continueUrl:
        typeof config.continueUrl === 'string' && config.continueUrl ? config.continueUrl : linkPattern,
      continueLabel:
        typeof config.continueLabel === 'string' && config.continueLabel
          ? config.continueLabel
          : CONTINUE_LABEL,
      offers: offersOf(config.offers),
    };
  };

  /**
   * 2.21: paywall offers by id (config `paywall.offers`), checked with the agentic URL rules.
   * Offers with problems are left out (the config validator refuses them at startup).
   * @param {unknown} list - Config value.
   * @returns {Map<string, object>} Clean definitions.
   */
  const offersOf = (list) => {
    const map = new Map();
    if (!Array.isArray(list) || !list.length) return map;
    const agentic = strapi.config.get('plugin::magic-editor-x.agentic') || {};
    const rules = {
      allowHttpLocalhost: agentic.allowHttpLocalhost === true,
      hosts: cleanHostList(agentic.actionHosts),
    };
    for (const input of list) {
      const { offer } = cleanOfferDefinition(input, rules);
      if (offer && !map.has(offer.id)) map.set(offer.id, offer);
    }
    return map;
  };

  /**
   * The public form of an offer id, or null (unknown, scheduled, expired or unavailable).
   * @param {Map<string, object>} offers - Offers.
   * @param {string} id - Offer id.
   * @returns {object|null} Public offer.
   */
  const offerOf = (offers, id) => publicOffer(offers.get(id) || null, { now: Date.now() });

  /**
   * Default entitlement of a Content API caller (`ctx.state.auth`).
   * @param {object|undefined} auth - Auth state.
   * @param {ReturnType<typeof settings>} current - Settings.
   * @returns {boolean} Entitled.
   */
  const defaultEntitled = (auth, current) => {
    if (!auth || !auth.strategy || typeof auth.strategy.name !== 'string') return false;
    const credentials = auth.credentials;
    if (TOKEN_STRATEGIES.has(auth.strategy.name))
      return Boolean(
        credentials && typeof credentials.type === 'string' && current.apiTokens.has(credentials.type)
      );
    if (auth.strategy.name === 'users-permissions') {
      const role = credentials && credentials.role;
      return Boolean(role && typeof role.type === 'string' && current.roles.has(role.type));
    }
    return false;
  };

  /**
   * Continue link of one entry, or ''.
   * @param {string} pattern - Link pattern.
   * @param {{ uid: string|null, documentId: string|null, locale: string|null, attributes: object|null }} entry - Entry.
   * @returns {string} URL or ''.
   */
  const continueUrlOf = (pattern, entry) => {
    if (!pattern || !entry || !entry.documentId) return '';
    const model = entry.uid ? strapi.getModel(entry.uid) : null;
    const slugField = model
      ? Object.entries(model.attributes || {}).find(([, attribute]) => attribute && attribute.type === 'uid')
      : null;
    const attributes = entry.attributes || {};
    const slug = slugField && typeof attributes[slugField[0]] === 'string' ? attributes[slugField[0]] : null;
    try {
      return renderLinkPattern(pattern, {
        documentId: entry.documentId,
        locale: entry.locale || null,
        slug,
        collection: (model && model.info && model.info.pluralName) || '',
        singular: (model && model.info && model.info.singularName) || '',
      });
    } catch {
      return '';
    }
  };

  /**
   * Teaser settings of a gated value for a caller who is not entitled: marker, continue link and
   * (2.21) the offers of the break blocks, else the field option `paywallOffer`.
   * @param {ReturnType<typeof settings>} current - Settings.
   * @param {{ fallback: object, options?: object, entry: { uid: string|null, documentId: string|null, locale: string|null, attributes: object|null } }} input - Fallback cut, field options and entry.
   * @returns {object} Settings for `teaserValue` and the renderers.
   */
  const teaserSettings = (current, { fallback, options, entry }) => {
    const continueUrl = continueUrlOf(current.continueUrl, entry);
    const defaultOffer =
      options && typeof options.paywallOffer === 'string' && OFFER_ID.test(options.paywallOffer)
        ? options.paywallOffer
        : '';
    return {
      fallback,
      marker: current.marker,
      continueLabel: current.continueLabel,
      ...(continueUrl ? { continueUrl } : {}),
      ...(current.offers.size
        ? {
            offers: (id) => offerOf(current.offers, id),
            ...(defaultOffer ? { offer: defaultOffer } : {}),
          }
        : {}),
    };
  };

  /**
   * Creates the gate of one request. `teaserFor` answers null when the caller may read the value
   * as it is (no break, no fallback cut, or entitled), else the teaser settings for
   * `teaserValue` and the renderers.
   * @param {{ ctx?: object, auth?: object }} request - Koa context (REST) or GraphQL context, and the auth state.
   * @returns {{ teaserFor: (input: { value: unknown, options?: object, entry: { uid: string|null, documentId: string|null, locale: string|null, attributes: object|null }, field: string }) => Promise<object|null>, touched: () => boolean }} Gate.
   */
  const createGate = ({ ctx, auth } = {}) => {
    const current = settings();
    const decisions = new Map();
    let touched = false;
    const entitled = (entry, field) => {
      const key = JSON.stringify([entry.uid, entry.documentId, entry.locale, field]);
      if (!decisions.has(key))
        decisions.set(
          key,
          (async () => {
            const base = defaultEntitled(auth, current);
            if (!current.isEntitled) return base;
            try {
              const user =
                auth && auth.strategy && auth.strategy.name === 'users-permissions'
                  ? auth.credentials || null
                  : null;
              const result = await current.isEntitled({ ctx, auth, user, entry, field, entitled: base });
              return typeof result === 'boolean' ? result : base;
            } catch (error) {
              logger.warn('paywall: the isEntitled hook failed; the caller gets the teaser', {
                name: error && error.name,
              });
              return false;
            }
          })()
        );
      return decisions.get(key);
    };
    return {
      touched: () => touched,
      teaserFor: async ({ value, options, entry, field }) => {
        const fallback = paywallFallbackOf(options);
        if (!isGatedValue(value, fallback)) return null;
        touched = true;
        if (await entitled(entry, field)) return null;
        return teaserSettings(current, { fallback, options, entry });
      },
    };
  };

  /**
   * Whether a caller may filter or sort by a paywalled field (the filter guard in
   * `utils/paywall-filters.js`): the default entitlement, or `isEntitled` with `entry: null`.
   * @param {{ ctx?: object, auth?: object, field: string }} input - Request and field path.
   * @returns {Promise<boolean>} Allowed.
   */
  const filterAllowed = async ({ ctx, auth, field }) => {
    const current = settings();
    const base = defaultEntitled(auth, current);
    if (!current.isEntitled) return base;
    try {
      const user =
        auth && auth.strategy && auth.strategy.name === 'users-permissions' ? auth.credentials || null : null;
      const result = await current.isEntitled({ ctx, auth, user, entry: null, field, entitled: base });
      return typeof result === 'boolean' ? result : base;
    } catch (error) {
      logger.warn('paywall: the isEntitled hook failed; the filter is refused', {
        name: error && error.name,
      });
      return false;
    }
  };

  /**
   * 2.26 agent preview: the teaser settings of a value for an anonymous reader without access
   * (no Content API auth, so `roles` and `apiTokens` never match). `isEntitled` is not asked: the
   * preview has no reader request to pass it, so it always shows the cut a reader without access
   * gets. Null when the value is not gated.
   * @param {{ value: unknown, options?: object, entry: { uid: string|null, documentId: string|null, locale: string|null, attributes: object|null } }} input - Value, field options and entry.
   * @returns {object|null} Teaser settings or null.
   */
  const anonymousTeaser = ({ value, options, entry }) => {
    const fallback = paywallFallbackOf(options);
    if (!isGatedValue(value, fallback)) return null;
    return teaserSettings(settings(), { fallback, options, entry });
  };

  return {
    settings,
    defaultEntitled,
    filterAllowed,
    createGate,
    anonymousTeaser,
    continueUrlOf,
    /**
     * The teaser of a value (re-exported for the REST raw output and GraphQL raw fields).
     * @param {unknown} value - Field value.
     * @param {object} teaser - Settings from `teaserFor`.
     * @returns {unknown} Teaser value.
     */
    teaser: (value, teaser) => teaserValue(value, teaser).value,
  };
};
