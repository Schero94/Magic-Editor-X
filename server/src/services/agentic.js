'use strict';

const { cleanBaseUrl, cleanHostList, cleanActionUrl } = require('../../../shared/agentic/urls.mjs');

/**
 * Magic Agentic Web (MAW 1.0, 2.21) on the server: settings and the render options of one value
 * (`?mex=agent`, the `agentic` key of `?mex=digest`, GraphQL `<field>Agent`).
 *
 * The agentic output is built by the shared renderers from the value after the paywall, so it
 * never holds more than the caller may read. This service only adds what the server knows about
 * the entry: its id, locale, canonical URL (`links.urlPattern` made absolute with
 * `agentic.publicUrl`), title, description and dates from the response object (already
 * sanitised for the caller), and the publisher from the config.
 *
 * Nothing is fetched, nothing is logged.
 */

/** Entry attributes read as the title, in this order. */
const TITLE_KEYS = ['title', 'name', 'label', 'headline'];
/** Entry attributes read as the description, in this order. */
const DESCRIPTION_KEYS = ['description', 'summary', 'excerpt', 'teaser'];

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  /**
   * Current settings with bounds applied.
   * @returns {{ enabled: boolean, baseUrl: string, allowHttpLocalhost: boolean, hosts: string[], publisher: { name?: string, url?: string }|null, schemaType: string }} Settings.
   */
  const settings = () => {
    const config = strapi.config.get('plugin::magic-editor-x.agentic') || {};
    const allowHttpLocalhost = config.allowHttpLocalhost === true;
    const baseUrl = cleanBaseUrl(config.publicUrl, { allowHttpLocalhost });
    const publisher = config.publisher && typeof config.publisher === 'object' ? config.publisher : {};
    const name = typeof publisher.name === 'string' ? publisher.name.trim() : '';
    return {
      enabled: config.enabled === true,
      baseUrl,
      allowHttpLocalhost,
      hosts: cleanHostList(config.actionHosts),
      publisher: name
        ? {
            name,
            ...(cleanActionUrl(publisher.url, { baseUrl, allowHttpLocalhost })
              ? { url: cleanActionUrl(publisher.url, { baseUrl, allowHttpLocalhost }) }
              : {}),
          }
        : null,
      schemaType: typeof config.schemaType === 'string' ? config.schemaType : 'Article',
    };
  };

  /**
   * Whether the agentic output is on (`agentic.enabled`).
   * @returns {boolean} Result.
   */
  const enabled = () => settings().enabled;

  /**
   * Whether a field takes part (field option `agentic`, default on).
   * @param {object|undefined} options - Field options.
   * @returns {boolean} Result.
   */
  const fieldEnabled = (options) => !(options && options.agentic === 'off');

  /**
   * First non-empty plain string attribute among keys. Only `string` and `text` attributes of the
   * model count: a Magic Editor X field (JSON, maybe paywalled) or any other type is never read.
   * @param {object|null} model - Content type of the entry.
   * @param {object|null} attributes - Entry attributes (response object).
   * @param {string[]} keys - Keys.
   * @returns {string} Text or ''.
   */
  const firstText = (model, attributes, keys) => {
    if (!model || !attributes || typeof attributes !== 'object') return '';
    for (const key of keys) {
      const attribute = model.attributes && model.attributes[key];
      if (!attribute || attribute.customField || !['string', 'text'].includes(attribute.type)) continue;
      const value = attributes[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '';
  };

  /**
   * Link pattern of an entry's public page: `links.urlPattern`, else the paywall's
   * continue-reading pattern (both are link patterns such as `/articles/{slug}`), else ''.
   * Also used for IndexNow (2.25).
   * @returns {string} Pattern.
   */
  const pagePattern = () => {
    const paywallConfig = strapi.config.get('plugin::magic-editor-x.paywall');
    return (
      strapi.config.get('plugin::magic-editor-x.links.urlPattern') ||
      (paywallConfig && typeof paywallConfig.continueUrl === 'string' ? paywallConfig.continueUrl : '')
    );
  };

  /**
   * Render options of one value for `renderAgentic` / `renderDigest({ agentic })`.
   * @param {{ entry: { uid: string|null, documentId: string|null, locale: string|null, attributes: object|null }, options?: object }} input - The entry that holds the value (response object) and the field options.
   * @returns {object|false} Options, or false when the field opted out.
   */
  const renderOptions = ({ entry, options }) => {
    if (!fieldEnabled(options)) return false;
    const current = settings();
    const attributes =
      entry && entry.attributes && typeof entry.attributes === 'object' ? entry.attributes : null;
    // The public page of the entry.
    const pattern = pagePattern();
    let canonicalUrl = '';
    if (pattern && entry && entry.documentId) {
      try {
        canonicalUrl = strapi.plugin('magic-editor-x').service('paywall').continueUrlOf(pattern, entry);
      } catch {
        canonicalUrl = '';
      }
    }
    const model = entry && entry.uid ? strapi.getModel(entry.uid) : null;
    const contentType =
      model && model.info && typeof model.info.singularName === 'string'
        ? model.info.singularName
        : 'article';
    const date = (...keys) => {
      for (const key of keys) if (attributes && typeof attributes[key] === 'string') return attributes[key];
      return undefined;
    };
    return {
      document: {
        ...(entry && entry.documentId ? { id: entry.documentId } : {}),
        ...(canonicalUrl ? { canonicalUrl } : {}),
        contentType: contentType.slice(0, 40),
        ...(entry && entry.locale ? { locale: entry.locale } : {}),
        title: firstText(model, attributes, TITLE_KEYS),
        description: firstText(model, attributes, DESCRIPTION_KEYS),
        ...(current.publisher ? { publisher: current.publisher } : {}),
        datePublished: date('firstPublishedAt', 'publishedAt'),
        dateModified: date('updatedAt'),
        schemaType: current.schemaType,
      },
      baseUrl: current.baseUrl,
      allowHttpLocalhost: current.allowHttpLocalhost,
      actionHosts: current.hosts,
      publicActions: !(options && options.agenticActions === false),
    };
  };

  return { settings, enabled, fieldEnabled, pagePattern, renderOptions };
};
