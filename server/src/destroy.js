'use strict';

const { createLogger } = require('./utils/logger');
const { unsubscribeCommentAuthorCleanup } = require('./utils/comment-retention');
const { unsubscribeAuditActorCleanup } = require('./utils/audit-trail');
const { unsubscribePublicAccessReset } = require('./utils/public-access');
const { unregisterReleaseReadiness } = require('./utils/release-readiness');
const { clearActiveBlocks } = require('../../shared/blocks/active.mjs');
const { clearActiveAnnotations } = require('../../shared/blocks/annotations.mjs');
const { resetMcp } = require('./mcp');

/**
 * Stops the collaboration server and its timers, removes the link check cron
 * job and the comment author cleanup subscription.
 * @param {{ strapi: import('@strapi/strapi').Core.Strapi }} context - Strapi.
 */
module.exports = async ({ strapi }) => {
  unsubscribeCommentAuthorCleanup(strapi);
  unsubscribeAuditActorCleanup(strapi);
  unregisterReleaseReadiness(strapi);
  try {
    strapi.plugin('magic-editor-x').service('audit').stop();
  } catch (error) {
    createLogger(strapi).error('audit trail shutdown failed', error);
  }
  // 2.7: restore Strapi's entity validator functions.
  try {
    await strapi.plugin('magic-editor-x').service('core-blocks').stop();
  } catch (error) {
    createLogger(strapi).error('Core Blocks bridge shutdown failed', error);
  }
  // A new Strapi instance in the same process registers its blocks again.
  clearActiveBlocks();
  clearActiveAnnotations();
  // 2.5: Strapi drops its MCP registrations with the instance; a new one registers again.
  await resetMcp();
  // 2.24: save the buffered agentic counters.
  try {
    await strapi.plugin('magic-editor-x').service('agentic-analytics').stop();
  } catch (error) {
    createLogger(strapi).error('agentic analytics shutdown failed', error);
  }
  // 2.25: send the IndexNow URLs that are still waiting (bounded by the request time limit).
  try {
    await strapi.plugin('magic-editor-x').service('index-now').stop();
  } catch (error) {
    createLogger(strapi).error('IndexNow shutdown failed', error);
  }
  unsubscribePublicAccessReset(strapi);
  try {
    strapi.plugin('magic-editor-x').service('link-schedule').stop();
  } catch (error) {
    createLogger(strapi).error('link check shutdown failed', error);
  }
  try {
    await strapi.plugin('magic-editor-x').service('collaboration').stop();
  } catch (error) {
    createLogger(strapi).error('collaboration shutdown failed', error);
  }
};
