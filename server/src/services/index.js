'use strict';

module.exports = {
  store: require('./store'),
  access: require('./access'),
  links: require('./links'),
  references: require('./references'),
  quality: require('./quality'),
  'link-schedule': require('./link-schedule'),
  editor: require('./editor'),
  settings: require('./settings'),
  ai: require('./ai'),
  grammar: require('./grammar'),
  'custom-blocks': require('./custom-blocks'),
  blocks: require('./blocks'),
  history: require('./history'),
  // 2.12: published version of a field ("Changes since last publish")
  published: require('./published'),
  comments: require('./comments'),
  'comment-notifications': require('./comment-notifications'),
  suggestions: require('./suggestions'),
  templates: require('./templates'),
  'synced-versions': require('./synced-versions'),
  audit: require('./audit'),
  collaboration: require('./collaboration'),
  migrations: require('./migrations'),
  migrate: require('./migrate'),
  // 2.13: admin migration wizard on top of `migrate`
  'migration-wizard': require('./migration-wizard'),
  // 2.5 entry panel and homepage widgets
  'entry-panel': require('./entry-panel'),
  reuse: require('./reuse'),
  // 2.5: private upload providers (signed Media Library URLs)
  media: require('./media'),
  // 2.7: Core Blocks bridge (custom blocks in Strapi's core Blocks field)
  'core-blocks': require('./core-blocks'),
  // 2.8: TypeScript types per field (`magic-editor-x types`)
  types: require('./types'),
  // 2.20: paywall enforcement for Content API and GraphQL output
  paywall: require('./paywall'),
  // 2.21: Magic Agentic Web (MAW 1.0) render options and settings
  agentic: require('./agentic'),
  // 2.24: public agentic feeds, the site manifest and aggregate analytics
  'agentic-feeds': require('./agentic-feeds'),
  'agentic-analytics': require('./agentic-analytics'),
  // 2.25: opt-in IndexNow notifications of changed public pages
  'index-now': require('./index-now'),
  // 2.26: read-only status of the agentic features (Settings > AI & Agentic Web)
  'agentic-status': require('./agentic-status'),
  // 2.26: paywall offers for the editor's picker and the agent preview of unsaved content
  'agentic-editor': require('./agentic-editor'),
};
