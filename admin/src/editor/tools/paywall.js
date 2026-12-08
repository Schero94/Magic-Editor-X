import { ICONS, el } from './dom';
import { OFFER_ID } from '../../../../shared/agentic/offers.mjs';

/**
 * Paywall break (`paywall`, 2.20). Editors place it where the free preview
 * ends. It stores no settings (`{ _mex: 1 }`, added by `markedTool`); the
 * server answers callers that are not entitled with the blocks above it, a
 * marker ("…") and the continue link (see `shared/paywall.mjs`).
 *
 * In the editor it is a clear divider: a line with a lock and the label
 * "Free preview ends here", and a short hint below. Offered in the toolbox
 * only where the field option "Paywall" is on (`preset.paywall`); a stored
 * break always renders and can be moved or deleted like any block.
 */
export class PaywallTool {
  static get toolbox() {
    return { title: 'Paywall break', icon: ICONS.paywall };
  }

  static get isReadOnlySupported() {
    return true;
  }

  static get contentless() {
    return true;
  }

  static get sanitize() {
    return {};
  }

  /**
   * @param {{ data?: { offer?: string }, config?: { t?: Function }, readOnly?: boolean }} options - Editor.js tool options.
   */
  constructor({ data, config, readOnly }) {
    this.config = config || {};
    this.readOnly = Boolean(readOnly);
    // 2.21: the offer id (config `paywall.offers`) is kept as stored; the server checks it.
    this.offer = data && typeof data.offer === 'string' && OFFER_ID.test(data.offer) ? data.offer : '';
  }

  /**
   * Translates with the admin messages.
   * @param {string} id - Message id.
   * @param {string} fallback - English text.
   * @returns {string} Text.
   */
  t(id, fallback) {
    return typeof this.config.t === 'function' ? this.config.t(id, fallback) : fallback;
  }

  /**
   * Renders the divider.
   * @returns {HTMLElement} Block element.
   */
  render() {
    const label = this.t('tools.paywall.label', 'Free preview ends here');
    const icon = el('span', { className: 'mex-paywall__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.paywall;
    return el('div', {
      className: 'mex-paywall',
      attrs: { role: 'separator', 'aria-label': label, 'data-mex-paywall': '' },
      children: [
        el('div', {
          className: 'mex-paywall__line',
          children: [icon, el('span', { className: 'mex-paywall__label', text: label })],
        }),
        el('p', {
          className: 'mex-paywall__hint',
          text: this.t(
            'tools.paywall.hint',
            'Readers without access see the content above, then "…" and a link to the full article.'
          ),
        }),
      ],
    });
  }

  /**
   * @returns {object} Data (the marker is added by `markedTool`); 2.21: the offer id when set.
   */
  save() {
    return this.offer ? { offer: this.offer } : {};
  }
}
