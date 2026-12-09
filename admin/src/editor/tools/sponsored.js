import { ICONS, el, field, input, select } from './dom';
import { BLOCK_POLICIES, sanitizeUrl } from '../../../../shared/sanitize-policy.mjs';
import {
  DEFAULT_DISCLOSURE,
  DEFAULT_SPONSORED_CTA,
  sponsoredState,
} from '../../../../shared/agentic/sponsored.mjs';

/** Keys of the short form; the rest sits under "More options". */
const TEXT_FIELDS = ['advertiser', 'headline', 'url', 'cta', 'disclosure'];

/**
 * Plain text of a comma-separated list.
 * @param {string} value - Input value.
 * @returns {string[]} Items.
 */
const splitList = (value) =>
  String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * Date part (`YYYY-MM-DD`) of a stored ISO value for an `<input type="date">`.
 * @param {string} value - Stored value.
 * @returns {string} Date or ''.
 */
const dateInputValue = (value) => (typeof value === 'string' ? value.slice(0, 10) : '');

/**
 * Sponsored content (`sponsored`, 2.23): a disclosed advertisement inside the content.
 *
 * A short form (advertiser, headline, description, landing page, call to action, status and
 * dates) with the less common fields under "More options". The disclosure label is always shown
 * at the top of the block and in every output; editors can change its wording, not remove it.
 * Budgets, targeting and billing have no field: they are never stored in the content. The
 * stored data goes through the shared content policy (`BLOCK_POLICIES.sponsored`), the same
 * rules the server applies on save.
 */
export class SponsoredTool {
  static get toolbox() {
    return { title: 'Sponsored content', icon: ICONS.sponsored };
  }

  static get isReadOnlySupported() {
    return true;
  }

  static get sanitize() {
    return {};
  }

