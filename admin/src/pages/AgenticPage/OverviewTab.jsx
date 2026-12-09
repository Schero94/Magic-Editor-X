import { useState } from 'react';
import { Accordion, Alert, Badge, Box, Flex, LinkButton, Typography } from '@strapi/design-system';
import { ExternalLink, WarningCircle } from '@strapi/icons';
import { CodeSnippet, PropertyList, SectionCard, useT } from '../../components/ui';
import { FEATURE_GUIDES, FEATURE_IDS, FEATURE_SNIPPETS, featureState, overviewOf } from './features.mjs';

/**
 * Name of a feature.
 * @param {Function} t - Translate.
 * @param {string} id - Feature id.
 * @returns {string} Name.
 */
export const featureName = (t, id) => {
  switch (id) {
    case 'agentic':
      return t('settings.agentic.feature.agentic', 'Agent-readable output (MAW)');
    case 'manifest':
      return t('settings.agentic.feature.manifest', 'Site manifest');
    case 'offers':
      return t('settings.agentic.feature.offers', 'Offer feed');
    case 'sponsored':
      return t('settings.agentic.feature.sponsored', 'Sponsored feed');
    case 'analytics':
      return t('settings.agentic.feature.analytics', 'Analytics');
    case 'indexNow':
      return t('settings.agentic.feature.indexNow', 'IndexNow');
    case 'paywall':
      return t('settings.agentic.feature.paywall', 'Paywall');
    default:
      return t('settings.agentic.feature.noindex', 'No indexing of API copies');
  }
};

/**
 * One-line description of a feature.
 * @param {Function} t - Translate.
 * @param {string} id - Feature id.
 * @returns {string} Description.
 */
const featureDescription = (t, id) => {
  switch (id) {
    case 'agentic':
      return t(
        'settings.agentic.feature.agentic.description',
        'Your content as a structured document for AI agents (?mex=agent).'
      );
    case 'manifest':
      return t(
        'settings.agentic.feature.manifest.description',
        'One public file that lists your feeds, policies and other formats.'
      );
    case 'offers':
      return t(
        'settings.agentic.feature.offers.description',
        'Your paywall offers as a public, machine-readable feed.'
      );
    case 'sponsored':
      return t(
        'settings.agentic.feature.sponsored.description',
        'Active sponsored content blocks as a public, disclosed feed.'
      );
    case 'analytics':
      return t(
        'settings.agentic.feature.analytics.description',
        'Daily counts of agent and feed requests, clicks and conversions. No personal data.'
      );
    case 'indexNow':
      return t(
        'settings.agentic.feature.indexNow.description',
        'Tells participating search engines (not Google) when a public page changes.'
      );
    case 'paywall':
      return t(
        'settings.agentic.feature.paywall.description',
        'Readers without access get the free preview and a link to the full article.'
      );
    default:
      return t(
        'settings.agentic.feature.noindex.description',
        'Search engines index your page, not the Content API copy of it.'
      );
  }
};

/**
 * What is missing, per feature and problem code (`GET /agentic/status`).
 * @param {Function} t - Translate.
 * @param {string} feature - Feature id.
 * @param {string} code - Problem code.
 * @param {object} status - Status DTO.
 * @returns {string} Hint.
 */
const problemText = (t, feature, code, status) => {
  if (code === 'agentic_off')
    return t(
      'settings.agentic.problem.agenticOff',
      'Turn on agentic.enabled first: this feature builds on it.'
    );
  if (code === 'public_url')
    return status.agentic.publicUrlInvalid
      ? t(
          'settings.agentic.problem.publicUrlInvalid',
          'agentic.publicUrl is not a valid https URL of your public site.'
        )
      : t(
          'settings.agentic.problem.publicUrl',
          'Set agentic.publicUrl to the https URL of your public site.'
        );
  if (code === 'page_pattern')
    return t(
      'settings.agentic.problem.pagePattern',
      'Set links.urlPattern to the page URL of an entry, so agents get each article’s canonical URL.'
    );
  if (code === 'no_offers')
    return t(
      'settings.agentic.problem.noOffers',
      'No offers are defined in paywall.offers, so the feed is empty.'
    );
  if (code === 'none_active')
    return t(
      'settings.agentic.problem.noneActive',
      'No offer is active (they are expired, scheduled or unavailable), so the feed is empty.'
    );
  if (code === 'no_sources')
    return t(
      'settings.agentic.problem.noSources',
      'List the content types to scan in agentic.feeds.sponsored.sources; without them the feed is empty.'
    );
  if (code === 'key')
    return t(
      'settings.agentic.problem.indexNowKey',
      'Set agentic.indexNow.key (8 to 128 letters, digits or hyphens) and serve it as a text file on your site.'
    );
  if (code === 'key_location')
    return t(
      'settings.agentic.problem.indexNowKeyLocation',
      'agentic.indexNow.keyLocation must be an https URL on your public site, without query or fragment.'
    );
  if (code === 'endpoint')
    return t(
      'settings.agentic.problem.indexNowEndpoint',
      'agentic.indexNow.endpoint must be one of the indexnow.org endpoints.'
    );
  if (code === 'url_pattern')
    return t(
      'settings.agentic.problem.urlPattern',
      'Set links.urlPattern or paywall.continueUrl, so each entry has a public page URL.'
    );
  if (code === 'continue_url')
    return t(
      'settings.agentic.problem.continueUrl',
      'Set paywall.continueUrl or links.urlPattern, so the free preview links to the full article.'
    );
  return t('settings.agentic.problem.unknown', 'Check this feature in config/plugins.js.');
};

