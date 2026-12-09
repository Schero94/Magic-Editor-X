'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { service } = require('./helpers');
const {
  z,
  errors,
  parseOrThrow,
  apiUidSchema,
  documentIdSchema,
  fieldPathSchema,
  localeSchema,
} = require('../utils/validation');
const { createRateLimiter } = require('../utils/rate-limit');
const { crawlerOf, KNOWN_CRAWLERS } = require('../../../shared/agentic/crawlers.mjs');
const { OFFER_ID } = require('../../../shared/agentic/offers.mjs');
const { CAMPAIGN_ID } = require('../../../shared/agentic/sponsored.mjs');

/**
 * 2.24 agentic manifest, feeds and analytics (Content API routes at
 * `/api/magic-editor-x/agentic/...`, one admin route).
 *
 * Public routes are read-only (manifest, feeds) or count-only (click beacon), answer 404 while
 * their switch is off, are rate limited per client in this process, and never read or return
 * anything an anonymous Content API caller could not read. Rate-limit keys are a salted hash of
 * the client address (IPv6 grouped by /64), kept in memory only; nothing about the client is
 * stored or logged.
 */

/** Salt of the in-memory client hash (new per process, never stored). */
const SALT = randomBytes(16).toString('hex');

/** `?page=` of a feed. */
const pageSchema = z.strictObject({ page: z.coerce.number().int().min(1).max(1000).default(1) });

/** Click beacon body. */
const clickSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('offer_click'), offer: z.string().regex(OFFER_ID) }),
  z.strictObject({ type: z.literal('sponsored_click'), campaign: z.string().regex(CAMPAIGN_ID) }),
]);

/** Server-side conversion report body. */
const conversionSchema = z
  .strictObject({
    type: z.enum(['conversion', 'payment_completed']),
    offer: z.string().regex(OFFER_ID).optional(),
    campaign: z.string().regex(CAMPAIGN_ID).optional(),
  })
  .refine((value) => !(value.offer && value.campaign), { message: 'Name an offer or a campaign, not both' });

/** Crawler visit reported by the public front end (2.25): a known crawler's short name only. */
const visitSchema = z.strictObject({
  crawler: z.enum(KNOWN_CRAWLERS.map((crawler) => crawler.name)),
});

/** `GET /agentic/analytics` query. */
const analyticsSchema = z.strictObject({ days: z.coerce.number().int().min(1).max(366).default(30) });

/** `GET /agentic/status` takes no query parameters (2.26). */
const emptyQuerySchema = z.strictObject({});

/** Most blocks an agent preview renders (2.26); the body parser bounds the request size too. */
const MAX_PREVIEW_BLOCKS = 5000;

/**
 * `POST /agentic/preview` body (2.26): the field, the editor's current value and the plain form
 * values of the entry (title, description, slug, dates) the outputs may name. Unknown keys fail.
 */
const previewSchema = z.strictObject({
  uid: apiUidSchema,
  field: fieldPathSchema,
  documentId: documentIdSchema.optional(),
  locale: localeSchema.nullish(),
  value: z.looseObject({
    blocks: z.array(z.looseObject({ type: z.string().min(1).max(64) })).max(MAX_PREVIEW_BLOCKS),
  }),
  attributes: z
    .record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,79}$/), z.unknown())
    .refine((record) => Object.keys(record).length <= 200, { message: 'Too many attributes' })
    .optional(),
});

/**
 * Rate-limit key of a client: a salted hash of `ctx.ip` (IPv6 /64). `ctx.ip` honours
 * `X-Forwarded-For` only when `server.proxy` is on, so the header cannot be forged past it.
 * @param {object} ctx - Koa context.
 * @returns {string} Key.
 */
const clientKey = (ctx) => {
  let ip = String(ctx.ip || '');
  if (ip.includes(':') && !ip.startsWith('::ffff:')) ip = ip.split(':').slice(0, 4).join(':');
  return createHash('sha256').update(SALT).update(ip).digest('hex').slice(0, 24);
};

/**
 * Refuses every caller that did not authenticate with a Content API token (users-permissions
 * users included). Strapi has already checked the token and its permission for the route.
 * @param {object} ctx - Koa context.
 * @param {string} message - Error message.
 * @throws {errors.ForbiddenError} Without an API token.
 */
const requireApiToken = (ctx, message) => {
  const strategy = ctx.state && ctx.state.auth && ctx.state.auth.strategy;
  if (!strategy || !['api-token', 'content-api-token'].includes(strategy.name))
    throw new errors.ForbiddenError(message);
};

/**
 * @param {{ strapi: object }} context - Strapi.
 * @returns {object} Controller.
 */