  /**
   * @param {{ data?: object, config?: { t?: Function }, readOnly?: boolean, block?: { dispatchChange?: Function } }} options - Editor.js tool options.
   */
  constructor({ data, config, readOnly, block }) {
    this.config = config || {};
    this.readOnly = Boolean(readOnly);
    this.block = block;
    const clean = BLOCK_POLICIES.sponsored(data && typeof data === 'object' ? data : {});
    // A new block starts active, so the editor sees it render; stored blocks keep their status.
    if (!data || data.status === undefined) clean.status = 'active';
    this.data = clean;
    this.nodes = {};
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

  /** Tells Editor.js that the block changed. */
  changed() {
    if (this.block && typeof this.block.dispatchChange === 'function') this.block.dispatchChange();
  }

  /**
   * Text of the state line under the badge (shown, scheduled, ended, off, incomplete).
   * @returns {string} Text.
   */
  stateText() {
    const state = sponsoredState(BLOCK_POLICIES.sponsored(this.data));
    const texts = {
      active: this.t('tools.sponsored.state.active', 'Shown to readers'),
      inactive: this.t('tools.sponsored.state.inactive', 'Off: not shown to readers'),
      scheduled: this.t('tools.sponsored.state.scheduled', 'Scheduled: shown from the start date'),
      expired: this.t('tools.sponsored.state.expired', 'Ended: not shown to readers'),
      incomplete: this.t(
        'tools.sponsored.state.incomplete',
        'Add an advertiser and a headline to show this block'
      ),
    };
    return texts[state] || '';
  }

  /**
   * Renders the block: badge, state and the form (read only: a summary).
   * @returns {HTMLElement} Block element.
   */
  render() {
    const badge = el('span', {
      className: 'mex-sponsored-tool__badge',
      text: this.data.disclosure || DEFAULT_DISCLOSURE,
    });
    const state = el('span', { className: 'mex-sponsored-tool__state', text: this.stateText() });
    this.nodes.badge = badge;
    this.nodes.state = state;
    const wrapper = el('div', {
      className: 'mex-sponsored-tool',
      attrs: { 'data-mex-sponsored': '' },
      children: [el('div', { className: 'mex-sponsored-tool__head', children: [badge, state] })],
    });
    if (this.readOnly) {
      wrapper.append(
        el('p', { className: 'mex-sponsored-tool__headline', text: this.data.headline }),
        el('p', { className: 'mex-tool__muted', text: this.data.advertiser })
      );
      return wrapper;
    }

    const d = this.data;
    const n = this.nodes;
    n.advertiser = input({ value: d.advertiser, placeholder: 'Example Hosting' });
    n.headline = input({ value: d.headline });
    n.description = el('textarea', { className: 'mex-tool__input', attrs: { rows: 3 } });
    n.description.value = d.description;
    n.url = input({ value: d.url, placeholder: 'https://', type: 'url' });
    n.cta = input({ value: d.cta, placeholder: DEFAULT_SPONSORED_CTA });
    n.disclosure = input({ value: d.disclosure, placeholder: DEFAULT_DISCLOSURE });
    n.status = select(
      [
        { value: 'active', label: this.t('tools.sponsored.status.active', 'Active') },
        { value: 'inactive', label: this.t('tools.sponsored.status.inactive', 'Off') },
      ],
      d.status
    );
    n.startsAt = input({ value: dateInputValue(d.startsAt), type: 'date' });
    n.endsAt = input({ value: dateInputValue(d.endsAt), type: 'date' });
    n.error = el('p', { className: 'mex-tool__error', attrs: { role: 'alert' } });

    // More options (progressive disclosure).
    n.campaignId = input({ value: d.campaignId, placeholder: 'spring-campaign' });
    n.sponsor = input({ value: d.sponsor });
    n.product = input({ value: d.product });
    n.advertiserUrl = input({ value: d.advertiserUrl, placeholder: 'https://', type: 'url' });
    n.imageUrl = input({ value: d.image ? d.image.url : '', placeholder: 'https://', type: 'url' });
    n.imageAlt = input({ value: d.image ? d.image.alt : '' });
    n.amount = input({ value: d.offer ? d.offer.amount : '', placeholder: '19.00' });
    n.currency = input({ value: d.offer ? d.offer.currency : '', placeholder: 'EUR' });
    n.billing = select(
      [
        { value: 'one_time', label: this.t('tools.sponsored.billing.oneTime', 'One-time price') },
        { value: 'subscription', label: this.t('tools.sponsored.billing.monthly', 'Per month') },
      ],
      d.offer && d.offer.billingModel === 'subscription' ? 'subscription' : 'one_time'
    );
    n.language = input({ value: d.language, placeholder: 'en' });
    n.categories = input({ value: d.categories.join(', ') });
    n.topics = input({ value: d.topics.join(', ') });
    n.termsUrl = input({ value: d.termsUrl, placeholder: 'https://', type: 'url' });
    n.affiliate = el('input', { attrs: { type: 'checkbox' } });
    n.affiliate.checked = d.affiliate;
    n.affiliateDisclosure = input({ value: d.affiliateDisclosure });

    const sync = () => {
      const next = {
        ...Object.fromEntries(TEXT_FIELDS.map((key) => [key, n[key].value])),
        description: n.description.value,
        status: n.status.value,
        // Whole days in UTC: the campaign starts at the beginning of the start date and ends at
        // the end of the end date.
        startsAt: n.startsAt.value ? `${n.startsAt.value}T00:00:00Z` : '',
        endsAt: n.endsAt.value ? `${n.endsAt.value}T23:59:59Z` : '',
        campaignId: n.campaignId.value.trim().toLowerCase(),
        sponsor: n.sponsor.value,
        product: n.product.value,
        advertiserUrl: n.advertiserUrl.value.trim(),
        image: n.imageUrl.value.trim() ? { url: n.imageUrl.value.trim(), alt: n.imageAlt.value } : undefined,
        offer: n.amount.value.trim()
          ? {
              amount: n.amount.value.trim().replace(',', '.'),
              currency: n.currency.value.trim().toUpperCase(),
              billingModel: n.billing.value,
              ...(n.billing.value === 'subscription' ? { interval: 'month' } : {}),
            }
          : undefined,
        language: n.language.value.trim(),
        categories: splitList(n.categories.value),
        topics: splitList(n.topics.value),
        termsUrl: n.termsUrl.value.trim(),
        affiliate: n.affiliate.checked,
        affiliateDisclosure: n.affiliateDisclosure.value,
      };
      next.url = next.url.trim();
      this.data = next;
      const problems = [];
      for (const key of ['url', 'advertiserUrl', 'termsUrl'])
        if (next[key] && !sanitizeUrl(next[key], { schemes: ['http', 'https'] })) problems.push(key);
      if (next.image && !sanitizeUrl(next.image.url, { schemes: ['http', 'https'] })) problems.push('image');
      if (next.offer && !BLOCK_POLICIES.sponsored({ offer: next.offer }).offer) problems.push('price');
      if (next.startsAt && next.endsAt && next.startsAt >= next.endsAt) problems.push('dates');
      n.error.textContent = problems.length
        ? this.t(
            'tools.sponsored.invalid',
            'Check the links (https:// or /path), the price (for example 19.00 and EUR) and the dates.'
          )
        : '';
      badge.textContent = next.disclosure.trim() || DEFAULT_DISCLOSURE;
      state.textContent = this.stateText();
      this.changed();
    };
    for (const node of Object.values(n))
      if (node && node !== n.error && typeof node.addEventListener === 'function') {
        node.addEventListener('input', sync);
        node.addEventListener('change', sync);
      }

    const affiliateLabel = el('label', {
      className: 'mex-tool__check',
      children: [
        n.affiliate,
        el('span', { text: this.t('tools.sponsored.affiliate', 'This is an affiliate link') }),
      ],
    });
    const more = el('details', {
      className: 'mex-sponsored-tool__more',
      children: [
        el('summary', { text: this.t('tools.sponsored.more', 'More options') }),
        el('div', {
          className: 'mex-tool__grid',
          children: [
            field(this.t('tools.sponsored.campaignId', 'Campaign ID'), n.campaignId),
            field(this.t('tools.sponsored.sponsor', 'Brand (if different)'), n.sponsor),
            field(this.t('tools.sponsored.product', 'Product or service'), n.product),
            field(this.t('tools.sponsored.advertiserUrl', 'Advertiser website'), n.advertiserUrl),
            field(this.t('tools.sponsored.imageUrl', 'Image URL'), n.imageUrl),
            field(this.t('tools.sponsored.imageAlt', 'Image alt text'), n.imageAlt),
            field(this.t('tools.sponsored.amount', 'Price'), n.amount),
            field(this.t('tools.sponsored.currency', 'Currency'), n.currency),
            field(this.t('tools.sponsored.billing', 'Billing'), n.billing),
            field(this.t('tools.sponsored.language', 'Language'), n.language),
            field(this.t('tools.sponsored.categories', 'Categories (comma-separated)'), n.categories),
            field(this.t('tools.sponsored.topics', 'Topics (comma-separated)'), n.topics),
            field(this.t('tools.sponsored.termsUrl', 'Advertising terms'), n.termsUrl),
            field(this.t('tools.sponsored.affiliateDisclosure', 'Affiliate note'), n.affiliateDisclosure),
          ],
        }),
        affiliateLabel,
      ],
    });

    wrapper.append(
      el('div', {
        className: 'mex-tool__grid',
        children: [
          field(this.t('tools.sponsored.advertiser', 'Advertiser'), n.advertiser),
          field(this.t('tools.sponsored.headline', 'Headline'), n.headline),
          field(this.t('tools.sponsored.description', 'Description'), n.description),
          field(this.t('tools.sponsored.url', 'Landing page'), n.url),
          field(this.t('tools.sponsored.cta', 'Button text'), n.cta),
          field(this.t('tools.sponsored.disclosure', 'Disclosure label'), n.disclosure),
          field(this.t('tools.sponsored.status', 'Status'), n.status),
          field(this.t('tools.sponsored.startsAt', 'Start date'), n.startsAt),
          field(this.t('tools.sponsored.endsAt', 'End date'), n.endsAt),
        ],
      }),
      n.error,
      el('p', {
        className: 'mex-tool__muted',
        text: this.t(
          'tools.sponsored.hint',
          'Readers and AI assistants always see the disclosure. Links are marked as sponsored. Budgets and targeting are not stored here.'
        ),
      }),
      more
    );
    return wrapper;
  }

  /**
   * @returns {object} Clean data (the marker is added by `markedTool`).
   */
  save() {
    const { _mex: _marker, ...clean } = BLOCK_POLICIES.sponsored(this.data);
    return clean;
  }

  /**
   * Keeps a block only with an advertiser and a headline (an empty new block is dropped).
   * @param {object} data - Saved data.
   * @returns {boolean} Valid.
   */
  validate(data) {
    return Boolean(data && data.advertiser && data.headline);
  }
}