/**
 * Badge of a feature state (theme tokens; the same pairs the server details use).
 * @param {{ t: Function, state: 'on'|'off'|'attention' }} props - Props.
 * @returns {JSX.Element} Badge.
 */
const StateBadge = ({ t, state }) => {
  if (state === 'on')
    return (
      <Badge backgroundColor="success100" textColor="success700">
        {t('settings.agentic.state.on', 'On')}
      </Badge>
    );
  if (state === 'attention')
    return (
      // warning700 on warning100 is 4.03:1 in the light theme; neutral800 keeps AA in both themes.
      <Badge backgroundColor="warning100" textColor="neutral800">
        {t('settings.agentic.state.attention', 'Check setup')}
      </Badge>
    );
  return (
    <Badge backgroundColor="neutral150" textColor="neutral700">
      {t('settings.agentic.state.off', 'Off')}
    </Badge>
  );
};

/**
 * On or Off as text.
 * @param {Function} t - Translate.
 * @param {boolean} value - Value.
 * @returns {string} Text.
 */
const onOff = (t, value) =>
  value ? t('settings.agentic.value.on', 'On') : t('settings.agentic.value.off', 'Off');

/**
 * Read-only values of one feature.
 * @param {Function} t - Translate.
 * @param {string} id - Feature id.
 * @param {object} status - Status DTO.
 * @returns {Array<{ key: string, label: string, value: string, hint?: string }>} Rows.
 */
