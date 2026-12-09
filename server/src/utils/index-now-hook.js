'use strict';

const { createLogger } = require('./logger');
const { schemaHasEditorFields } = require('./editor-fields');
const { localeArgs } = require('./audit-trail');

/**
 * IndexNow trigger (2.25): a Document Service middleware that collects the public page URLs of
 * entries whose published version changes, for the `index-now` service (`agentic.indexNow`).
 *
 * Only content types (`api::`) with a Magic Editor X field that the users-permissions Public role
 * can `find` take part (`allows` of the service, the rule of the sponsored feed); a set
 * `agentic.indexNow.contentTypes` narrows them further and never adds a type the Public role
 * cannot read. Nothing is read for a type that does not take part.
 *
 * The published versions are read before an action that removes a page (unpublish, delete), after
 * an action that creates one (publish, create), and both before and after one that may move it
 * (publish, update: a changed slug is a new URL and a gone one). Drafts never count: with Draft &
 * Publish, `create` and `update` only take part with `status: 'published'`.
 *
 * The reads fetch `documentId`, `locale` and the `uid` attribute only. The request itself is sent
 * later by the service; a failure here is logged without data and never blocks the action.
 */

/** Which published versions each action reads. */
const PLANS = Object.freeze({
  create: { before: false, after: true, publishedOnly: true },
  update: { before: true, after: true, publishedOnly: true },
  publish: { before: true, after: true, dpOnly: true },
  unpublish: { before: true, after: false, dpOnly: true },
  delete: { before: true, after: false },
});

/**
 * Name of the content type's first `uid` attribute (the `{slug}` of link patterns).
 * @param {object} contentType - Schema.
 * @returns {string|null} Attribute name.
 */
const slugFieldOf = (contentType) => {
  const found = Object.entries(contentType.attributes || {}).find(
    ([, attribute]) => attribute && attribute.type === 'uid'
  );
  return found ? found[0] : null;
};

/**
 * Registers the middleware (call in register).
 * @param {import('@strapi/strapi').Core.Strapi} strapi - Strapi.
 */
const registerIndexNow = (strapi) => {
  const logger = createLogger(strapi);
  const schemaCache = new Map();

  /**
   * Published versions of a document (the fields of its page URL only).
   * @param {object} contentType - Schema.
   * @param {string} documentId - Document.
   * @param {unknown} locale - Locale parameter (string, '*', array or undefined).
   * @returns {Promise<object[]>} Rows.
   */
  const readPublished = async (contentType, documentId, locale) => {
    const localized = Boolean(contentType.pluginOptions?.i18n?.localized);
    const slug = slugFieldOf(contentType);
    const fields = [...new Set(['documentId', ...(slug ? [slug] : []), ...(localized ? ['locale'] : [])])];
    const rows = [];
    for (const item of localized ? localeArgs(locale) : [undefined]) {
      const found = await strapi.documents(contentType.uid).findMany({
        filters: { documentId },
        status: 'published',
        ...(item ? { locale: item } : {}),
        fields,
      });
      if (Array.isArray(found)) rows.push(...found);
    }
    return rows;
  };

  strapi.documents.use(async (ctx, next) => {
    const plan = PLANS[ctx.action];
    if (!plan || typeof ctx.uid !== 'string' || !ctx.uid.startsWith('api::')) return next();
    let service;
    let current;
    try {
      service = strapi.plugin('magic-editor-x').service('index-now');
      current = service.settings();
    } catch {
      return next();
    }
    if (!current.enabled) return next();
    if (current.contentTypes.length && !current.contentTypes.includes(ctx.uid)) return next();
    const contentType = ctx.contentType || strapi.contentType(ctx.uid);
    if (!contentType || !schemaHasEditorFields(strapi, contentType, schemaCache)) return next();
    const dp = contentType.options?.draftAndPublish === true;
    const params = ctx.params || {};
    if (plan.dpOnly && !dp) return next();
    if (plan.publishedOnly && dp && params.status !== 'published') return next();
    // Only types the Public role can read (cached; a failed lookup counts as not public).
    const allowed = await Promise.resolve()
      .then(() => service.allows(ctx.uid, current))
      .catch(() => false);
    if (allowed !== true) return next();

    let before = [];
    if (plan.before && typeof params.documentId === 'string') {
      try {
        before = await readPublished(contentType, params.documentId, params.locale);
      } catch (error) {
        logger.warn('IndexNow: the published page could not be read', { name: error && error.name });
      }
    }

    const result = await next();

    try {
      let after = [];
      const documentId =
        typeof params.documentId === 'string'
          ? params.documentId
          : result && typeof result.documentId === 'string'
            ? result.documentId
            : null;
      if (plan.after && documentId) {
        const locale =
          params.locale !== undefined
            ? params.locale
            : result && typeof result.locale === 'string'
              ? result.locale
              : undefined;
        after = await readPublished(contentType, documentId, locale);
      }
      service.queue(service.pageUrls(contentType.uid, [...before, ...after], current), contentType.uid);
    } catch (error) {
      logger.warn('IndexNow: changed pages could not be collected', { name: error && error.name });
    }
    return result;
  });
};

module.exports = { registerIndexNow, PLANS, slugFieldOf };
