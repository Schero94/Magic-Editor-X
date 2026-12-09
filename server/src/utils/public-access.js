'use strict';

/**
 * Whether the users-permissions Public role may `find` a content type: the one rule for what the
 * plugin lists or announces to anonymous readers (2.24 sponsored feed, 2.25 IndexNow).
 *
 * - Without users-permissions nothing counts as public.
 * - A lookup that fails counts as not public (fail closed) and is not remembered, so the next
 *   call asks the database again.
 * - Answers are kept per Strapi instance for `PUBLIC_ACCESS_CACHE_MS` and dropped at once when a
 *   users-permissions permission or role is written through Strapi in this process (database
 *   lifecycles, see `subscribePublicAccessReset`). Another process of a cluster sees a change
 *   within the cache time.
 */

/** How long an answer is kept. */
const PUBLIC_ACCESS_CACHE_MS = 30 * 1000;
/** Writes to these models drop every kept answer. */
const PUBLIC_ACCESS_MODELS = Object.freeze([
  'plugin::users-permissions.permission',
  'plugin::users-permissions.role',
]);

const caches = new WeakMap();
const unsubscribers = new WeakMap();

/**
 * Kept answers of one Strapi instance.
 * @param {object} strapi - Strapi.
 * @returns {Map<string, { answer: Promise<boolean>, until: number }>} Cache.
 */
const cacheOf = (strapi) => {
  let cache = caches.get(strapi);
  if (!cache) {
    cache = new Map();
    caches.set(strapi, cache);
  }
  return cache;
};

/**
 * Whether users-permissions is installed.
 * @param {object} strapi - Strapi.
 * @returns {boolean} Result.
 */
const hasUsersPermissions = (strapi) => {
  try {
    return Boolean(strapi.plugin('users-permissions'));
  } catch {
    return false;
  }
};

/**
 * Whether the Public role may `find` the content type.
 * @param {import('@strapi/strapi').Core.Strapi} strapi - Strapi.
 * @param {string} uid - Content type.
 * @returns {Promise<boolean>} Result (never rejects).
 */
const publicCanFind = (strapi, uid) => {
  if (typeof uid !== 'string' || !uid || !hasUsersPermissions(strapi)) return Promise.resolve(false);
  const cache = cacheOf(strapi);
  const now = Date.now();
  const kept = cache.get(uid);
  if (kept && kept.until > now) return kept.answer;
  const entry = { answer: null, until: now + PUBLIC_ACCESS_CACHE_MS };
  entry.answer = (async () => {
    try {
      const permission = await strapi.db
        .query('plugin::users-permissions.permission')
        .findOne({ where: { action: `${uid}.find`, role: { type: 'public' } }, select: ['id'] });
      return Boolean(permission);
    } catch {
      if (cache.get(uid) === entry) cache.delete(uid);
      return false;
    }
  })();
  cache.set(uid, entry);
  return entry.answer;
};

/**
 * Drops every kept answer of the instance.
 * @param {object} strapi - Strapi.
 */
const clearPublicAccess = (strapi) => {
  caches.delete(strapi);
};

/**
 * Drops the kept answers whenever a users-permissions permission or role is written (call in
 * bootstrap: the database exists then).
 * @param {import('@strapi/strapi').Core.Strapi} strapi - Strapi.
 */
const subscribePublicAccessReset = (strapi) => {
  const reset = () => clearPublicAccess(strapi);
  const unsubscribe = strapi.db.lifecycles.subscribe({
    models: [...PUBLIC_ACCESS_MODELS],
    afterCreate: reset,
    afterCreateMany: reset,
    afterUpdate: reset,
    afterUpdateMany: reset,
    afterDelete: reset,
    afterDeleteMany: reset,
  });
  if (typeof unsubscribe === 'function') unsubscribers.set(strapi, unsubscribe);
};

/**
 * Removes the subscription and the kept answers (call in destroy).
 * @param {object} strapi - Strapi.
 */
const unsubscribePublicAccessReset = (strapi) => {
  const unsubscribe = unsubscribers.get(strapi);
  if (unsubscribe) unsubscribe();
  unsubscribers.delete(strapi);
  clearPublicAccess(strapi);
};

module.exports = {
  PUBLIC_ACCESS_CACHE_MS,
  PUBLIC_ACCESS_MODELS,
  publicCanFind,
  clearPublicAccess,
  subscribePublicAccessReset,
  unsubscribePublicAccessReset,
};
