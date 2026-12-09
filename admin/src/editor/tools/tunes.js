import { ICONS } from './dom';
import { ALIGNMENTS, TEXT_VARIANTS, normalizeAlignment, normalizeTextVariant } from './logic.mjs';
import { BUTTON_ACTIONS, TUNE_PRESENTATIONS } from '../../../../shared/agentic/constants.mjs';
import { cleanAgenticTune } from '../../../../shared/sanitize-policy.mjs';

/**
 * Block tunes: alignment (`alignmentTune`, data `{ alignment }`, same as
 * editorjs-text-alignment-blocktune) and text variant (`textVariant`, a
 * string, same as @editorjs/text-variant-tune). Both use the Editor.js
 * MenuConfig API and wrap the block content to apply a CSS class.
 */

const ALIGN_ICONS = {
  left: ICONS.alignLeft,
  center: ICONS.alignCenter,
  right: ICONS.alignRight,
  justify: ICONS.alignJustify,
};

export class AlignmentTune {
  static get isTune() {
    return true;
  }

  constructor({ data, config, block }) {
    this.config = config || {};
    this.block = block;
    const blockDefault = this.config.blocks && block ? this.config.blocks[block.name] : undefined;
    this.data = normalizeAlignment(data, blockDefault || this.config.default || 'left');
    this.wrapper = null;
  }

  t(id, fallback) {
    return typeof this.config.t === 'function' ? this.config.t(id, fallback) : fallback;
  }

  wrap(content) {
    this.wrapper = document.createElement('div');
    this.wrapper.classList.add('mex-align');
    this.wrapper.appendChild(content);
    this.apply();
    return this.wrapper;
  }

  apply() {
    if (!this.wrapper) return;
    ALIGNMENTS.forEach((value) =>
      this.wrapper.classList.toggle(`mex-align--${value}`, this.data.alignment === value)
    );
  }

  render() {
    const labels = {
      left: this.t('tools.alignment.left', 'Align left'),
      center: this.t('tools.alignment.center', 'Align center'),
      right: this.t('tools.alignment.right', 'Align right'),
      justify: this.t('tools.alignment.justify', 'Justify'),
    };
    return ALIGNMENTS.map((value) => ({
      icon: ALIGN_ICONS[value],
      title: labels[value],
      toggle: 'mex-alignment',
      isActive: () => this.data.alignment === value,
      closeOnActivate: true,
      onActivate: () => {
        this.data = { alignment: value };
        this.apply();
        if (this.block && typeof this.block.dispatchChange === 'function') this.block.dispatchChange();
      },
    }));
  }

  save() {
    return this.data;
  }
}

export class TextVariantTune {
  static get isTune() {
    return true;
  }

  constructor({ data, config, block }) {
    this.config = config || {};
    this.block = block;
    this.data = normalizeTextVariant(data);
    this.wrapper = null;
  }

  t(id, fallback) {
    return typeof this.config.t === 'function' ? this.config.t(id, fallback) : fallback;
  }

  wrap(content) {
    this.wrapper = document.createElement('div');
    this.wrapper.classList.add('mex-variant');
    this.wrapper.appendChild(content);
    this.apply();
    return this.wrapper;
  }

  apply() {
    if (!this.wrapper) return;
    TEXT_VARIANTS.forEach((value) =>
      this.wrapper.classList.toggle(`mex-variant--${value}`, this.data === value)
    );
  }

  render() {
    const labels = {
      'call-out': this.t('tools.textVariant.callOut', 'Call-out'),
      citation: this.t('tools.textVariant.citation', 'Citation'),
      details: this.t('tools.textVariant.details', 'Details'),
    };
    return TEXT_VARIANTS.map((value) => ({
      icon: ICONS.variant,
      title: labels[value],
      isActive: () => this.data === value,
      closeOnActivate: true,
      onActivate: () => {
        this.data = this.data === value ? '' : value;
        this.apply();
        if (this.block && typeof this.block.dispatchChange === 'function') this.block.dispatchChange();
      },
    }));
  }

  save() {
    return this.data;
  }
}

/**
 * "AI assistant" entry in the block menu (2.4): opens the block AI dialog for
 * this block. It stores nothing (no `save()`), so content keeps its shape.
 */
export class AiBlockTune {
  static get isTune() {
    return true;
  }

  constructor({ config, block }) {
    this.config = config || {};
    this.block = block;
  }

  render() {
    const title =
      typeof this.config.t === 'function'
        ? this.config.t('editor.aiBlocks.menu', 'AI assistant')
        : 'AI assistant';
    return {
      icon: ICONS.sparkle,
      title,
      name: 'mex-ai-block',
      closeOnActivate: true,
      onActivate: () => {
        if (this.block && typeof this.config.onBlockAi === 'function') this.config.onBlockAi([this.block.id]);
      },
    };
  }
}

/**
 * "Copy block" in the block menu (2.5): puts the block with all its data on
 * the clipboard (Editor.js block format plus plain text and HTML), so it can
 * be pasted into another Magic Editor X field, entry or tab. Stores nothing.
 */
export class CopyBlockTune {
  static get isTune() {
    return true;
  }

  constructor({ config, block }) {
    this.config = config || {};
    this.block = block;
  }

  render() {
    const title =
      typeof this.config.t === 'function'
        ? this.config.t('editor.reuse.copyBlock', 'Copy block')
        : 'Copy block';
    return {
      icon: ICONS.copy,
      title,
      name: 'mex-copy-block',
      closeOnActivate: true,
      onActivate: () => {
        if (this.block && typeof this.config.onCopyBlock === 'function')
          this.config.onCopyBlock(this.block.id);
      },
    };
  }
}

