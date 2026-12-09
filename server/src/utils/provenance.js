'use strict';

const {
  describeProvenance,
  provenanceOfValue,
  resolveProvenance,
  cleanProvenance,
} = require('../../../shared/provenance.mjs');
const { isPositionalFieldPath, basePathOf, isValidFieldKey } = require('../../../shared/field-identity.mjs');
const { pathQuery, collectAt } = require('./field-identity');

/**
 * 2.30 AI provenance on the server: configuration, output description and the save guard that
 * keeps a stored record from being lowered by a write that did not decide so (an API client that
 * drops the key, a stale browser tab, a collaborator who saved an older state).
 */

/**
 * The provenance settings (`provenance` in the plugin config).
 * @param {object} strapi - Strapi instance.
 * @returns {{ enabled: boolean, label: boolean, position: 'start'|'end', text: object }} Settings.
 */
const provenanceSettings = (strapi) => {
  const config = (strapi && strapi.config && strapi.config.get('plugin::magic-editor-x.provenance')) || {};
  const label = config.label && typeof config.label === 'object' ? config.label : {};
  const enabled = config.enabled === true;
  return {
    enabled,
    label: enabled && label.enabled === true,
    position: label.position === 'end' ? 'end' : 'start',
    text: label.text && typeof label.text === 'object' ? label.text : {},
  };
};

/**
 * The output description of a stored value (render option `provenance`), or undefined when the
 * feature is off or the value has no record.
 * @param {ReturnType<typeof provenanceSettings>} settings - Settings.
 * @param {unknown} value - Stored value.
 * @param {string|null|undefined} locale - Content locale (for the label text).
 * @returns {object|undefined} Description.
 */
const outputProvenance = (settings, value, locale) => {
  if (!settings || !settings.enabled) return undefined;
  const description = describeProvenance(provenanceOfValue(value), {
    label: settings.label,
    text: settings.text,
    locale,
    position: settings.position,
  });
  return description || undefined;
};

/**
 * Stored records of the fields a write touches (one draft read per base path).
 * @param {object} strapi - Strapi instance.
 * @param {object} ctx - Document Service middleware context (`update`).
 * @param {Array<{ path: string }>} items - Clean values of the write.
 * @returns {Promise<Map<string, object>>} Identity (path, or `<base path>#<fieldKey>`) -> stored record.
 */
const storedRecords = async (strapi, ctx, items) => {
  const out = new Map();
  const contentType = strapi.contentType(ctx.uid);
  if (!contentType) return out;
  const locale = typeof ctx.params.locale === 'string' ? ctx.params.locale : undefined;
  const basePaths = [...new Set(items.map((item) => basePathOf(item.path)))];
  for (const basePath of basePaths) {
    const parts = basePath.split('.');
    const query = pathQuery(strapi, contentType, parts);
    if (!query) continue;
    const document = await strapi.documents(ctx.uid).findOne({
      documentId: ctx.params.documentId,
      locale,
      status: 'draft',
      fields: ['documentId', ...query.fields],
      populate: query.populate,
    });
    for (const entry of collectAt(document, parts)) {
      const record = provenanceOfValue(entry.value);
      if (!record) continue;
      if (isPositionalFieldPath(entry.path)) {
        const value = entry.value && typeof entry.value === 'object' ? entry.value : null;
        if (value && isValidFieldKey(value.fieldKey)) out.set(`${basePath}#${value.fieldKey}`, record);
      } else out.set(entry.path, record);
    }
  }
  return out;
};

/**
 * Save guard (Document Service `update` while `provenance.enabled`): a value whose record is
 * missing or older than the stored one keeps the stored record. A newer record (an editor's
 * explicit choice, an accepted AI change) is stored as written.
 * @param {object} strapi - Strapi instance.
 * @param {object} ctx - Document Service middleware context.
 * @param {Array<{ path: string, value: object|null }>} items - Clean values of the write (after field keys).
 * @param {object} logger - Plugin logger.
 * @returns {Promise<number>} How many values kept the stored record.
 */
const guardProvenance = async (strapi, ctx, items, logger) => {
  if (!provenanceSettings(strapi).enabled) return 0;
  if (ctx.action !== 'update' || !ctx.params || typeof ctx.params.documentId !== 'string') return 0;
  const candidates = items.filter((item) => item.value && typeof item.value === 'object');
  if (!candidates.length) return 0;
  let stored;
  try {
    stored = await storedRecords(strapi, ctx, candidates);
  } catch (error) {
    // Never block a save because the stored value could not be read; the write keeps its own record.
    logger.warn('stored AI provenance could not be read', { code: error && error.code });
    return 0;
  }
  let kept = 0;
  for (const item of candidates) {
    const identity = isPositionalFieldPath(item.path)
      ? isValidFieldKey(item.value.fieldKey)
        ? `${basePathOf(item.path)}#${item.value.fieldKey}`
        : null
      : item.path;
    const before = identity ? stored.get(identity) : null;
    if (!before) continue;
    const { record, kept: keptStored } = resolveProvenance(item.value.provenance, before);
    if (!keptStored) continue;
    item.value.provenance = cleanProvenance(record);
    kept += 1;
  }
  return kept;
};

module.exports = { provenanceSettings, outputProvenance, guardProvenance, storedRecords };
