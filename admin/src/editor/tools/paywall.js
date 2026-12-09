import { ICONS, el, field, select } from './dom';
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
 *
 * 2.26: where the site has paywall offers (config `paywall.offers`), the break gets an
 * "Offer shown to readers" select: the field default or one offer, loaded once per page
 * (`config.loadOffers`, `GET /agentic/offers`). An offer id that is stored but not configured,
 * or an offer that is scheduled, expired or unavailable, is shown as such with what readers
 * get instead. The server checks the offer on every response, as before.
 */

/** States of an offer other than `active`, with their label (`{title}`) and the note under the select. */
const OFFER_STATES = {
  scheduled: {
    label: { key: 'tools.paywall.offer.scheduled', text: '{title} (scheduled)' },
    note: {
      key: 'tools.paywall.offer.scheduledNote',
      text: 'This offer has not started yet. Until then readers see no offer here.',
    },
  },
  expired: {
    label: { key: 'tools.paywall.offer.expired', text: '{title} (expired)' },
    note: {
      key: 'tools.paywall.offer.expiredNote',
      text: 'This offer has ended. Readers see no offer here.',
    },
  },
  unavailable: {
    label: { key: 'tools.paywall.offer.unavailable', text: '{title} (not available)' },
    note: {
      key: 'tools.paywall.offer.unavailableNote',
      text: 'This offer is sold out or discontinued. Readers see no offer here.',
    },
  },
  unknown: {
    label: { key: 'tools.paywall.offer.unknown', text: '{title} (not configured)' },
    note: {
      key: 'tools.paywall.offer.unknownNote',
      text: 'This offer is not in the plugin configuration (paywall.offers). Readers see no offer here.',
    },
  },
};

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
   * @param {{ data?: { offer?: string }, config?: { t?: Function, loadOffers?: (() => Promise<Array<{ id: string, title: string, state: string }>>)|null, hasOffers?: boolean }, readOnly?: boolean, block?: { dispatchChange?: Function } }} options - Editor.js tool options.
   */
  constructor({ data, config, readOnly, block }) {
    this.config = config || {};
    this.readOnly = Boolean(readOnly);
    this.block = block;
    // 2.21: the offer id (config `paywall.offers`) is kept as stored; the server checks it.
    this.offer = data && typeof data.offer === 'string' && OFFER_ID.test(data.offer) ? data.offer : '';
    this.offers = null;
    this.nodes = {};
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
   * State of the chosen offer: `active`, another offer state, `unknown` (not configured) or ''
   * (field default, or the list is not loaded yet).
   * @returns {string} State.
   */
  offerState() {
    if (!this.offer || !this.offers) return '';
    const offer = this.offers.find((candidate) => candidate.id === this.offer);
    return offer ? offer.state : 'unknown';
  }

  /**
   * Options of the select: the field default, every configured offer (with its state when it is
   * not active) and a stored id that is not configured.
   * @returns {Array<{ value: string, label: string }>} Options.
   */
  offerOptions() {
    const list = this.offers || [];
    const label = (title, state) => {
      const entry = OFFER_STATES[state];
      return entry ? this.t(entry.label.key, entry.label.text, { title }) : title;
    };
    const options = [
      { value: '', label: this.t('tools.paywall.offer.default', 'Field default') },
      ...list.map((offer) => ({ value: offer.id, label: label(offer.title || offer.id, offer.state) })),
    ];
    if (this.offer && !list.some((offer) => offer.id === this.offer))
      options.push({
        value: this.offer,
        label: this.offers ? label(this.offer, 'unknown') : this.offer,
      });
    return options;
  }

  /** Shows what readers get for the chosen offer (nothing while it is active or the default). */
  updateNote() {
    const note = this.nodes.note;
    if (!note) return;
    const entry = OFFER_STATES[this.offerState()];
    note.textContent = entry ? this.t(entry.note.key, entry.note.text) : '';
  }

  /**
   * The "Offer shown to readers" select (only where offers can be loaded), or null.
   * @returns {HTMLElement|null} Field.
   */
  renderOfferField() {
    const loadOffers = this.config.loadOffers;
    if (typeof loadOffers !== 'function') return null;
    // Without configured offers the select only appears to clear an offer id stored earlier.
    if (!this.config.hasOffers && !this.offer) return null;
    if (this.readOnly) {
      if (!this.offer) return null;
      const text = el('p', {
        className: 'mex-tool__muted',
        text: this.t('tools.paywall.offer.readOnly', 'Offer: {title}', { title: this.offer }),
      });
      loadOffers()
        .then((list) => {
          const offer = (Array.isArray(list) ? list : []).find((candidate) => candidate.id === this.offer);
          if (offer && offer.title)
            text.textContent = this.t('tools.paywall.offer.readOnly', 'Offer: {title}', {
              title: offer.title,
            });
        })
        .catch(() => {});
      return text;
    }
    const control = select(this.offerOptions(), this.offer);
    control.setAttribute('data-testid', 'mex-paywall-offer');
    // role="status", never a live-region attribute inside a block (Radix hideOthers keeps those
    // visible and then hides every block); the select also describes itself with the note.
    const note = el('p', { className: 'mex-paywall__offer-note', attrs: { role: 'status' } });
    note.id = `mex-paywall-offer-note-${Math.random().toString(36).slice(2, 10)}`;
    control.setAttribute('aria-describedby', note.id);
    this.nodes.select = control;
    this.nodes.note = note;
    control.addEventListener('change', () => {
      this.offer = OFFER_ID.test(control.value) ? control.value : '';
      this.updateNote();
      if (this.block && typeof this.block.dispatchChange === 'function') this.block.dispatchChange();
    });
    loadOffers()
      .then((list) => {
        this.offers = Array.isArray(list) ? list : [];
        const options = this.offerOptions();
        control.replaceChildren(
          ...options.map((option) => {
            const node = el('option', { text: option.label, attrs: { value: option.value } });
            if (option.value === this.offer) node.selected = true;
            return node;
          })
        );
        this.updateNote();
      })
      .catch(() => {
        note.textContent = this.t(
          'tools.paywall.offer.loadError',
          'The offers could not be loaded. The chosen offer is kept.'
        );
      });
    const wrapper = field(this.t('tools.paywall.offer.label', 'Offer shown to readers'), control);
    wrapper.classList.add('mex-paywall__offer');
    wrapper.appendChild(note);
    return wrapper;
  }

  /**
   * Renders the divider.
   * @returns {HTMLElement} Block element.
   */
  render() {
    const label = this.t('tools.paywall.label', 'Free preview ends here');
    const icon = el('span', { className: 'mex-paywall__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.paywall;
    const offerField = this.renderOfferField();
    return el('div', {
      className: 'mex-paywall',
      attrs: { 'data-mex-paywall': '' },
      children: [
        // The divider itself is the separator; the offer select sits below it (2.26), outside the
        // separator role, so it stays an ordinary form control for screen readers.
        el('div', {
          className: 'mex-paywall__line',
          attrs: { role: 'separator', 'aria-label': label },
          children: [icon, el('span', { className: 'mex-paywall__label', text: label })],
        }),
        el('p', {
          className: 'mex-paywall__hint',
          text: this.t(
            'tools.paywall.hint',
            'Readers without access see the content above, then "…" and a link to the full article.'
          ),
        }),
        ...(offerField ? [offerField] : []),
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
