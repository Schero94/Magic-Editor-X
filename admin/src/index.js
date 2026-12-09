import { Bell, Discuss, Link as LinkIcon } from '@strapi/icons';
import { EntryPanel } from './components/EntryPanel';
import { PLUGIN_ID } from './pluginId';
import { PluginIcon } from './components/PluginIcon';
import { PERMISSIONS } from './permissions';
import { getTranslation } from './utils/getTranslation';
import { registerBlock } from './editor/block-registry';
import { addCoreBlocks, bindCoreBlocksApp } from './editor/core-blocks';
import { createReactTool } from './editor/react-tool';
import { createLogoutMiddleware } from './editor/drafts-logic.mjs';
import { createSessionMiddleware } from './editor/session-state.mjs';
import { createSessionGuardMiddleware, createSignInTabCloser } from './editor/session-guard.mjs';
import { clearDrafts } from './editor/draft-store';
import { AllowedComponentsInput } from './components/AllowedComponentsInput';
import { AgenticSwitchInput, PaywallOfferInput } from './components/AgenticOptionInputs';

/** Content-Type Builder input type of the "Component blocks" field option (2.5). */
const ALLOWED_COMPONENTS_INPUT = 'magic-editor-x-allowed-components';
/** 2.26: Content-Type Builder inputs of the default paywall offer and the agent output switches. */
const PAYWALL_OFFER_INPUT = 'magic-editor-x-paywall-offer';
const AGENTIC_SWITCH_INPUT = 'magic-editor-x-agentic-switch';

/**
 * Translations are split by area (common, editor, tools, settings); each
 * locale loads and merges its four files. English is the fallback.
 */
const LOADERS = {
  en: () => [
    import('./translations/common/en.json'),
    import('./translations/editor/en.json'),
    import('./translations/tools/en.json'),
    import('./translations/settings/en.json'),
  ],
  de: () => [
    import('./translations/common/de.json'),
    import('./translations/editor/de.json'),
    import('./translations/tools/de.json'),
    import('./translations/settings/de.json'),
  ],
  fr: () => [
    import('./translations/common/fr.json'),
    import('./translations/editor/fr.json'),
    import('./translations/tools/fr.json'),
    import('./translations/settings/fr.json'),
  ],
  es: () => [
    import('./translations/common/es.json'),
    import('./translations/editor/es.json'),
    import('./translations/tools/es.json'),
    import('./translations/settings/es.json'),
  ],
  pt: () => [
    import('./translations/common/pt.json'),
    import('./translations/editor/pt.json'),
    import('./translations/tools/pt.json'),
    import('./translations/settings/pt.json'),
  ],
};

/**
 * 2.13: preset of new fields. Equal to `NEW_FIELD_PRESET` in shared/presets.mjs (a test checks it);
 * not imported, so the admin entry chunk does not pull in the preset module.
 */
export const NEW_FIELD_PRESET = 'simple';

/** Field presets offered in the Content-Type Builder (shared/presets.mjs). */
const PRESET_OPTIONS = [
  // 2.13: Simple is preselected for new fields (CTB `defaultValue`); existing fields keep their preset.
  {
    value: 'simple',
    label: ['field.options.preset.simple', 'Simple: like Strapi Blocks, plus tables (recommended)'],
  },
  {
    value: 'standard',
    label: ['field.options.preset.standard', 'Standard: every block and tool except raw HTML'],
  },
  { value: 'full', label: ['field.options.preset.full', 'Full: every block and formatting'] },
  { value: 'article', label: ['field.options.preset.article', 'Article: long-form text without raw HTML'] },
  { value: 'basic', label: ['field.options.preset.basic', 'Basic: headings 2-3, lists, quotes, images'] },
  {
    value: 'minimal',
    label: ['field.options.preset.minimal', 'Minimal: paragraphs, lists, bold, italic, links'],
  },
];