const detailRows = (t, id, status) => {
  const notSet = t('settings.agentic.value.notSet', 'Not set');
  const set = t('settings.agentic.value.set', 'Set');
  const count = (value) => t('settings.agentic.value.count', '{count, number}', { count: value });
  switch (id) {
    case 'agentic':
      return [
        { key: 'enabled', label: 'agentic.enabled', value: onOff(t, status.agentic.enabled) },
        {
          key: 'publicUrl',
          label: 'agentic.publicUrl',
          value: status.agentic.publicUrl || notSet,
        },
        {
          key: 'pattern',
          label: t('settings.agentic.detail.pagePattern', 'Page URL pattern'),
          value: status.agentic.pagePattern || notSet,
          hint: t('settings.agentic.detail.pagePattern.hint', 'links.urlPattern, else paywall.continueUrl.'),
        },
        {
          key: 'publisher',
          label: 'agentic.publisher',
          value: status.agentic.publisher ? status.agentic.publisher.name : notSet,
        },
        { key: 'schemaType', label: 'agentic.schemaType', value: status.agentic.schemaType },
        {
          key: 'hosts',
          label: 'agentic.actionHosts',
          value: status.agentic.actionHosts.length
            ? status.agentic.actionHosts.join(', ')
            : t('settings.agentic.detail.anyHost', 'Any https host'),
        },
        {
          key: 'fieldsOff',
          label: t('settings.agentic.detail.fieldsOff', 'Fields left out of agent output'),
          value: count(status.fields.agenticOff),
          hint: t(
            'settings.agentic.detail.fieldsOff.hint',
            'Field option "Agent output" in the Content-Type Builder.'
          ),
        },
        {
          key: 'actionsOff',
          label: t('settings.agentic.detail.actionsOff', 'Fields without action links'),
          value: count(status.fields.actionsOff),
        },
      ];
    case 'manifest':
      return [
        { key: 'enabled', label: 'agentic.manifest.enabled', value: onOff(t, status.manifest.requested) },
        { key: 'llmsTxt', label: 'llms.txt', value: status.manifest.llmsTxt ? set : notSet },
        { key: 'sitemap', label: 'sitemap', value: status.manifest.sitemap ? set : notSet },
      ];
    case 'offers':
      return [
        {
          key: 'enabled',
          label: 'agentic.feeds.offers.enabled',
          value: onOff(t, status.feeds.offers.requested),
        },
        {
          key: 'offers',
          label: t('settings.agentic.detail.offers', 'Offers in paywall.offers'),
          value: status.paywall.offers.length
            ? status.paywall.offers
                .map((offer) => `${offer.title} (${offer.id}): ${offerStateText(t, offer.state)}`)
                .join(' · ')
            : notSet,
        },
        {
          key: 'cache',
          label: t('settings.agentic.detail.cache', 'Cache and rate limit'),
          value: t(
            'settings.agentic.detail.cache.value',
            '{seconds, number} s cache, {max, number} requests per {window, number} s and client',
            {
              seconds: status.feeds.maxAge,
              max: status.feeds.rateLimit.max,
              window: status.feeds.rateLimit.windowSeconds,
            }
          ),
        },
      ];
    case 'sponsored':
      return [
        {
          key: 'enabled',
          label: 'agentic.feeds.sponsored.enabled',
          value: onOff(t, status.feeds.sponsored.requested),
        },
        {
          key: 'sources',
          label: 'agentic.feeds.sponsored.sources',
          value: status.feeds.sponsored.sources.length ? status.feeds.sponsored.sources.join(', ') : notSet,
        },
      ];
    case 'analytics':
      return [
        {
          key: 'enabled',
          label: 'agentic.analytics.enabled',
          value: onOff(t, status.analytics.requested),
        },
        {
          key: 'retention',
          label: 'agentic.analytics.retentionDays',
          value: t('settings.agentic.detail.days', '{count, plural, one {# day} other {# days}}', {
            count: status.analytics.retentionDays,
          }),
        },
        { key: 'clicks', label: 'agentic.analytics.clicks', value: onOff(t, status.analytics.clicks) },
      ];
    case 'indexNow':
      return [
        { key: 'enabled', label: 'agentic.indexNow.enabled', value: onOff(t, status.indexNow.requested) },
        {
          key: 'key',
          label: 'agentic.indexNow.key',
          value: status.indexNow.keySet ? set : notSet,
          hint: t('settings.agentic.detail.key.hint', 'The key itself is never shown here.'),
        },
        { key: 'endpoint', label: 'agentic.indexNow.endpoint', value: status.indexNow.endpoint || notSet },
        {
          key: 'types',
          label: 'agentic.indexNow.contentTypes',
          value: status.indexNow.contentTypes.length
            ? status.indexNow.contentTypes.join(', ')
            : t('settings.agentic.detail.publicTypes', 'Every type the Public role can read'),
        },
      ];
    case 'paywall':
      return [
        {
          key: 'fields',
          label: t('settings.agentic.detail.paywallFields', 'Fields with a paywall'),
          value: count(status.paywall.fields),
          hint: t(
            'settings.agentic.detail.paywallFields.hint',
            'Field option "Paywall" in the Content-Type Builder.'
          ),
        },
        {
          key: 'access',
          label: t('settings.agentic.detail.access', 'Who reads everything'),
          value: t(
            'settings.agentic.detail.access.value',
            '{roles, plural, one {# role} other {# roles}}, {tokens, plural, one {# API token type} other {# API token types}}',
            { roles: status.paywall.roles, tokens: status.paywall.apiTokens }
          ),
          hint: status.paywall.customCheck
            ? t('settings.agentic.detail.customCheck', 'A custom isEntitled check is set.')
            : undefined,
        },
        { key: 'continue', label: 'paywall.continueUrl', value: status.paywall.continueUrl || notSet },
        { key: 'label', label: 'paywall.continueLabel', value: status.paywall.continueLabel },
      ];
    default:
      return [{ key: 'noindex', label: 'api.noindex', value: onOff(t, status.api.noindex) }];
  }
};

/**
 * State of a paywall offer as text.
 * @param {Function} t - Translate.
 * @param {string} state - `active`, `scheduled`, `expired` or `unavailable`.
 * @returns {string} Text.
 */
export const offerStateText = (t, state) => {
  switch (state) {
    case 'active':
      return t('settings.agentic.offer.active', 'active');
    case 'scheduled':
      return t('settings.agentic.offer.scheduled', 'not started yet');
    case 'expired':
      return t('settings.agentic.offer.expired', 'expired');
    default:
      return t('settings.agentic.offer.unavailable', 'unavailable');
  }
};

