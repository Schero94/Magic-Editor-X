'use strict';

/**
 * RBAC actions of Magic Editor X. Registered in bootstrap; the admin mirrors
 * the ids in admin/src/permissions.js for menu links and screens.
 *
 * `access` keeps its 1.x uid so existing roles keep using the editor after the
 * upgrade.
 */

const PLUGIN = 'magic-editor-x';

const ACTIONS = Object.freeze({
  access: `plugin::${PLUGIN}.access`,
  collaborate: `plugin::${PLUGIN}.collaborate`,
  ai: `plugin::${PLUGIN}.ai.use`,
  customBlocksManage: `plugin::${PLUGIN}.custom-blocks.manage`,
  settingsRead: `plugin::${PLUGIN}.settings.read`,
  settingsUpdate: `plugin::${PLUGIN}.settings.update`,
  commentsRead: `plugin::${PLUGIN}.comments.read`,
  commentsWrite: `plugin::${PLUGIN}.comments.write`,
  commentsModerate: `plugin::${PLUGIN}.comments.moderate`,
  grammar: `plugin::${PLUGIN}.grammar.use`,
  templatesManage: `plugin::${PLUGIN}.templates.manage`,
  auditRead: `plugin::${PLUGIN}.audit.read`,
  suggestionsCreate: `plugin::${PLUGIN}.suggestions.create`,
  suggestionsReview: `plugin::${PLUGIN}.suggestions.review`,
  // 2.5: MCP tools for AI clients (admin tokens).
  mcpUse: `plugin::${PLUGIN}.mcp.use`,
  // 2.17: MCP tool mex_edit_field (direct draft writes by AI agents).
  mcpWrite: `plugin::${PLUGIN}.mcp.write`,
  // 2.13: admin migration wizard.
  migrate: `plugin::${PLUGIN}.migrate.run`,
  // 2.24: aggregate agentic analytics (counters only).
  analyticsRead: `plugin::${PLUGIN}.analytics.read`,
});

const ACTION_DEFINITIONS = [
  { uid: 'access', displayName: 'Use the editor (uploads, link previews, custom blocks, version history)' },
  { uid: 'collaborate', displayName: 'Edit together in real time' },
  { uid: 'ai.use', displayName: 'Use the AI assistant' },
  { uid: 'custom-blocks.manage', displayName: 'Manage custom blocks' },
  { uid: 'settings.read', displayName: 'Read settings' },
  { uid: 'settings.update', displayName: 'Update settings' },
  { uid: 'comments.read', displayName: 'Read block comments' },
  {
    uid: 'comments.write',
    displayName: 'Write block comments (comment, reply, resolve, edit and delete own)',
  },
  { uid: 'comments.moderate', displayName: "Moderate block comments (delete anyone's)" },
  { uid: 'grammar.use', displayName: 'Use the grammar check (LanguageTool)' },
  { uid: 'templates.manage', displayName: 'Manage templates and block patterns' },
  { uid: 'audit.read', displayName: 'Read the audit trail (who changed what and when)' },
  {
    uid: 'suggestions.create',
    displayName: 'Suggest block changes (read access to the entry is enough; withdraw own)',
  },
  {
    uid: 'suggestions.review',
    displayName: 'Review block suggestions (accept or reject; needs update access to the entry)',
  },
  // 2.5: give this to an admin token so AI clients can use the Magic Editor X MCP tools.
  {
    uid: 'mcp.use',
    displayName:
      'Use the MCP tools (convert, validate, render and read fields the token can read; suggest changes with suggestions.create; admin tokens)',
  },
  // 2.17: direct writes by AI agents; Content Manager update on the entry and field is checked as well.
  {
    uid: 'mcp.write',
    displayName:
      'Let AI agents change field drafts through MCP (needs update access to the entry; admin tokens)',
  },
  // 2.13: Settings > Migrate content (Content Manager rights on the type are checked as well).
  {
    uid: 'migrate.run',
    displayName: 'Migrate content into Magic Editor X fields (preview, backup, run)',
  },
  // 2.24: daily counters of agent, feed and crawler requests, clicks and reported conversions.
  { uid: 'analytics.read', displayName: 'Read agentic analytics (aggregate counters, no personal data)' },
];

/**
 * Registers the plugin actions with the admin permission provider.
 * @param {import('@strapi/strapi').Core.Strapi} strapi - Strapi instance.
 * @returns {Promise<void>}
 * @throws {Error} When the admin permission service is missing.
 */
const registerPermissions = async (strapi) => {
  const actionProvider = strapi.admin?.services?.permission?.actionProvider;
  if (typeof actionProvider?.registerMany !== 'function') {
    throw new Error('Strapi admin permission action provider is not available');
  }
  await actionProvider.registerMany(
    ACTION_DEFINITIONS.map((action) => ({ section: 'plugins', pluginName: PLUGIN, ...action }))
  );
};

/**
 * Route policy list: authenticated admin plus every listed action.
 * @param {...string} actions - Required action ids.
 * @returns {Array} Policies.
 */
const requireActions = (...actions) => [
  'admin::isAuthenticatedAdmin',
  { name: 'admin::hasPermissions', config: { actions } },
];

module.exports = { PLUGIN, ACTIONS, ACTION_DEFINITIONS, registerPermissions, requireActions };