/** 2.20: field option `paywall` (`shared/paywall.mjs` PAYWALL_MODES). */
const PAYWALL_OPTIONS = [
  { value: 'off', label: ['field.options.paywall.off', 'Off'] },
  { value: 'break', label: ['field.options.paywall.break', 'Only at a paywall break'] },
  { value: 'blocks', label: ['field.options.paywall.blocks', 'Break, else the first blocks'] },
  { value: 'words', label: ['field.options.paywall.words', 'Break, else the first words'] },
];

/** Allowed link targets offered in the Content-Type Builder. */
const LINK_OPTIONS = [
  { value: 'all', label: ['field.options.linkTargets.all', 'Entries and web addresses'] },
  { value: 'internal', label: ['field.options.linkTargets.internal', 'Only entries of this site'] },
  { value: 'external', label: ['field.options.linkTargets.external', 'Only web addresses'] },
  { value: 'none', label: ['field.options.linkTargets.none', 'No links'] },
];

/**
 * Loads and merges the translation files of one locale.
 * @param {string} locale - Admin locale.
 * @returns {Promise<Record<string, string>>} Messages with plugin-prefixed ids.
 */
const loadMessages = async (locale) => {
  const loader = LOADERS[locale] || LOADERS[locale.split('-')[0]] || LOADERS.en;
  const modules = await Promise.all(loader());
  const merged = Object.assign({}, ...modules.map((module) => module.default || module));
  return Object.fromEntries(Object.entries(merged).map(([key, value]) => [getTranslation(key), value]));
};

