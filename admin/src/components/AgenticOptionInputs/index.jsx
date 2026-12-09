import { useEffect, useState } from 'react';
import { Checkbox, Field, SingleSelect, SingleSelectOption, Typography } from '@strapi/design-system';
import { useIntl } from 'react-intl';
import { useT } from '../ui/useT';
import { loadOffers } from '../../editor/offers-store';

/**
 * Content-Type Builder inputs of the 2.26 agentic field options, registered in the plugin's admin
 * `bootstrap` (`apis.forms.components.add`) like the "Component blocks" input.
 *
 * - `PaywallOfferInput` (`options.paywallOffer`): the offer a teaser of this field shows when its
 *   break names none, chosen from `paywall.offers` (`GET /agentic/offers`). An id stored earlier
 *   that is no longer configured stays selectable, marked, so it can be cleared.
 * - `AgenticSwitchInput` (`options.agentic`, `options.agenticActions`): a checkbox that is on
 *   unless the option is turned off (`agentic: 'off'`, `agenticActions: false`), so fields
 *   created before 2.26, which have no value, show what the server does with them.
 */

/** State labels of offers that are not active (`{title}`). */
const STATE_LABELS = {
  scheduled: ['field.options.paywallOffer.scheduled', '{title} (scheduled)'],
  expired: ['field.options.paywallOffer.expired', '{title} (expired)'],
  unavailable: ['field.options.paywallOffer.unavailable', '{title} (not available)'],
  unknown: ['field.options.paywallOffer.unknown', '{title} (not configured)'],
};

/**
 * @param {object} props - Props of a CTB custom input (GenericInput).
 * @param {string} props.name - `options.paywallOffer`.
 * @param {unknown} props.value - Stored option value.
 * @param {(event: { target: { name: string, value: string } }) => void} props.onChange - CTB form change.
 * @param {{ id: string, defaultMessage: string }} props.intlLabel - Label.
 * @param {{ id: string, defaultMessage: string }} [props.description] - Description.
 * @param {string} [props.error] - Error.
 * @returns {JSX.Element} Input.
 */
export const PaywallOfferInput = ({ name, value, onChange, intlLabel, description, error }) => {
  const { formatMessage } = useIntl();
  const t = useT();
  const [state, setState] = useState({ status: 'loading', offers: [] });

  useEffect(() => {
    let active = true;
    loadOffers()
      .then((offers) => {
        if (active) setState({ status: 'ready', offers });
      })
      .catch(() => {
        if (active) setState({ status: 'error', offers: [] });
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = typeof value === 'string' ? value : '';
  const label = (title, offerState) => {
    const entry = STATE_LABELS[offerState];
    return entry ? t(entry[0], entry[1], { title }) : title;
  };
  const options = state.offers.map((offer) => ({
    value: offer.id,
    label: label(offer.title || offer.id, offer.state),
  }));
  if (selected && !state.offers.some((offer) => offer.id === selected))
    options.push({
      value: selected,
      label: state.status === 'ready' ? label(selected, 'unknown') : selected,
    });
  const chosen = state.offers.find((offer) => offer.id === selected);
  const chosenState = selected && state.status === 'ready' ? (chosen ? chosen.state : 'unknown') : '';

  return (
    <Field.Root
      name={name}
      id={name}
      hint={description ? formatMessage(description) : undefined}
      error={error || undefined}
    >
      <Field.Label>{formatMessage(intlLabel)}</Field.Label>
      <SingleSelect
        value={selected || null}
        onChange={(next) => onChange({ target: { name, value: String(next) } })}
        onClear={() => onChange({ target: { name, value: '' } })}
        clearLabel={t('field.options.paywallOffer.clear', 'No default offer')}
        placeholder={t('field.options.paywallOffer.placeholder', 'No default offer')}
        disabled={state.status === 'loading' || (!options.length && state.status === 'ready')}
        data-testid="mex-paywall-offer-option"
      >
        {options.map((option) => (
          <SingleSelectOption key={option.value} value={option.value}>
            {option.label}
          </SingleSelectOption>
        ))}
      </SingleSelect>
      <Field.Hint />
      <Field.Error />
      {state.status === 'error' ? (
        <Typography variant="pi" textColor="danger600">
          {t('field.options.paywallOffer.loadError', 'The offers could not be loaded.')}
        </Typography>
      ) : null}
      {state.status === 'ready' && !state.offers.length ? (
        <Typography variant="pi" textColor="neutral600">
          {t(
            'field.options.paywallOffer.none',
            'No offers yet. Add them to paywall.offers in config/plugins.js (see Settings > AI & Agentic Web).'
          )}
        </Typography>
      ) : null}
      {chosenState && chosenState !== 'active' ? (
        <Typography variant="pi" textColor="neutral800" data-testid="mex-paywall-offer-state">
          {t(
            'field.options.paywallOffer.inactive',
            'Readers see no offer while this one is not active. Choose another offer or clear the field.'
          )}
        </Typography>
      ) : null}
    </Field.Root>
  );
};

/** Value written when the checkbox is turned off, and the stored value that means "off". */
const OFF_VALUES = {
  'options.agentic': { off: 'off', on: 'on', isOff: (value) => value === 'off' },
  'options.agenticActions': { off: false, on: true, isOff: (value) => value === false },
};

/**
 * @param {object} props - Props of a CTB custom input (GenericInput).
 * @param {'options.agentic'|'options.agenticActions'} props.name - Option.
 * @param {unknown} props.value - Stored option value.
 * @param {(event: { target: { name: string, value: unknown } }) => void} props.onChange - CTB form change.
 * @param {{ id: string, defaultMessage: string }} props.intlLabel - Label.
 * @param {{ id: string, defaultMessage: string }} [props.description] - Description.
 * @param {string} [props.error] - Error.
 * @returns {JSX.Element} Input.
 */
export const AgenticSwitchInput = ({ name, value, onChange, intlLabel, description, error }) => {
  const { formatMessage } = useIntl();
  const rule = OFF_VALUES[name] || OFF_VALUES['options.agenticActions'];
  return (
    <Field.Root
      name={name}
      id={name}
      hint={description ? formatMessage(description) : undefined}
      error={error || undefined}
    >
      <Checkbox
        name={name}
        checked={!rule.isOff(value)}
        onCheckedChange={(checked) =>
          onChange({ target: { name, value: checked === true ? rule.on : rule.off } })
        }
      >
        {formatMessage(intlLabel)}
      </Checkbox>
      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
};