/**
 * 2.26: block types with a choice for AI agents and their presentation group
 * (`TUNE_PRESENTATIONS`, applied by `shared/agentic/mapping.mjs`).
 */
export const AGENTIC_TUNE_GROUPS = Object.freeze({
  table: 'table',
  list: 'list',
  checklist: 'list',
  gallery: 'gallery',
  linkTool: 'link',
  button: 'action',
  attaches: 'download',
  personality: 'person',
});

/** Names of the presentations an editor can choose (every value of `TUNE_PRESENTATIONS`). */
export const PRESENTATION_LABELS = Object.freeze({
  table: ['tools.agentic.presentation.table', 'Table'],
  comparison: ['tools.agentic.presentation.comparison', 'Comparison'],
  chart: ['tools.agentic.presentation.chart', 'Chart'],
  pricing_table: ['tools.agentic.presentation.pricingTable', 'Pricing table'],
  timeline: ['tools.agentic.presentation.timeline', 'Timeline'],
  list: ['tools.agentic.presentation.list', 'List'],
  gallery: ['tools.agentic.presentation.gallery', 'Gallery'],
  card: ['tools.agentic.presentation.card', 'Card'],
  action_link: ['tools.agentic.presentation.actionLink', 'Link'],
  text: ['tools.agentic.presentation.text', 'Text'],
});

/** Names of the button actions (`BUTTON_ACTIONS`). */
export const ACTION_LABELS = Object.freeze({
  learn_more: ['tools.agentic.action.learnMore', 'Learn more'],
  visit_website: ['tools.agentic.action.visitWebsite', 'Visit website'],
  buy: ['tools.agentic.action.buy', 'Buy'],
  book: ['tools.agentic.action.book', 'Book'],
  download: ['tools.agentic.action.download', 'Download'],
  contact: ['tools.agentic.action.contact', 'Contact'],
  use_tool: ['tools.agentic.action.useTool', 'Use a tool'],
  subscribe: ['tools.agentic.action.subscribe', 'Subscribe'],
  register: ['tools.agentic.action.register', 'Register'],
});

/**
 * "Show to AI agents as" in the block menu (2.26, `agenticTune`): how an agent should present a
 * table, list, gallery, link, download, person or button (`{ presentation }`), and for buttons
 * what the action does (`{ action }`). The first choice of each list is the default and stores
 * nothing, so the saved data of untouched blocks does not change (`{}` is the tune's default and
 * the sanitiser drops it). Registered only while the agentic output is on; stored hints of a
 * block are kept by Editor.js when the tune is not registered.
 */
export class AgenticTune {
  static get isTune() {
    return true;
  }

  /**
   * @param {{ data?: unknown, config?: { t?: Function }, block?: { name?: string, dispatchChange?: Function } }} options - Editor.js tune options.
   */
  constructor({ data, config, block }) {
    this.config = config || {};
    this.block = block;
    this.group = block && block.name ? AGENTIC_TUNE_GROUPS[block.name] : undefined;
    this.data = cleanAgenticTune(data) || {};
  }

  /**
   * Translates with the admin messages.
   * @param {string} id - Message id.
   * @param {string} fallback - English text.
   * @param {Record<string, string>} [values] - ICU values.
   * @returns {string} Text.
   */
  t(id, fallback, values) {
    if (typeof this.config.t === 'function') return this.config.t(id, fallback, values);
    return values
      ? fallback.replace(/\{(\w+)\}/g, (_match, key) => (key in values ? values[key] : ''))
      : fallback;
  }

  /**
   * Sets or clears one key and tells Editor.js the block changed.
   * @param {'presentation'|'action'} key - Key.
   * @param {string} value - Value; the default clears the key.
   * @param {string} fallback - Default of the list.
   */
  choose(key, value, fallback) {
    const next = { ...this.data };
    if (value === fallback) delete next[key];
    else next[key] = value;
    this.data = next;
    if (this.block && typeof this.block.dispatchChange === 'function') this.block.dispatchChange();
  }

  /**
   * Items of one list: the default first ("Table (default)"), then the alternatives.
   * @param {'presentation'|'action'} key - Tune key.
   * @param {readonly string[]} values - Choices, default first.
   * @param {Record<string, string[]>} labels - Names.
   * @returns {Array<object>} Popover items.
   */
  items(key, values, labels) {
    const fallback = values[0];
    const name = (value) => (labels[value] ? this.t(labels[value][0], labels[value][1]) : value);
    return values.map((value) => ({
      title:
        value === fallback
          ? this.t('tools.agentic.default', '{name} (default)', { name: name(value) })
          : name(value),
      name: `mex-agentic-${key}-${value}`,
      isActive: () => (this.data[key] || fallback) === value,
      closeOnActivate: true,
      onActivate: () => this.choose(key, value, fallback),
    }));
  }

  /**
   * @returns {Array<object>} Block menu entries (none for block types without a choice).
   */
  render() {
    const presentations = this.group ? TUNE_PRESENTATIONS[this.group] : null;
    if (!presentations) return [];
    const entries = [
      {
        icon: ICONS.agent,
        title: this.t('tools.agentic.presentation', 'Show to AI agents as'),
        name: 'mex-agentic-presentation',
        children: { items: this.items('presentation', presentations, PRESENTATION_LABELS) },
      },
    ];
    if (this.group === 'action')
      entries.push({
        icon: ICONS.agent,
        title: this.t('tools.agentic.actionMenu', 'Action for AI agents'),
        name: 'mex-agentic-action',
        children: { items: this.items('action', BUTTON_ACTIONS, ACTION_LABELS) },
      });
    return entries;
  }

  /**
   * @returns {{ presentation?: string, action?: string }} Chosen hints (`{}` when none).
   */
  save() {
    return { ...this.data };
  }
}