/**
 * Overview of the agentic features (2.26): a summary, then one collapsed item per feature with
 * its state, what is missing, its current values, the snippet that turns it on and its guide.
 * @param {{ status: object }} props - Status DTO from `GET /agentic/status`.
 * @returns {JSX.Element} Tab content.
 */
export const OverviewTab = ({ status }) => {
  const t = useT();
  const [summaryOpen, setSummaryOpen] = useState(true);
  const summary = overviewOf(status);
  const close = t('settings.close', 'Close');

  let alert;
  if (summary.attention.length)
    alert = (
      <Alert
        variant="warning"
        closeLabel={close}
        onClose={() => setSummaryOpen(false)}
        title={t(
          'settings.agentic.summary.attention',
          '{count, plural, one {# feature needs attention} other {# features need attention}}',
          { count: summary.attention.length }
        )}
      >
        {t('settings.agentic.summary.attention.body', 'Open {features} below to see what is missing.', {
          features: summary.attention.map((id) => featureName(t, id)).join(', '),
        })}
      </Alert>
    );
  else if (!summary.on)
    alert = (
      <Alert
        variant="default"
        closeLabel={close}
        onClose={() => setSummaryOpen(false)}
        title={t('settings.agentic.summary.off', 'The agentic features are off')}
      >
        {t(
          'settings.agentic.summary.off.body',
          'Start with agent-readable output: open it below, copy its snippet into config/plugins.js and restart Strapi.'
        )}
      </Alert>
    );
  else
    alert = (
      <Alert
        variant="success"
        closeLabel={close}
        onClose={() => setSummaryOpen(false)}
        title={t(
          'settings.agentic.summary.ok',
          '{count, plural, one {# feature is on and set up} other {# features are on and set up}}',
          { count: summary.on }
        )}
      >
        {t(
          'settings.agentic.summary.ok.body',
          'Nothing is missing. Changes to config/plugins.js apply after Strapi restarts.'
        )}
      </Alert>
    );

  return (
    <Flex direction="column" alignItems="stretch" gap={6} minWidth={0}>
      {summaryOpen ? alert : null}
      <SectionCard
        title={t('settings.agentic.features.title', 'Features')}
        subtitle={t(
          'settings.agentic.features.subtitle',
          'These options are set in config/plugins.js and apply after a restart. Open a feature to see its values and the snippet that turns it on.'
        )}
      >
        <Accordion.Root>
          {FEATURE_IDS.map((id) => {
            const { state, problems } = featureState(status, id);
            return (
              <Accordion.Item key={id} value={id} data-testid={`mex-agentic-feature-${id}`}>
                <Accordion.Header>
                  <Accordion.Trigger description={featureDescription(t, id)}>
                    {featureName(t, id)}
                  </Accordion.Trigger>
                  <Accordion.Actions>
                    <StateBadge t={t} state={state} />
                  </Accordion.Actions>
                </Accordion.Header>
                <Accordion.Content>
                  <Box padding={{ initial: 3, medium: 4 }} minWidth={0}>
                    <Flex direction="column" alignItems="stretch" gap={4} minWidth={0}>
                      {problems.map((code) => (
                        <Flex key={code} gap={2} alignItems="flex-start" minWidth={0}>
                          <Box paddingTop={1}>
                            <WarningCircle fill="warning600" aria-hidden focusable={false} />
                          </Box>
                          <Typography variant="omega" textColor="neutral800">
                            {problemText(t, id, code, status)}
                          </Typography>
                        </Flex>
                      ))}
                      <PropertyList items={detailRows(t, id, status)} />
                      <CodeSnippet
                        code={FEATURE_SNIPPETS[id]}
                        label={t('settings.agentic.snippet', 'Example for config/plugins.js')}
                        testId={`mex-agentic-snippet-${id}`}
                      />
                      <Flex>
                        <LinkButton
                          href={FEATURE_GUIDES[id]}
                          isExternal
                          variant="tertiary"
                          size="S"
                          endIcon={<ExternalLink aria-hidden />}
                        >
                          {t('settings.agentic.guide', 'Read the guide')}
                        </LinkButton>
                      </Flex>
                    </Flex>
                  </Box>
                </Accordion.Content>
              </Accordion.Item>
            );
          })}
        </Accordion.Root>
      </SectionCard>
    </Flex>
  );
};

export default OverviewTab;
