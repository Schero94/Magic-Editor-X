'use strict';

const { createLogger } = require('./utils/logger');
const { paletteOf } = require('./utils/inline-policy');
const { paletteContrastIssues } = require('../../shared/quality.mjs');
const { registerPermissions } = require('./permissions');
const { subscribeCommentAuthorCleanup } = require('./utils/comment-retention');
const { subscribeAuditActorCleanup } = require('./utils/audit-trail');
const { subscribePublicAccessReset } = require('./utils/public-access');
const { wrapAiLocalizations } = require('./utils/ai-localization-guard');
const { registerMediaSigning } = require('./utils/media-signing');
const { registerComponentOutputOnRead } = require('./utils/component-read');

/**
 * Bootstrap: RBAC actions, plugin tables, migrations, the response parser
 * and the collaboration server. Failures are logged at error level and never
 * hidden behind the debug flag.
 * @param {{ strapi: import('@strapi/strapi').Core.Strapi }} context - Strapi.
 */
module.exports = async ({ strapi }) => {
  const logger = createLogger(strapi);
  const plugin = strapi.plugin('magic-editor-x');
  await registerPermissions(strapi);

  const removed = [
    'enabledTools',
    'linkPreviewTimeout',
    'maxImageSize',
    'maxFileSize',
    'allowedImageTypes',
  ].filter((key) => strapi.config.get(`plugin::magic-editor-x.${key}`) !== undefined);
  for (const key of ['sessionTTL', 'wsPath', 'wsUrl', 'allowedAdminRoles', 'allowedAdminUserIds', 'cors']) {
    if (strapi.config.get(`plugin::magic-editor-x.collaboration.${key}`) !== undefined)
      removed.push(`collaboration.${key}`);
  }
  if (removed.length)
    logger.warn(`ignoring 1.x config keys: ${removed.join(', ')} (see the 2.0 migration guide)`);

  try {
    await plugin.service('store').init();
    await plugin.service('migrations').run();
  } catch (error) {
    logger.error('database setup failed', error);
  }

  // Code-registered blocks (custom block SDK): a Settings block with the same name stops the start.
  await plugin.service('blocks').verify();
  // 2.5: colour tokens whose combinations are below WCAG AA; Settings > Magic Editor X lists them.
  const lowContrast = paletteContrastIssues(paletteOf(strapi)).length;
  if (lowContrast)
    logger.warn(
      `palette: ${lowContrast} colour/highlight combination(s) are below the 4.5:1 contrast ratio (Settings > Magic Editor X > Configuration lists them)`
    );

  // The plugin never changes the CSP; it only tells the owner what the editor preview needs.
  try {
    const csp = plugin.service('settings').inspectAdminCsp();
    if (csp.frameSrcMissing.length || csp.imgSrcMissing) {
      logger.debug(
        'the admin Content Security Policy blocks some editor embeds or external images; Settings > Magic Editor X > Configuration shows the sources to add'
      );
    }
  } catch (error) {
    logger.error('the admin Content Security Policy could not be inspected', error);
  }

  // Strapi i18n AI translations (2.4): only text strings of editor fields reach the provider,
  // and the answer is rebuilt from the source locale (utils/ai-localization-guard.js).
  try {
    wrapAiLocalizations(strapi);
  } catch (error) {
    logger.error('Strapi AI translations could not be guarded', error);
  }

  // 2.5: private upload providers: Media Library URLs in editor values are signed on read and
  // never stored signed (Document Service middleware, like Strapi's own for media fields).
  try {
    if (await registerMediaSigning(strapi)) logger.info('private upload provider: media URLs are signed');
  } catch (error) {
    logger.error('media URL signing could not be registered', error);
  }
  // 2.6: plain Content API and GraphQL reads return component blocks like `?mex=` does (current schema only).
  try {
    registerComponentOutputOnRead(strapi);
  } catch (error) {
    logger.error('component block output could not be registered', error);
  }

  // 2.7: Core Blocks bridge (opt-in): custom blocks of Strapi's core Blocks field pass Strapi's
  // validation when their type is registered. Never throws; problems are logged once.
  try {
    await plugin.service('core-blocks').start();
  } catch (error) {
    logger.error('the Core Blocks bridge could not start', error);
  }

  // Opt-in output transform (`?mex=`); registered first so it runs after the 1.x string parser below.
  strapi.server.use(plugin.middleware('render-output')({}, { strapi }));

  if (strapi.config.get('plugin::magic-editor-x.api.autoParseJSON') !== false) {
    strapi.server.use(plugin.middleware('parse-editor-fields')({}, { strapi }));
  }

  // 2.24/2.25: the sponsored feed and IndexNow keep "may the Public role find this type?" for a
  // short time; a users-permissions permission or role write drops it at once.
  try {
    subscribePublicAccessReset(strapi);
  } catch (error) {
    logger.error('Public role changes could not be watched', error);
  }

  // 2.25: IndexNow is requested but cannot send; the message names the missing piece, never a value.
  try {
    const indexNow = plugin.service('index-now').settings();
    if (indexNow.requested && !indexNow.enabled)
      logger.warn(`IndexNow is on but not ready (${indexNow.problem}); no page URLs are submitted`);
    else if (indexNow.enabled) logger.info('IndexNow: changed public pages are submitted');
  } catch (error) {
    logger.error('the IndexNow settings could not be read', error);
  }

  try {
    // Opt-in scheduled external link check (one process per fire time, see services/link-schedule.js).
    if (plugin.service('link-schedule').schedule()) logger.info('scheduled link check is on');
  } catch (error) {
    logger.error('the scheduled link check could not be registered', error);
  }

  try {
    await plugin.service('collaboration').start();
  } catch (error) {
    logger.error('live collaboration could not start', error);
  }

  // Permission changes reach open collaboration sockets on every process
  // within about a second (cluster-wide signal, see services/collaboration.js).
  const onPermissionChange = () => {
    plugin
      .service('collaboration')
      .permissionsChanged()
      .catch(() => {});
  };
  strapi.db.lifecycles.subscribe({
    models: ['admin::permission', 'admin::role', 'admin::user'],
    afterCreate: onPermissionChange,
    afterCreateMany: onPermissionChange,
    afterUpdate: onPermissionChange,
    afterUpdateMany: onPermissionChange,
    afterDelete: onPermissionChange,
    afterDeleteMany: onPermissionChange,
  });

  // Block comments: clear the author snapshot of deleted admin users.
  subscribeCommentAuthorCleanup(strapi);

  // Audit trail (2.4): hourly retention pruning, Enterprise Audit Logs when available,
  // anonymised actors of deleted admin users.
  try {
    plugin.service('audit').start();
  } catch (error) {
    logger.error('the audit trail could not start', error);
  }
  subscribeAuditActorCleanup(strapi);
};
