'use strict';

const { errors } = require('@strapi/utils');
const { paywallOffered } = require('../../../shared/paywall.mjs');
const { isEditorAttribute } = require('./editor-fields');

/**
 * Paywall filter guard (2.20). Gated output alone is not enough: a caller
 * that may not read the gated part could still probe it with filters
 * (`filters[body][$containsi]=secret` on REST, `filters: { body: { containsi } }`
 * on GraphQL) or sort by it, and learn from which entries come back. The guard
 * is a Document Service middleware: in a request that is not an admin request
 * (admin JWT or admin token), a read whose filters, sort or populate filters
 * name a Magic Editor X field with the option "Paywall" on is refused with a
 * 400 `ValidationError` unless the caller is entitled (`roles`, `apiTokens`,
 * or `isEntitled` with `entry: null`). The answer does not depend on the
 * stored content, so it reveals nothing.
 */

const READ_ACTIONS = new Set(['findMany', 'findFirst', 'findOne', 'count']);
const ADMIN_STRATEGIES = new Set(['admin', 'admin-token']);
const MAX_DEPTH = 10;

/**
 * Name of the first paywalled editor field a filter object names, or null.
 * @param {object} strapi - Strapi instance.
 * @param {object|null|undefined} model - Schema the filters apply to.
 * @param {unknown} filters - Filters.
 * @param {number} depth - Depth.
 * @returns {string|null} Field name.
 */
const gatedFilterField = (strapi, model, filters, depth = 0) => {
  if (!model || depth > MAX_DEPTH || !filters || typeof filters !== 'object') return null;
  if (Array.isArray(filters)) {
    for (const item of filters) {
      const found = gatedFilterField(strapi, model, item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const attributes = model.attributes || {};
  for (const [key, value] of Object.entries(filters)) {
    if (key.startsWith('$')) {
      // $and, $or, $not and operators below an attribute: the same model.
      const found = gatedFilterField(strapi, model, value, depth + 1);
      if (found) return found;
      continue;
    }
    const attribute = Object.prototype.hasOwnProperty.call(attributes, key) ? attributes[key] : null;
    if (!attribute) continue;
    if (isEditorAttribute(attribute)) {
      if (paywallOffered(attribute.options)) return key;
      continue;
    }
    let target = null;
    if (attribute.type === 'component') target = strapi.components[attribute.component];
    else if (attribute.type === 'relation' && typeof attribute.target === 'string')
      target = strapi.getModel(attribute.target);
    if (target) {
      const found = gatedFilterField(strapi, target, value, depth + 1);
      if (found) return `${key}.${found}`;
    }
  }
  return null;
};

/**
 * Name of the first paywalled editor field a sort names, or null.
 * @param {object} model - Schema.
 * @param {unknown} sort - `sort` param (string, array or object).
 * @returns {string|null} Field name.
 */
const gatedSortField = (model, sort) => {
  const attributes = (model && model.attributes) || {};
  const names = [];
  const add = (item) => {
    if (typeof item === 'string') names.push(...item.split(',').map((part) => part.split(':')[0].trim()));
    else if (Array.isArray(item)) item.forEach(add);
    else if (item && typeof item === 'object') names.push(...Object.keys(item));
  };
  add(sort);
  for (const name of names) {
    const attribute = Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    if (attribute && isEditorAttribute(attribute) && paywallOffered(attribute.options)) return name;
  }
  return null;
};

/**
 * Name of the first paywalled editor field the filters or sorts inside `populate` name.
 * @param {object} strapi - Strapi instance.
 * @param {object} model - Schema.
 * @param {unknown} populate - `populate` param.
 * @param {number} depth - Depth.
 * @returns {string|null} Field name.
 */
const gatedPopulateField = (strapi, model, populate, depth = 0) => {
  if (!model || depth > MAX_DEPTH || !populate || typeof populate !== 'object' || Array.isArray(populate))
    return null;
  const attributes = model.attributes || {};
  for (const [key, value] of Object.entries(populate)) {
    if (!value || typeof value !== 'object') continue;
    const attribute = Object.prototype.hasOwnProperty.call(attributes, key) ? attributes[key] : null;
    let target = null;
    if (attribute && attribute.type === 'component') target = strapi.components[attribute.component];
    else if (attribute && attribute.type === 'relation' && typeof attribute.target === 'string')
      target = strapi.getModel(attribute.target);
    if (!target) continue;
    const found =
      gatedFilterField(strapi, target, value.filters, depth + 1) ||
      gatedSortField(target, value.sort) ||
      gatedPopulateField(strapi, target, value.populate, depth + 1);
    if (found) return `${key}.${found}`;
  }
  return null;
};

/**
 * Creates the Document Service middleware.
 * @param {object} strapi - Strapi instance.
 * @returns {(context: { uid: string, action: string, params?: object, contentType?: object }, next: () => Promise<unknown>) => Promise<unknown>} Middleware.
 * @throws {errors.ValidationError} From the middleware, when a caller that is not entitled filters or sorts by a paywalled field.
 */
const createPaywallFilterGuard = (strapi) => async (context, next) => {
  if (!context || !READ_ACTIONS.has(context.action) || typeof context.uid !== 'string') return next();
  if (!context.uid.startsWith('api::')) return next();
  const ctx =
    strapi.requestContext && typeof strapi.requestContext.get === 'function'
      ? strapi.requestContext.get()
      : null;
  if (!ctx) return next();
  const auth = ctx.state && ctx.state.auth;
  const strategy = auth && auth.strategy && auth.strategy.name;
  if (typeof strategy === 'string' && ADMIN_STRATEGIES.has(strategy)) return next();
  const model = context.contentType || strapi.getModel(context.uid);
  const params = context.params || {};
  const field =
    gatedFilterField(strapi, model, params.filters) ||
    gatedSortField(model, params.sort) ||
    gatedPopulateField(strapi, model, params.populate);
  if (!field) return next();
  const gate = strapi.plugin('magic-editor-x').service('paywall');
  if (!(await gate.filterAllowed({ ctx, auth, field }))) {
    throw new errors.ValidationError(`Invalid key ${field}`, {
      key: field,
      path: null,
      source: 'query',
      param: 'filters',
    });
  }
  return next();
};

module.exports = { createPaywallFilterGuard, gatedFilterField, gatedSortField, gatedPopulateField };