module.exports = ({ strapi }) => {
  let limiter = null;
  let limiterKey = '';

  const feeds = () => service(strapi, 'agentic-feeds');
  const analytics = () => service(strapi, 'agentic-analytics');

  /**
   * Counts a request of a public route and answers 429 when the client is over the limit.
   * @param {object} ctx - Koa context.
   * @param {string} route - Route name.
   * @returns {boolean} Whether the request may go on.
   */
  const allow = (ctx, route) => {
    const { max, windowMs } = feeds().settings().rateLimit;
    if (!limiter || limiterKey !== `${max}:${windowMs}`) {
      limiter = createRateLimiter({ max, windowMs, maxKeys: 20000 });
      limiterKey = `${max}:${windowMs}`;
    }
    const hit = limiter.hit(`${route}:${clientKey(ctx)}`);
    if (hit.allowed) return true;
    ctx.set('Retry-After', String(Math.max(1, Math.ceil(hit.retryAfterMs / 1000))));
    ctx.status = 429;
    ctx.body = { error: { status: 429, name: 'TooManyRequests', message: 'Too many requests' } };
    return false;
  };

  /**
   * Counts a public read and the crawler that made it (analytics on).
   * @param {object} ctx - Koa context.
   * @param {string} kind - Counter kind.
   */
  const countRead = (ctx, kind) => {
    const counter = analytics();
    if (!counter.count(kind)) return;
    const crawler = crawlerOf(ctx.get('user-agent'));
    if (crawler) counter.count('crawler_request', crawler);
  };

  /**
   * Sends public JSON with `Cache-Control`, a strong `ETag` and 304 for a matching `If-None-Match`.
   * @param {object} ctx - Koa context.
   * @param {object} body - JSON body.
   */
  const sendPublic = (ctx, body) => {
    const text = JSON.stringify(body);
    const { maxAge } = feeds().settings();
    ctx.status = 200;
    ctx.set('Cache-Control', `public, max-age=${maxAge}`);
    ctx.set('X-Content-Type-Options', 'nosniff');
    ctx.set('ETag', `"${createHash('sha256').update(text).digest('base64url').slice(0, 32)}"`);
    if (ctx.fresh) {
      ctx.status = 304;
      ctx.body = null;
      return;
    }
    ctx.type = 'application/json; charset=utf-8';
    ctx.body = text;
  };

  return {
    /**
     * @route GET /api/magic-editor-x/agentic/manifest
     * @auth none (public; `auth: false`): the manifest holds only public URLs and settings.
     * @access 404 unless `agentic.enabled`, `agentic.manifest.enabled` and `agentic.publicUrl`.
     * @sideeffect Counts `manifest_request` (analytics on).
     */
    async manifest(ctx) {
      const body = feeds().manifest();
      if (!body) return ctx.notFound();
      if (!allow(ctx, 'manifest')) return undefined;
      countRead(ctx, 'manifest_request');
      sendPublic(ctx, body);
      return undefined;
    },

    /**
     * @route GET /api/magic-editor-x/agentic/feeds/offers?page
     * @auth none (public; `auth: false`): available paywall offers are public by definition.
     * @access 404 unless `agentic.feeds.offers.enabled`.
     * @sideeffect Counts `offer_feed_request` (analytics on).
     * @throws {errors.ValidationError} For an invalid `page`.
     */
    async offers(ctx) {
      const { page } = parseOrThrow(pageSchema, ctx.query || {});
      const body = feeds().offerFeed(page);
      if (!body) return ctx.notFound();
      if (!allow(ctx, 'offers')) return undefined;
      countRead(ctx, 'offer_feed_request');
      sendPublic(ctx, body);
      return undefined;
    },

    /**
     * @route GET /api/magic-editor-x/agentic/feeds/sponsored?page
     * @auth none (public; `auth: false`): only published entries of types whose `find` the Public
     *   role has, cut at the paywall, active campaigns only.
     * @access 404 unless `agentic.feeds.sponsored.enabled`.
     * @sideeffect Counts `sponsored_feed_request` (analytics on).
     * @throws {errors.ValidationError} For an invalid `page`.
     */
    async sponsored(ctx) {
      const { page } = parseOrThrow(pageSchema, ctx.query || {});
      if (!feeds().settings().sponsoredOn) return ctx.notFound();
      if (!allow(ctx, 'sponsored')) return undefined;
      const body = await feeds().sponsoredFeed(page);
      if (!body) return ctx.notFound();
      countRead(ctx, 'sponsored_feed_request');
      sendPublic(ctx, body);
      return undefined;
    },

    /**
     * Click beacon of the public site (`navigator.sendBeacon` or a click route on your server).
     * @route POST /api/magic-editor-x/agentic/events
     * @auth none (public; `auth: false`): it can only add one to a click counter of a known offer
     *   or an active campaign; nothing is returned or stored about the caller.
     * @access 404 unless analytics and `agentic.analytics.clicks` are on.
     * @sideeffect Counts `offer_click` or `sponsored_click`.
     * @throws {errors.ValidationError} For an unknown type or a malformed id.
     */
    async event(ctx) {
      const current = analytics().settings();
      if (!current.enabled || !current.clicks) return ctx.notFound();
      if (!allow(ctx, 'events')) return undefined;
      const body = parseOrThrow(clickSchema, ctx.request.body || {});
      if (body.type === 'offer_click') {
        if (feeds().knownOffers().has(body.offer)) analytics().count('offer_click', body.offer);
      } else {
        const known = await feeds().knownCampaigns();
        // Without the sponsored feed no campaign can be checked: the click counts without an id.
        if (known === null) analytics().count('sponsored_click');
        else if (known.has(body.campaign)) analytics().count('sponsored_click', body.campaign);
      }
      ctx.status = 204;
      ctx.body = null;
      return undefined;
    },

    /**
     * Conversion reported by the publisher's server (for example after a payment webhook).
     * @route POST /api/magic-editor-x/agentic/conversions
     * @auth Content API token only (full-access, or custom with
     *   `plugin::magic-editor-x.agentic.conversion`); users-permissions users get 403.
     * @access 404 unless analytics is on.
     * @sideeffect Counts `conversion` or `payment_completed` (with `offer.<id>`/`campaign.<id>`).
     * @throws {errors.ForbiddenError} Without an API token.
     * @throws {errors.ValidationError} For an invalid body.
     */
    async conversion(ctx) {
      if (!analytics().settings().enabled) return ctx.notFound();
      requireApiToken(ctx, 'Conversions can only be reported with an API token');
      const body = parseOrThrow(conversionSchema, ctx.request.body || {});
      const detail = body.offer
        ? `offer.${body.offer}`
        : body.campaign
          ? `campaign.${body.campaign}`
          : undefined;
      analytics().count(body.type, detail);
      ctx.status = 204;
      ctx.body = null;
      return undefined;
    },

    /**
     * Page view by a known crawler, reported by the public front end (2.25; `reportCrawlerVisit`
     * in `magic-editor-x/agentic`). The front end classifies the `User-Agent` itself and sends
     * only the crawler's short name; Strapi never sees the header, the page or the visitor.
     * @route POST /api/magic-editor-x/agentic/visits
     * @auth Content API token only (full-access, or custom with
     *   `plugin::magic-editor-x.agentic.visit`); users-permissions users get 403. A request
     *   header is never trusted for this count: only the token holder decides what is reported.
     * @access 404 unless analytics is on.
     * @sideeffect Counts `crawler_visit` with the crawler name.
     * @throws {errors.ForbiddenError} Without an API token.
     * @throws {errors.ValidationError} For an unknown crawler or any other body field.
     */
    async visit(ctx) {
      if (!analytics().settings().enabled) return ctx.notFound();
      requireApiToken(ctx, 'Crawler visits can only be reported with an API token');
      const body = parseOrThrow(visitSchema, ctx.request.body || {});
      analytics().count('crawler_visit', body.crawler);
      ctx.status = 204;
      ctx.body = null;
      return undefined;
    },

    /**
     * @route GET /magic-editor-x/agentic/analytics?days
     * @auth admin; plugin::magic-editor-x.analytics.read
     * @access Aggregate counters only (no personal data exists to return).
     * @throws {errors.ValidationError} For an invalid `days`.
     */
    async analytics(ctx) {
      const { days } = parseOrThrow(analyticsSchema, ctx.query || {});
      ctx.body = { data: await analytics().summary({ days }) };
    },

    /**
     * @route GET /magic-editor-x/agentic/status
     * @auth admin; plugin::magic-editor-x.settings.read
     * @access Read-only state of the config-only agentic options (2.26): switches, problems,
     *   counts. Never the IndexNow key, paywall roles or token types, or the `isEntitled` hook.
     * @throws {errors.ValidationError} For any query parameter.
     */
    async status(ctx) {
      parseOrThrow(emptyQuerySchema, ctx.query || {});
      ctx.body = { data: service(strapi, 'agentic-status').status() };
    },

    /**
     * @route GET /magic-editor-x/agentic/offers
     * @auth admin; plugin::magic-editor-x.access
     * @access The configured paywall offers for the break block's picker and the field option
     *   (2.26): id, title and state only (no price, URL or terms).
     * @throws {errors.ValidationError} For any query parameter.
     */
    async offerChoices(ctx) {
      parseOrThrow(emptyQuerySchema, ctx.query || {});
      ctx.body = { data: service(strapi, 'agentic-editor').offers() };
    },

    /**
     * @route POST /magic-editor-x/agentic/preview
     * @auth admin; plugin::magic-editor-x.access
     * @access Content Manager read access to the document, locale and field (`access.checkField`);
     *   for an entry that is not saved yet, read or create permission on the type and field. The
     *   output is rendered from the posted value for an anonymous reader without access (2.26):
     *   paywall cut, no reference to another entry or file resolved.
     * @throws {errors.ValidationError} For an invalid body.
     * @throws {errors.NotFoundError} When the field cannot be read.
     */
    async preview(ctx) {
      const body = parseOrThrow(previewSchema, ctx.request.body || {});
      ctx.body = {
        data: await service(strapi, 'agentic-editor').preview({
          userAbility: ctx.state.userAbility,
          ...body,
        }),
      };
    },
  };
};
