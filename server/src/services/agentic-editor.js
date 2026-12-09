'use strict';

const { errors } = require('@strapi/utils');
const { resolveEditorField } = require('../utils/editor-fields');
const { offerState } = require('../../../shared/agentic/offers.mjs');

/**
 * 2.26: what the editor needs from the agentic layer.
 *
 * - `offers()`: the configured paywall offers as the break block's picker and the field option
 *   list them (id, title, state). No prices, URLs or terms: the picker names an offer, the
 *   server decides on every response whether it is shown.
 * - `preview()`: the HTML, Markdown, text and (agentic output on) MAW output of a value the
 *   editor has not saved yet, as an anonymous reader without access gets it. The value comes
 *   from the caller; nothing stored is read except the field's schema options and the sources
 *   of synced blocks, which every editor of the field can already insert. References to other
 *   entries and files are not resolved (no Content API auth), so the preview never shows an
 *   entry or file the caller could not open.
 */

/** Formats of the preview, in tab order; `agent` only while `agentic.enabled`. */
const PREVIEW_FORMATS = Object.freeze(['html', 'markdown', 'text']);

/** Entry attributes the MAW document and the continue link read (title, description, slug, dates). */
const ATTRIBUTE_TYPES = new Set(['string', 'text', 'uid', 'date', 'datetime']);

/** Longest attribute value kept. */
const MAX_ATTRIBUTE_CHARS = 2000;

const notFound = () => new errors.NotFoundError('Not found');

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Service.
 */
module.exports = ({ strapi }) => {
  const plugin = () => strapi.plugin('magic-editor-x');

  /**
   * Paywall offers for the picker.
   * @param {{ now?: number }} [options] - Current time (tests).
   * @returns {Array<{ id: string, title: string, state: 'active'|'scheduled'|'expired'|'unavailable' }>} Offers in config order.
   */
  const offers = ({ now = Date.now() } = {}) =>
    [...plugin().service('paywall').settings().offers.values()].map((offer) => ({
      id: offer.id,
      title: offer.title,
      state: offerState(offer, now),
    }));

  /**
   * Checks that the caller may work with the field: with a `documentId`, Content Manager read
   * access to that document, locale and field (`access.checkField`); for an entry that is not
   * saved yet, read or create permission on the type and field.
   * @param {{ userAbility: object, uid: string, field: string, documentId?: string, locale?: string|null }} target - Field.
   * @returns {Promise<{ contentType: object, options: object, locale: string|null }>} Schema, field options and the effective locale.
   * @throws {errors.NotFoundError} When the type or field does not exist or cannot be read.
   */
  const fieldOf = async ({ userAbility, uid, field, documentId, locale }) => {
    const contentType = strapi.contentType(uid);
    if (!userAbility || !contentType || !uid.startsWith('api::')) throw notFound();
    const resolved = resolveEditorField(strapi, contentType, field);
    if (!resolved) throw notFound();
    const options = (resolved.attribute && resolved.attribute.options) || {};
    if (documentId) {
      const access = await plugin()
        .service('access')
        .checkField({ userAbility, uid, documentId, locale, field });
      return { contentType, options, locale: access.locale };
    }
    const pc = strapi
      .plugin('content-manager')
      .service('permission-checker')
      .create({ userAbility, model: uid });
    const permissionField = resolved.permissionField || resolved.topLevel;
    const canRead = !pc.cannot.read() && !pc.cannot.read(null, permissionField);
    const canCreate = !pc.cannot.create() && !pc.cannot.create(null, permissionField);
    if (!canRead && !canCreate) throw notFound();
    const localized = Boolean(contentType.pluginOptions?.i18n?.localized);
    return { contentType, options, locale: localized && locale ? locale : null };
  };

  /**
   * The entry attributes the outputs may read: plain text, uid and date attributes of the type
   * itself, as strings, bounded. Anything else from the form is dropped.
   * @param {object} contentType - Content type.
   * @param {Record<string, unknown>|undefined} attributes - Form values from the caller.
   * @returns {Record<string, string>|null} Attributes or null.
   */
  const cleanAttributes = (contentType, attributes) => {
    if (!attributes || typeof attributes !== 'object') return null;
    const out = {};
    for (const [name, value] of Object.entries(attributes)) {
      const attribute = contentType.attributes && contentType.attributes[name];
      if (!attribute || attribute.customField || !ATTRIBUTE_TYPES.has(attribute.type)) continue;
      if (typeof value === 'string' && value.length <= MAX_ATTRIBUTE_CHARS) out[name] = value;
    }
    return Object.keys(out).length ? out : null;
  };

  /**
   * Renders a value as an anonymous reader without access gets it.
   * @param {{ userAbility: object, uid: string, field: string, documentId?: string, locale?: string|null, value: object, attributes?: Record<string, unknown> }} input - Field, value and form values.
   * @returns {Promise<{ gated: boolean, agentic: boolean, fieldOptedOut: boolean, formats: Record<string, unknown> }>}
   *   Whether the paywall cut the value, whether the agentic output is on, whether the field left it
   *   (field option `agentic: 'off'`) and the output per format.
   * @throws {errors.NotFoundError} When the field cannot be read.
   */
  const preview = async ({ userAbility, uid, field, documentId, locale, value, attributes }) => {
    const target = await fieldOf({ userAbility, uid, field, documentId, locale });
    const entry = {
      uid,
      documentId: documentId || null,
      locale: target.locale,
      attributes: cleanAttributes(target.contentType, attributes),
    };
    const teaser = plugin().service('paywall').anonymousTeaser({ value, options: target.options, entry });
    const agentic = plugin().service('agentic');
    const agenticOn = agentic.enabled();
    const formats = agenticOn ? [...PREVIEW_FORMATS, 'agent'] : [...PREVIEW_FORMATS];
    const render = agenticOn ? { agentic: agentic.renderOptions({ entry, options: target.options }) } : null;
    const output = await plugin()
      .service('references')
      .transform(
        formats.map((format) => ({
          value,
          locale: target.locale,
          format,
          options: target.options,
          ...(format === 'agent' && render ? { render } : {}),
          teaser,
        })),
        { auth: undefined, status: 'published' }
      );
    return {
      gated: Boolean(teaser),
      agentic: agenticOn,
      fieldOptedOut: agenticOn && !agentic.fieldEnabled(target.options),
      formats: Object.fromEntries(formats.map((format, index) => [format, output[index]])),
    };
  };

  return { offers, preview };
};

module.exports.PREVIEW_FORMATS = PREVIEW_FORMATS;
