'use strict';

const { errors } = require('@strapi/utils');
const { OUTPUT_FORMATS, AGENT_FORMAT } = require('../../../shared/resolve-references.mjs');
const { walkOutput, routeContentType, pluginRouteContentType } = require('../utils/output-walk');
const { createLogger } = require('../utils/logger');
const { agenticEnabled } = require('../utils/agentic-config');
const { crawlerOf } = require('../../../shared/agentic/crawlers.mjs');

/**
 * Content API output transform (`?mex=html|text|markdown|json|blocks|digest`, 2.21 `agent`).
 *
 * 2.25: `api.noindex` adds `X-Robots-Tag: noindex` to every successful `?mex` response, so search
 * engines index the site's page instead of the API representation.
 *
 * 2.13: `blocks` replaces each value with Strapi Blocks JSON (an array of nodes, `[]` when
 * empty) for `@strapi/blocks-react-renderer`; `&mexExtensions=true` keeps blocks without a
 * Blocks form as `magic-editor-x/<type>` nodes instead of their fallback.
 *
 * 2.20 paywall: every response of such a route (also without `mex`, also
 * writes) runs through the paywall service. A gated value is replaced by its
 * teaser (stored JSON: `{ ...blocks before the cut, paywall: { gated: true,
 * marker, preview, continueUrl? } }`; with `mex`: the rendered teaser). The
 * response then varies by `Authorization` and `Cookie` and is `private`.
 * Without a break or a field fallback in the response nothing changes.
 *
 * Opt-in per request: without `mex` the response is not rendered. With it,
 * every Magic Editor X value in a GET response of a Content API route of an
 * `api::` content type (find/findOne of collection and single types,
 * including components, dynamic zones and populated relations) is replaced:
 * `json` with the stored document whose references are resolved, the other
 * formats with the rendered string. References resolve with the caller's
 * permissions (see services/references.js). Admin routes are never touched.
 *
 * `mex` is registered with `strapi.contentAPI.addQueryParams` (register.js),
 * so it is also accepted when `api.rest.strictParams` is on (Strapi then
 * validates it before the controller). An invalid value answers 400 on
 * Content API routes of `api::` content types. This global middleware runs
 * before the router, so the route is only known after `next()`: the check
 * runs there, and routes of other plugins (`/api/upload/files?mex=x`) and
 * admin routes are never changed, also with an invalid value.
 */

const PARAM = 'mex';
/**
 * 2.6: `?mex=html&mexBlockIds=true` marks every top-level block element with
 * `data-mex-block-id` and `data-mex-field-path` (renderer option `blockIds`);
 * with Strapi's preview header `strapi-encode-source-maps: true` also with
 * `data-strapi-source`. Other formats ignore it.
 */
const IDS_PARAM = 'mexBlockIds';
const IDS_VALUES = Object.freeze(['true', 'false']);
/** 2.13: `?mex=blocks&mexExtensions=true` (other formats ignore it). Same values as `mexBlockIds`. */
const EXTENSIONS_PARAM = 'mexExtensions';
/**
 * 2.25: `?mex=html&mexHeadingIds=true` gives every heading its stable anchor `id="mex-h-<blockId>"`
 * (renderer option `headingIds`, the ids the table of contents and the digest outline use);
 * `false` turns them off also when the value has a table of contents. Without it the default
 * stays (ids only with a `toc` block). Other formats ignore it. Same values as `mexBlockIds`.
 */
const HEADING_IDS_PARAM = 'mexHeadingIds';

/**
 * Throws Strapi's 400 for an invalid `true`/`false` query parameter.
 * @param {object} query - `ctx.query`.
 * @param {string} name - Parameter.
 * @throws {errors.ValidationError} When the value is present and not `true` or `false`.
 */
const checkSwitch = (query, name) => {
  const value = query[name];
  if (value !== undefined && (typeof value !== 'string' || !IDS_VALUES.includes(value))) {
    throw new errors.ValidationError(`Invalid query param ${name}`, {
      key: name,
      path: null,
      source: 'query',
      param: name,
    });
  }
};

/**
 * @param {object} strapi - Strapi instance.
 * @returns {string} REST prefix without a trailing slash.
 */
const restPrefix = (strapi) =>
  String(strapi.config.get('api.rest.prefix', '/api') || '/api').replace(/\/+$/, '') || '/api';

/**
 * Creates the Koa middleware.
 * @param {object} _config - Middleware config (unused).
 * @param {{ strapi: object }} context - Strapi.
 * @returns {Function} Koa middleware.
 */
