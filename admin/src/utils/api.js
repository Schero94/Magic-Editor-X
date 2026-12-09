/**
 * Admin API paths of the plugin (served under the Strapi backend URL).
 * Calls go through `useFetchClient` / `getFetchClient`, which add the admin
 * token and refresh it.
 */
export const API = {
  config: '/magic-editor-x/config',
  link: '/magic-editor-x/link',
  imageByFile: '/magic-editor-x/image/byFile',
  imageByUrl: '/magic-editor-x/image/byUrl',
  fileUpload: '/magic-editor-x/file/upload',
  mediaByUrl: '/magic-editor-x/media/byUrl',
  contentTypes: '/magic-editor-x/content-types',
  linkTypes: '/magic-editor-x/links/types',
  linkSearch: '/magic-editor-x/links/search',
  qualityLinks: '/magic-editor-x/quality/links',
  qualityLinkReport: '/magic-editor-x/quality/link-report',
  customBlocks: '/magic-editor-x/custom-blocks',
  customBlocksExport: '/magic-editor-x/custom-blocks/export',
  customBlocksImport: '/magic-editor-x/custom-blocks/import',
  customBlocksOrder: '/magic-editor-x/custom-blocks/order',
  customBlock: (id) => `/magic-editor-x/custom-blocks/${encodeURIComponent(id)}`,
  customBlockDuplicate: (id) => `/magic-editor-x/custom-blocks/${encodeURIComponent(id)}/duplicate`,
  collaborationSession: '/magic-editor-x/collaboration/session',
  history: '/magic-editor-x/history',
  historyItem: (id) => `/magic-editor-x/history/${encodeURIComponent(id)}`,
  // 2.12: "Changes since last publish".
  publishedVersion: '/magic-editor-x/published-version',
  // 2.12: Strapi's own admin route (`plugin::upload.read`): refresh an image after a crop.
  uploadFile: (id) => `/upload/files/${encodeURIComponent(id)}`,
  ai: (action) => `/magic-editor-x/ai/${encodeURIComponent(action)}`,
  aiAltText: '/magic-editor-x/ai/image/alt-text',
  aiField: (action) => `/magic-editor-x/ai/field/${encodeURIComponent(action)}`,
  aiBlocks: (action) => `/magic-editor-x/ai/blocks/${encodeURIComponent(action)}`,
  aiReview: (kind) => `/magic-editor-x/ai/review/${encodeURIComponent(kind)}`,
  grammarCheck: '/magic-editor-x/grammar/check',
  comments: '/magic-editor-x/comments',
  comment: (id) => `/magic-editor-x/comments/${encodeURIComponent(id)}`,
  commentReplies: (id) => `/magic-editor-x/comments/${encodeURIComponent(id)}/replies`,
  commentResolve: (id) => `/magic-editor-x/comments/${encodeURIComponent(id)}/resolve`,
  commentReopen: (id) => `/magic-editor-x/comments/${encodeURIComponent(id)}/reopen`,
  // 2.4: @mentions and notifications.
  commentMentionable: '/magic-editor-x/comments/mentionable',
  notifications: '/magic-editor-x/notifications',
  notificationsReadAll: '/magic-editor-x/notifications/read-all',
  notificationRead: (id) => `/magic-editor-x/notifications/${encodeURIComponent(id)}/read`,
  notificationUnread: (id) => `/magic-editor-x/notifications/${encodeURIComponent(id)}/unread`,
  suggestions: '/magic-editor-x/suggestions',
  suggestion: (id) => `/magic-editor-x/suggestions/${encodeURIComponent(id)}`,
  suggestionAccept: (id) => `/magic-editor-x/suggestions/${encodeURIComponent(id)}/accept`,
  suggestionReject: (id) => `/magic-editor-x/suggestions/${encodeURIComponent(id)}/reject`,
  templates: '/magic-editor-x/templates',
  templateTargets: '/magic-editor-x/templates/targets',
  templatesOrder: '/magic-editor-x/templates/order',
  template: (id) => `/magic-editor-x/templates/${encodeURIComponent(id)}`,
  templateDuplicate: (id) => `/magic-editor-x/templates/${encodeURIComponent(id)}/duplicate`,
  templateUsage: (id) => `/magic-editor-x/templates/${encodeURIComponent(id)}/usage`,
  templateVersions: (id) => `/magic-editor-x/templates/${encodeURIComponent(id)}/versions`,
  templateVersion: (id, versionId) =>
    `/magic-editor-x/templates/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`,
  templateVersionRestore: (id, versionId) =>
    `/magic-editor-x/templates/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/restore`,
  audit: '/magic-editor-x/audit',
  auditActors: '/magic-editor-x/audit/actors',
  linkSchedule: '/magic-editor-x/quality/link-schedule',
  linkScheduleRun: '/magic-editor-x/quality/link-schedule/run',
  settings: '/magic-editor-x/settings',
  settingsAiTest: '/magic-editor-x/settings/ai/test',
  settingsLanguageToolTest: '/magic-editor-x/settings/language-tool/test',
  // 2.5: entry side panel and homepage widgets.
  presence: '/magic-editor-x/presence',
  entrySummary: '/magic-editor-x/entry-summary',
  widgetOpenThreads: '/magic-editor-x/widgets/open-threads',
  widgetBrokenLinks: '/magic-editor-x/widgets/broken-links',
  // 2.5 "Use existing content".
  reuseTypes: '/magic-editor-x/reuse/types',
  reuseSource: '/magic-editor-x/reuse/source',
  // 2.13 migration wizard.
  migrationTypes: '/magic-editor-x/migration/types',
  migrationPreview: '/magic-editor-x/migration/preview',
  migrationBackup: '/magic-editor-x/migration/backup',
  migrationJobs: '/magic-editor-x/migration/jobs',
  migrationJob: (id) => `/magic-editor-x/migration/jobs/${encodeURIComponent(id)}`,
  migrationNext: (id) => `/magic-editor-x/migration/jobs/${encodeURIComponent(id)}/next`,
  migrationCancel: (id) => `/magic-editor-x/migration/jobs/${encodeURIComponent(id)}/cancel`,
  // 2.26 Settings > AI & Agentic Web.
  agenticStatus: '/magic-editor-x/agentic/status',
  agenticAnalytics: '/magic-editor-x/agentic/analytics',
  // 2.26 editor: paywall offers for the break block and the agent preview.
  agenticOffers: '/magic-editor-x/agentic/offers',
  agenticPreview: '/magic-editor-x/agentic/preview',
};

/**
 * Returns the API error message and code from a fetch client error.
 * @param {unknown} error - Error thrown by the fetch client.
 * @returns {{ status: number|null, message: string|null, code: string|null, details: object|null }} Error info.
 */
export const readApiError = (error) => {
  const response = error && error.response;
  const body = response && response.data;
  const apiError = body && body.error;
  // Strapi's fetch client (FetchError) puts the HTTP status on the error and the body in `response.data`.
  const status =
    (response && response.status) ||
    (error && typeof error.status === 'number' ? error.status : null) ||
    (apiError && typeof apiError.status === 'number' ? apiError.status : null);
  return {
    status: status || null,
    message: (apiError && apiError.message) || (body && body.message) || null,
    code: (apiError && apiError.details && apiError.details.code) || null,
    details: (apiError && apiError.details) || null,
  };
};