export default {
  /**
   * Registers the plugin, the custom field and the settings links.
   * @param {object} app - Strapi admin app.
   */
  register(app) {
    // `apis` (Strapi admin plugin API): the custom block SDK for the host app's
    // `src/admin/app.js`: `app.getPlugin('magic-editor-x').apis.registerBlock({ definition, tool })`.
    // 2.7: `apis.addCoreBlocks({ [type]: block })` adds custom blocks to Strapi's core Blocks editor
    // (Content Manager addRichTextBlocks) for the Core Blocks bridge.
    bindCoreBlocksApp(app);
    app.registerPlugin({
      id: PLUGIN_ID,
      name: PLUGIN_ID,
      apis: { registerBlock, createReactTool, addCoreBlocks },
    });

    // 2.4: homepage widget with the admin's comment mentions and replies (Strapi 5.13+ widget API).
    if (app.widgets && typeof app.widgets.register === 'function') {
      app.widgets.register({
        id: 'mentions',
        pluginId: PLUGIN_ID,
        icon: Bell,
        title: { id: getTranslation('widget.mentions.title'), defaultMessage: 'Mentions and replies' },
        component: async () => {
          const { MentionsWidget } = await import('./components/MentionsWidget');
          return MentionsWidget;
        },
        permissions: [
          { action: 'plugin::magic-editor-x.access' },
          { action: 'plugin::magic-editor-x.comments.read' },
        ],
      });
    }

    // 2.5: homepage widgets "My open threads" and "Broken links" (the server checks every request).
    if (app.widgets && typeof app.widgets.register === 'function') {
      app.widgets.register([
        {
          id: 'open-threads',
          pluginId: PLUGIN_ID,
          icon: Discuss,
          title: { id: getTranslation('widget.openThreads.title'), defaultMessage: 'My open threads' },
          component: async () => {
            const { OpenThreadsWidget } = await import('./components/EntryWidgets');
            return OpenThreadsWidget;
          },
          permissions: [
            { action: 'plugin::magic-editor-x.access' },
            { action: 'plugin::magic-editor-x.comments.read' },
          ],
        },
        {
          id: 'broken-links',
          pluginId: PLUGIN_ID,
          icon: LinkIcon,
          title: { id: getTranslation('widget.brokenLinks.title'), defaultMessage: 'Broken links' },
          component: async () => {
            const { BrokenLinksWidget } = await import('./components/EntryWidgets');
            return BrokenLinksWidget;
          },
          permissions: [{ action: 'plugin::magic-editor-x.access' }],
        },
      ]);
    }

    app.customFields.register({
      name: 'richtext',
      pluginId: PLUGIN_ID,
      type: 'json',
      intlLabel: { id: getTranslation('field.label'), defaultMessage: 'Magic Editor X' },
      intlDescription: {
        id: getTranslation('field.description'),
        defaultMessage: 'Block editor with media, embeds, custom blocks, history and live collaboration',
      },
      icon: PluginIcon,
      components: {
        Input: () => import('./components/EditorField'),
      },
      options: {
        base: [
          {
            sectionTitle: { id: getTranslation('field.options.section'), defaultMessage: 'Editor' },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.placeholder.label'),
                  defaultMessage: 'Placeholder',
                },
                description: {
                  id: getTranslation('field.options.placeholder.description'),
                  defaultMessage: 'Text shown while the editor is empty',
                },
                name: 'options.placeholder',
                type: 'text',
              },
              {
                intlLabel: { id: getTranslation('field.options.preset.label'), defaultMessage: 'Preset' },
                description: {
                  id: getTranslation('field.options.preset.description'),
                  defaultMessage:
                    'Which blocks, formatting and tools editors can use in this field. Enforced when saving. Start with Simple and switch to Standard when you need more.',
                },
                name: 'options.preset',
                type: 'select',
                // 2.13: applied by the Content-Type Builder only when a field is created (installed
                // CTB 5.63/5.64 `setCustomFieldDataSchema` reads `defaultValue` on the item; editing
                // an existing field keeps its stored options).
                defaultValue: NEW_FIELD_PRESET,
                options: PRESET_OPTIONS.map(({ value, label: [id, defaultMessage] }) => ({
                  key: value,
                  value,
                  metadatas: { intlLabel: { id: getTranslation(id), defaultMessage } },
                })),
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.linkTargets.label'),
                  defaultMessage: 'Allowed links',
                },
                description: {
                  id: getTranslation('field.options.linkTargets.description'),
                  defaultMessage: 'Links to entries of this site, to web addresses, both or none',
                },
                name: 'options.linkTargets',
                type: 'select',
                options: LINK_OPTIONS.map(({ value, label: [id, defaultMessage] }) => ({
                  key: value,
                  value,
                  metadatas: { intlLabel: { id: getTranslation(id), defaultMessage } },
                })),
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.requireAlt.label'),
                  defaultMessage: 'Require alternative text for images',
                },
                description: {
                  id: getTranslation('field.options.requireAlt.description'),
                  defaultMessage: 'Images need a text description or must be marked as decorative',
                },
                name: 'options.requireAlt',
                type: 'checkbox',
              },
            ],
          },
        ],
        advanced: [
          {
            sectionTitle: {
              id: getTranslation('field.options.content'),
              defaultMessage: 'Allowed content and limits',
            },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.allowedBlocks.label'),
                  defaultMessage: 'Allowed blocks',
                },
                description: {
                  id: getTranslation('field.options.allowedBlocks.description'),
                  defaultMessage:
                    'Comma-separated block names that replace the preset list, for example: paragraph, header, list, image, myCustomBlock',
                },
                name: 'options.allowedBlocks',
                type: 'text',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.headingLevels.label'),
                  defaultMessage: 'Heading levels',
                },
                description: {
                  id: getTranslation('field.options.headingLevels.description'),
                  defaultMessage: 'For example 2-4 or 2,3. Empty uses the preset.',
                },
                name: 'options.headingLevels',
                type: 'text',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.maxBlocks.label'),
                  defaultMessage: 'Maximum number of blocks',
                },
                description: {
                  id: getTranslation('field.options.maxBlocks.description'),
                  defaultMessage: 'Empty or 0 means no limit',
                },
                name: 'options.maxBlocks',
                type: 'number',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.maxCharacters.label'),
                  defaultMessage: 'Maximum number of characters',
                },
                description: {
                  id: getTranslation('field.options.maxCharacters.description'),
                  defaultMessage: 'Visible text, counted like the editor toolbar. Empty or 0 means no limit.',
                },
                name: 'options.maxCharacters',
                type: 'number',
              },
            ],
          },
          // 2.20: paywall. Off by default; the server enforces it for every Content API output.
          {
            sectionTitle: {
              id: getTranslation('field.options.paywall.section'),
              defaultMessage: 'Paywall and free preview',
            },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.paywall.label'),
                  defaultMessage: 'Paywall',
                },
                description: {
                  id: getTranslation('field.options.paywall.description'),
                  defaultMessage:
                    'Readers without access get the free preview, then "…" and a link. Editors place the "Paywall break" block where the preview ends; entries without a break can show the first blocks or words.',
                },
                name: 'options.paywall',
                type: 'select',
                options: PAYWALL_OPTIONS.map(({ value, label: [id, defaultMessage] }) => ({
                  key: value,
                  value,
                  metadatas: { intlLabel: { id: getTranslation(id), defaultMessage } },
                })),
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.paywallPreview.label'),
                  defaultMessage: 'Free preview without a break',
                },
                description: {
                  id: getTranslation('field.options.paywallPreview.description'),
                  defaultMessage:
                    'How many blocks or words entries without a break show. Empty: 3 blocks or 150 words.',
                },
                name: 'options.paywallPreview',
                type: 'number',
              },
              // 2.26: the field's default offer (config `paywall.offers`); a break block can name another.
              {
                intlLabel: {
                  id: getTranslation('field.options.paywallOffer.label'),
                  defaultMessage: 'Default offer',
                },
                description: {
                  id: getTranslation('field.options.paywallOffer.description'),
                  defaultMessage:
                    'Shown with the free preview, for example a subscription with its price and link. A paywall break can pick another offer.',
                },
                name: 'options.paywallOffer',
                type: PAYWALL_OFFER_INPUT,
              },
            ],
          },
          // 2.26: Magic Agentic Web per field (on by default; the server reads `agentic: 'off'` and
          // `agenticActions: false`).
          {
            sectionTitle: {
              id: getTranslation('field.options.agentic.section'),
              defaultMessage: 'Agent output',
            },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.agentic.label'),
                  defaultMessage: 'Include this field in the output for AI agents',
                },
                description: {
                  id: getTranslation('field.options.agentic.description'),
                  defaultMessage:
                    'Used when the agentic output is turned on in config/plugins.js (?mex=agent). Turn it off for internal notes.',
                },
                name: 'options.agentic',
                type: AGENTIC_SWITCH_INPUT,
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.agenticActions.label'),
                  defaultMessage: 'Offer links as actions',
                },
                description: {
                  id: getTranslation('field.options.agenticActions.description'),
                  defaultMessage:
                    'Buttons, offers and downloads become actions an agent can suggest to its user. Off: they stay plain text.',
                },
                name: 'options.agenticActions',
                type: AGENTIC_SWITCH_INPUT,
              },
            ],
          },
          // 2.5: extra inline formatting, off unless turned on here.
          {
            sectionTitle: {
              id: getTranslation('field.options.formatting'),
              defaultMessage: 'Extra formatting',
            },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.inlineColors.label'),
                  defaultMessage: 'Text colour and highlight',
                },
                description: {
                  id: getTranslation('field.options.inlineColors.description'),
                  defaultMessage:
                    'Editors pick from the colours your developer set in the plugin configuration (palette). Without a palette nothing is shown.',
                },
                name: 'options.inlineColors',
                type: 'checkbox',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.inlineScript.label'),
                  defaultMessage: 'Superscript and subscript',
                },
                description: {
                  id: getTranslation('field.options.inlineScript.description'),
                  defaultMessage: 'For formulas and units such as m² or H₂O',
                },
                name: 'options.inlineScript',
                type: 'checkbox',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.inlineAnnotations.label'),
                  defaultMessage: 'Annotations',
                },
                description: {
                  id: getTranslation('field.options.inlineAnnotations.description'),
                  defaultMessage:
                    'Comma-separated annotation names, for example: abbreviation. Your developer can add more, such as glossary.',
                },
                name: 'options.inlineAnnotations',
                type: 'text',
              },
            ],
          },
          {
            sectionTitle: { id: getTranslation('field.options.features'), defaultMessage: 'Features' },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.disableAi.label'),
                  defaultMessage: 'Turn off the AI assistant for this field',
                },
                name: 'options.disableAi',
                type: 'checkbox',
              },
              // 2.9: which AI actions the field offers (empty: all).
              {
                intlLabel: {
                  id: getTranslation('field.options.aiActions.label'),
                  defaultMessage: 'AI actions in this field',
                },
                description: {
                  id: getTranslation('field.options.aiActions.description'),
                  defaultMessage:
                    'Comma-separated action keys, for example: improve, shorten, ask, proofread, clarity, style-guide or the key of your own action. Empty offers every action. Checked again on the server.',
                },
                name: 'options.aiActions',
                type: 'text',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.disableGrammar.label'),
                  defaultMessage: 'Turn off the grammar check for this field',
                },
                description: {
                  id: getTranslation('field.options.disableGrammar.description'),
                  defaultMessage: 'No text from this field is sent to LanguageTool',
                },
                name: 'options.disableGrammar',
                type: 'checkbox',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.disableCollaboration.label'),
                  defaultMessage: 'Turn off live collaboration for this field',
                },
                name: 'options.disableCollaboration',
                type: 'checkbox',
              },
              {
                intlLabel: {
                  id: getTranslation('field.options.publishGuard.label'),
                  defaultMessage: 'Block publishing while quality checks report errors',
                },
                description: {
                  id: getTranslation('field.options.publishGuard.description'),
                  defaultMessage:
                    'Errors are missing alternative texts (when required) and empty links, plus readability and SEO hints your administrator chose to block publishing',
                },
                name: 'options.publishGuard',
                type: 'checkbox',
              },
              // 2.9: readability and SEO hints in the Quality panel (on by default).
              {
                intlLabel: {
                  id: getTranslation('field.options.disableContentChecks.label'),
                  defaultMessage: 'Turn off readability and SEO hints for this field',
                },
                description: {
                  id: getTranslation('field.options.disableContentChecks.description'),
                  defaultMessage:
                    'For short fields such as a teaser, where word counts and subheadings do not apply',
                },
                name: 'options.disableContentChecks',
                type: 'checkbox',
              },
            ],
          },
          {
            sectionTitle: { id: getTranslation('field.options.advanced'), defaultMessage: 'Layout' },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.minHeight.label'),
                  defaultMessage: 'Minimum height (px)',
                },
                description: {
                  id: getTranslation('field.options.minHeight.description'),
                  defaultMessage: 'Height of the empty editor, between 120 and 2000 pixels',
                },
                name: 'options.minHeight',
                type: 'number',
              },
            ],
          },
          // 2.5: component blocks (Content-Type Builder components editors insert from the + menu).
          {
            sectionTitle: {
              id: getTranslation('field.options.components'),
              defaultMessage: 'Component blocks',
            },
            items: [
              {
                intlLabel: {
                  id: getTranslation('field.options.allowedComponents.label'),
                  defaultMessage: 'Components editors can insert',
                },
                description: {
                  id: getTranslation('field.options.allowedComponents.description'),
                  defaultMessage:
                    'Each one appears in the + menu of this field under its name. Checked again when saving.',
                },
                name: 'options.allowedComponents',
                type: ALLOWED_COMPONENTS_INPUT,
              },
            ],
          },
        ],
      },
    });

    app.addSettingsLink(
      {
        id: PLUGIN_ID,
        intlLabel: { id: getTranslation('settings.section'), defaultMessage: 'Magic Editor X' },
      },
      [
        {
          id: `${PLUGIN_ID}-configuration`,
          intlLabel: { id: getTranslation('settings.link.configuration'), defaultMessage: 'Configuration' },
          to: `${PLUGIN_ID}/configuration`,
          permissions: PERMISSIONS.settingsRead,
          Component: () => import('./pages/ConfigurationPage'),
        },
        {
          id: `${PLUGIN_ID}-custom-blocks`,
          intlLabel: { id: getTranslation('settings.link.customBlocks'), defaultMessage: 'Custom blocks' },
          to: `${PLUGIN_ID}/custom-blocks`,
          permissions: PERMISSIONS.customBlocksManage,
          Component: () => import('./pages/CustomBlocksPage'),
        },
        {
          id: `${PLUGIN_ID}-templates`,
          intlLabel: { id: getTranslation('settings.link.templates'), defaultMessage: 'Templates' },
          to: `${PLUGIN_ID}/templates`,
          permissions: PERMISSIONS.templatesManage,
          Component: () => import('./pages/TemplatesPage'),
        },
        // 2.26: state of the config-only agentic features, analytics and the robots.txt helper.
        {
          id: `${PLUGIN_ID}-agentic`,
          intlLabel: { id: getTranslation('settings.link.agentic'), defaultMessage: 'AI & Agentic Web' },
          to: `${PLUGIN_ID}/agentic`,
          permissions: [...PERMISSIONS.settingsRead, ...PERMISSIONS.analyticsRead],
          Component: () => import('./pages/AgenticPage'),
        },
        // 2.13: move Strapi Blocks, Markdown or text content into a Magic Editor X field.
        {
          id: `${PLUGIN_ID}-migration`,
          intlLabel: { id: getTranslation('settings.link.migration'), defaultMessage: 'Migrate content' },
          to: `${PLUGIN_ID}/migration`,
          permissions: PERMISSIONS.migrate,
          Component: () => import('./pages/MigrationPage'),
        },
        {
          id: `${PLUGIN_ID}-audit`,
          intlLabel: { id: getTranslation('settings.link.audit'), defaultMessage: 'Audit trail' },
          to: `${PLUGIN_ID}/audit`,
          permissions: PERMISSIONS.auditRead,
          Component: () => import('./pages/AuditPage'),
        },
      ]
    );

    // 2.5 local draft buffers: removed from this browser when the admin logs out on purpose
    // (Redux middleware of the admin store; see editor/drafts-logic.mjs createLogoutMiddleware).
    if (typeof app.addMiddlewares === 'function')
      app.addMiddlewares([
        createLogoutMiddleware({ onLogout: () => clearDrafts() }),
        createSessionMiddleware,
        // 2.6: session-expiry detection (rejected admin requests with 401, ended sessions, signing in again).
        createSessionGuardMiddleware,
        createSignInTabCloser,
      ]);
  },

  /**
   * 2.5: the one Magic Editor X side panel of the Content Manager edit view (presence, comments,
   * quality). Other features add a section to `components/EntryPanel/sections.jsx`, never a panel.
   * @param {object} app - Strapi admin app.
   */
  bootstrap(app) {
    const contentManager = app.getPlugin && app.getPlugin('content-manager');
    const apis = contentManager && contentManager.apis;
    if (apis && typeof apis.addEditViewSidePanel === 'function') apis.addEditViewSidePanel([EntryPanel]);
    // 2.5: Content-Type Builder input of the "Component blocks" field option (CTB forms API
    // `apis.forms.components.add`, as the i18n plugin does for its inputs).
    const ctb = app.getPlugin && app.getPlugin('content-type-builder');
    const forms = ctb && ctb.apis && ctb.apis.forms;
    if (forms && forms.components && typeof forms.components.add === 'function') {
      forms.components.add({ id: ALLOWED_COMPONENTS_INPUT, component: AllowedComponentsInput });
      // 2.26: default paywall offer and the agent output switches.
      forms.components.add({ id: PAYWALL_OFFER_INPUT, component: PaywallOfferInput });
      forms.components.add({ id: AGENTIC_SWITCH_INPUT, component: AgenticSwitchInput });
    }
  },

  /**
   * @param {{ locales: string[] }} options - Admin locales.
   * @returns {Promise<Array<{ data: object, locale: string }>>} Translations.
   */
  async registerTrads({ locales }) {
    return Promise.all(
      locales.map(async (locale) => {
        try {
          return { data: await loadMessages(locale), locale };
        } catch {
          return { data: {}, locale };
        }
      })
    );
  },
};