const middleware = (_config, { strapi }) => {
  const logger = createLogger(strapi);

  /**
   * Answers 500 with Strapi's generic body (never the stored values).
   * @param {object} ctx - Koa context.
   */
  const fail = (ctx) => {
    ctx.status = 500;
    ctx.body = {
      data: null,
      error: { status: 500, name: 'InternalServerError', message: 'Internal Server Error', details: {} },
    };
  };

  /**
   * Gates the values of a plugin route's response (users, files): raw output only.
   * @param {object} ctx - Koa context.
   * @param {object} pluginSchema - Content type the route returns.
   * @returns {Promise<void>}
   */
  const gatePluginResponse = async (ctx, pluginSchema) => {
    if (ctx.status < 200 || ctx.status >= 300 || !ctx.body || typeof ctx.body !== 'object') return;
    const roots = [];
    if (Object.prototype.hasOwnProperty.call(ctx.body, 'data')) roots.push(ctx.body.data);
    else if (Object.prototype.hasOwnProperty.call(ctx.body, 'user')) roots.push(ctx.body.user);
    else roots.push(ctx.body);
    const targets = [];
    try {
      for (const root of roots)
        walkOutput(strapi, pluginSchema, root, (holder, key, attribute, locale, where) => {
          targets.push({ holder, key, value: holder[key], options: attribute && attribute.options, where });
        });
      if (!targets.length) return;
      const service = strapi.plugin('magic-editor-x').service('paywall');
      const gate = service.createGate({ ctx, auth: ctx.state.auth });
      for (const target of targets) {
        const teaser = await gate.teaserFor({
          value: target.value,
          options: target.options,
          entry: {
            uid: target.where.entry.model,
            documentId: target.where.entry.documentId,
            locale: target.where.entry.locale,
            attributes: target.where.node || null,
          },
          field: target.where.path,
        });
        if (teaser) target.holder[target.key] = service.teaser(target.value, teaser);
      }
      if (gate.touched()) {
        ctx.vary('Authorization');
        ctx.vary('Cookie');
        ctx.set('Cache-Control', 'private, no-cache');
      }
    } catch (error) {
      logger.error('Content API paywall check failed', error);
      fail(ctx);
    }
  };

  /**
   * 2.24: counts an agent or Markdown read and a read by a known crawler (analytics on). Only the
   * kind and the crawler's short name are counted; the `User-Agent` itself is never kept.
   * @param {object} ctx - Koa context.
   * @param {string|null} format - `mex` value of the request.
   */
  const countRead = (ctx, format) => {
    try {
      const counter = strapi.plugin('magic-editor-x').service('agentic-analytics');
      if (!counter.settings().enabled) return;
      if (format === AGENT_FORMAT) counter.count('agent_request');
      else if (format === 'markdown') counter.count('markdown_request');
      const crawler = crawlerOf(typeof ctx.get === 'function' ? ctx.get('user-agent') : '');
      if (crawler) counter.count('crawler_request', crawler);
    } catch {
      // Counting never changes a response.
    }
  };

  return async (ctx, next) => {
    const query = ctx.query || {};
    const prefix = restPrefix(strapi);
    const path = ctx.path || '';
    if (path !== prefix && !path.startsWith(`${prefix}/`)) return next();
    const wantsOutput = ctx.method === 'GET' && Object.prototype.hasOwnProperty.call(query, PARAM);
    await next();

    // Only Content API routes of `api::` content types; other plugins' routes stay untouched.
    const route = ctx.state && ctx.state.route;
    const uid = routeContentType(route);
    const schema = uid ? strapi.contentType(uid) : null;
    if (!schema) {
      // 2.20: the users-permissions and upload routes can populate entries: paywall only.
      const pluginUid = pluginRouteContentType(route);
      const pluginSchema = pluginUid ? strapi.contentType(pluginUid) : null;
      if (pluginSchema) await gatePluginResponse(ctx, pluginSchema);
      return;
    }
    const format = query[PARAM];
    // 2.21: `agent` exists only while `agentic.enabled` is on (otherwise it is an invalid value as before).
    const agenticOn = agenticEnabled(strapi);
    if (wantsOutput) {
      const known = OUTPUT_FORMATS.includes(format) || (agenticOn && format === AGENT_FORMAT);
      if (typeof format !== 'string' || !known) {
        throw new errors.ValidationError('Invalid query param mex', {
          key: PARAM,
          path: null,
          source: 'query',
          param: PARAM,
        });
      }
      checkSwitch(query, IDS_PARAM);
      checkSwitch(query, EXTENSIONS_PARAM);
      checkSwitch(query, HEADING_IDS_PARAM);
      // 2.25 (`api.noindex`, off by default): the site's own HTML is the page search engines
      // should index (`alternateLinks` canonical), not this API representation of it.
      if (ctx.status === 200 && strapi.config.get('plugin::magic-editor-x.api.noindex') === true)
        ctx.set('X-Robots-Tag', 'noindex');
    }
    // 2.24: aggregate counters (agentic.analytics, off by default): the kind only, never the caller.
    if (ctx.method === 'GET' && ctx.status === 200) countRead(ctx, wantsOutput ? format : null);
    // 2.20: the paywall applies to every Content API response that returns entries (also writes).
    const ok = wantsOutput ? ctx.status === 200 : ctx.status === 200 || ctx.status === 201;
    if (!ok || !ctx.body || typeof ctx.body !== 'object' || !('data' in ctx.body)) return;
    if (!wantsOutput && !/json/i.test(String(ctx.type || 'json'))) return;

    const targets = [];
    let gate;
    try {
      walkOutput(strapi, schema, ctx.body.data, (holder, key, attribute, locale, where) => {
        targets.push({
          holder,
          key,
          value: holder[key],
          locale,
          options: attribute && attribute.options,
          where,
        });
      });
      if (!targets.length) return;
      gate = strapi.plugin('magic-editor-x').service('paywall').createGate({ ctx, auth: ctx.state.auth });
      for (const target of targets) {
        const { where } = target;
        target.teaser = await gate.teaserFor({
          value: target.value,
          options: target.options,
          entry: {
            uid: where.entry.model,
            documentId: where.entry.documentId,
            locale: where.entry.locale,
            attributes: where.node || null,
          },
          field: where.path,
        });
      }
    } catch (error) {
      // Never fall back to the stored values: they may hold the gated part.
      logger.error('Content API paywall check failed', error);
      fail(ctx);
      return;
    }
    if (gate.touched()) {
      // Entitled and not entitled callers get different bodies for the same URL.
      ctx.vary('Authorization');
      ctx.vary('Cookie');
      ctx.set('Cache-Control', 'private, no-cache');
    }

    if (!wantsOutput) {
      // Stored JSON as before, gated values replaced by their teaser (`paywall: { gated: true, ... }`).
      const service = strapi.plugin('magic-editor-x').service('paywall');
      try {
        for (const target of targets)
          if (target.teaser) target.holder[target.key] = service.teaser(target.value, target.teaser);
      } catch (error) {
        logger.error('Content API paywall teaser failed', error);
        fail(ctx);
      }
      return;
    }

    const ids = query[IDS_PARAM];
    const withExtensions = query[EXTENSIONS_PARAM] === 'true' && format === 'blocks';
    const withIds = ids === 'true' && format === 'html';
    const withSource = withIds && Boolean(ctx.headers) && ctx.headers['strapi-encode-source-maps'] === 'true';
    const headingIds = format === 'html' ? query[HEADING_IDS_PARAM] : undefined;
    for (const target of targets) {
      if (withIds)
        target.render = {
          blockIds: { field: target.where.path, ...(withSource ? { strapiSource: target.where.entry } : {}) },
        };
      if (headingIds !== undefined)
        target.render = { ...(target.render || {}), headingIds: headingIds === 'true' };
      if (withExtensions) target.render = { extensions: true };
      // 2.21: entry identity and URL rules for `?mex=agent` and the digest's `agentic` key.
      if (agenticOn && (format === AGENT_FORMAT || format === 'digest'))
        target.render = {
          ...(target.render || {}),
          agentic: strapi
            .plugin('magic-editor-x')
            .service('agentic')
            .renderOptions({
              entry: {
                uid: target.where.entry.model,
                documentId: target.where.entry.documentId,
                locale: target.where.entry.locale,
                attributes: target.where.node || null,
              },
              options: target.options,
            }),
        };
    }
    const service = strapi.plugin('magic-editor-x').service('references');
    try {
      const output = await service.transform(
        targets.map(({ value, locale, options, render, teaser }) => ({
          value,
          locale,
          options,
          ...(render ? { render } : {}),
          teaser,
        })),
        {
          format,
          auth: ctx.state.auth,
          status: query.status === 'draft' ? 'draft' : 'published',
        }
      );
      targets.forEach((target, index) => {
        target.holder[target.key] = output[index];
      });
    } catch (error) {
      // Never fall back to the stored values (they may carry hrefs the caller may not resolve).
      logger.error('Content API output could not be rendered', error);
      fail(ctx);
    }
  };
};

module.exports = middleware;
module.exports.PARAM = PARAM;
module.exports.IDS_PARAM = IDS_PARAM;
module.exports.IDS_VALUES = IDS_VALUES;
module.exports.EXTENSIONS_PARAM = EXTENSIONS_PARAM;
module.exports.HEADING_IDS_PARAM = HEADING_IDS_PARAM;
