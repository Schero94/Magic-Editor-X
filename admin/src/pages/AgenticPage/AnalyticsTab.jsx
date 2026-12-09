import { useState } from 'react';
import {
  Box,
  Button,
  EmptyStateLayout,
  Field,
  Flex,
  LinkButton,
  Loader,
  SingleSelect,
  SingleSelectOption,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
  Typography,
} from '@strapi/design-system';
import { ExternalLink } from '@strapi/icons';
import { useIntl } from 'react-intl';
import styled from 'styled-components';
import { CodeSnippet, CollapsibleDetails, SectionCard, useT } from '../../components/ui';
import { API } from '../../utils/api';
import { useAdminGet } from './useAdminGet';
import { PERIODS, crawlerRows, dailySeries, isEmptySummary, targetRows, totalsOf } from './analytics.mjs';
import { FEATURE_GUIDES, FEATURE_SNIPPETS } from './features.mjs';

/** Bars of the daily chart: one flexible column per day, the height is the share of the maximum. */
const Bars = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 12rem;
  min-width: 0;
  padding-bottom: 1px;
  border-bottom: 1px solid ${({ theme }) => theme.colors.neutral300};
`;

const Bar = styled.div`
  flex: 1 1 0;
  min-width: 1px;
  height: ${({ $share }) => `${Math.max($share * 100, 0)}%`};
  min-height: ${({ $share }) => ($share > 0 ? '2px' : '0')};
  border-radius: 2px 2px 0 0;
  background: ${({ theme }) => theme.colors.primary600};
`;

/**
 * A number with its label (summary tiles).
 * @param {{ label: string, value: string, testId: string }} props - Props.
 * @returns {JSX.Element} Tile.
 */
const Tile = ({ label, value, testId }) => (
  <Box background="neutral100" hasRadius padding={4} minWidth={0} flex="1 1 16rem" data-testid={testId}>
    <Flex direction="column" alignItems="flex-start" gap={1}>
      <Typography variant="sigma" textColor="neutral600">
        {label}
      </Typography>
      <Typography variant="beta" tag="p" textColor="neutral800">
        {value}
      </Typography>
    </Flex>
  </Box>
);

/**
 * A small table of name and number columns.
 * @param {{ columns: string[], rows: Array<{ key: string, cells: string[] }>, testId: string }} props - Props.
 * @returns {JSX.Element} Table.
 */
const NumberTable = ({ columns, rows, testId }) => (
  <Table colCount={columns.length} rowCount={rows.length + 1} data-testid={testId}>
    <Thead>
      <Tr>
        {columns.map((column) => (
          <Th key={column}>
            <Typography variant="sigma">{column}</Typography>
          </Th>
        ))}
      </Tr>
    </Thead>
    <Tbody>
      {rows.map((row) => (
        <Tr key={row.key}>
          {row.cells.map((cell, index) => (
            <Td key={columns[index]}>
              <Typography textColor="neutral800">{cell}</Typography>
            </Td>
          ))}
        </Tr>
      ))}
    </Tbody>
  </Table>
);

/**
 * Analytics of the agentic layer (2.26, RBAC `plugin::magic-editor-x.analytics.read`): totals,
 * requests per day, crawlers (requests and reported page views, indicative), offers and campaigns.
 * Reads `GET /magic-editor-x/agentic/analytics?days=`; aggregate counters only.
 * @returns {JSX.Element} Tab content.
 */
export const AnalyticsTab = () => {
  const t = useT();
  const { formatNumber, formatDate } = useIntl();
  const [days, setDays] = useState(30);
  const result = useAdminGet(API.agenticAnalytics, { enabled: true, params: { days } });
  const summary = result.data;
  const number = (value) => formatNumber(value);
  const day = (date) => formatDate(`${date}T00:00:00Z`, { dateStyle: 'medium', timeZone: 'UTC' });

  const period = (
    <Box minWidth={0} flex="0 1 24rem">
      <Field.Root name="mex-analytics-period">
        <Field.Label>{t('settings.agentic.analytics.period', 'Period')}</Field.Label>
        <SingleSelect
          value={String(days)}
          onChange={(next) => setDays(Number(next))}
          data-testid="mex-analytics-period"
        >
          {PERIODS.map((value) => (
            <SingleSelectOption key={value} value={String(value)}>
              {t('settings.agentic.analytics.lastDays', 'Last {count, number} days', { count: value })}
            </SingleSelectOption>
          ))}
        </SingleSelect>
      </Field.Root>
    </Box>
  );

  if (result.status === 'error')
    return (
      <EmptyStateLayout
        hasRadius
        shadow="tableShadow"
        content={t(
          'settings.agentic.analytics.loadError',
          'The analytics could not be loaded. Check the connection and try again.'
        )}
        action={
          <Button variant="secondary" onClick={result.reload}>
            {t('settings.retry', 'Try again')}
          </Button>
        }
      />
    );
  if (!summary)
    return (
      <Flex justifyContent="center" padding={8}>
        <Loader>{t('settings.agentic.analytics.loading', 'Loading the analytics')}</Loader>
      </Flex>
    );

  const empty = isEmptySummary(summary);
  if (!summary.enabled && empty)
    return (
      <Flex direction="column" alignItems="stretch" gap={6} minWidth={0}>
        <EmptyStateLayout
          hasRadius
          shadow="tableShadow"
          content={t(
            'settings.agentic.analytics.off',
            'Analytics is off. Turn on agentic.analytics in config/plugins.js to count agent and feed requests, clicks and conversions per day. No IP address, user agent or user id is stored.'
          )}
          action={
            <LinkButton
              href={FEATURE_GUIDES.analytics}
              isExternal
              variant="secondary"
              endIcon={<ExternalLink aria-hidden />}
            >
              {t('settings.agentic.guide', 'Read the guide')}
            </LinkButton>
          }
        />
        <SectionCard title={t('settings.agentic.analytics.turnOn', 'Turn analytics on')}>
          <CodeSnippet
            code={FEATURE_SNIPPETS.analytics}
            label={t('settings.agentic.snippet', 'Example for config/plugins.js')}
            testId="mex-analytics-snippet"
          />
        </SectionCard>
      </Flex>
    );

  const totals = totalsOf(summary);
  const series = dailySeries(summary);
  const max = Math.max(0, ...series.map((entry) => entry.requests));
  const busiest = series.find((entry) => entry.requests === max && max > 0);
  const crawlers = crawlerRows(summary);
  const offers = targetRows(summary.offers);
  const campaigns = targetRows(summary.campaigns);
  const loading = result.status === 'loading';

  return (
    <Flex
      direction="column"
      alignItems="stretch"
      gap={6}
      minWidth={0}
      aria-busy={loading}
      data-testid="mex-analytics"
    >
      <SectionCard
        title={t('settings.agentic.analytics.totals', 'Totals')}
        subtitle={t(
          'settings.agentic.analytics.range',
          'UTC days from {from} to {to}. Counts are kept for {retention, plural, one {# day} other {# days}}.',
          { from: day(summary.from), to: day(summary.to), retention: summary.retentionDays }
        )}
      >
        {!summary.enabled ? (
          <Typography variant="omega" textColor="neutral800">
            {t(
              'settings.agentic.analytics.offWithData',
              'Analytics is off now. These are the counts kept from before; nothing new is counted.'
            )}
          </Typography>
        ) : null}
        <Flex gap={4} wrap="wrap" alignItems="flex-end">
          {period}
          {loading ? (
            <Loader small>{t('settings.agentic.analytics.loading', 'Loading the analytics')}</Loader>
          ) : null}
        </Flex>
        <Flex gap={4} wrap="wrap" alignItems="stretch">
          <Tile
            testId="mex-analytics-agent"
            label={t('settings.agentic.analytics.agent', 'Agent format requests')}
            value={number(totals.agent)}
          />
          <Tile
            testId="mex-analytics-markdown"
            label={t('settings.agentic.analytics.markdown', 'Markdown requests')}
            value={number(totals.markdown)}
          />
          <Tile
            testId="mex-analytics-feeds"
            label={t('settings.agentic.analytics.feeds', 'Manifest and feed requests')}
            value={number(totals.manifest + totals.feeds)}
          />
          <Tile
            testId="mex-analytics-clicks"
            label={t('settings.agentic.analytics.clicks', 'Clicks')}
            value={number(totals.clicks)}
          />
          <Tile
            testId="mex-analytics-conversions"
            label={t('settings.agentic.analytics.conversions', 'Conversions and payments')}
            value={number(totals.conversions)}
          />
        </Flex>
        {empty ? (
          <Typography variant="omega" textColor="neutral600">
            {t('settings.agentic.analytics.empty', 'Nothing was counted in this period yet.')}
          </Typography>
        ) : null}
      </SectionCard>

      {!empty ? (
        <SectionCard
          title={t('settings.agentic.analytics.daily', 'Requests per day')}
          subtitle={t(
            'settings.agentic.analytics.daily.subtitle',
            'Agent, Markdown, manifest and feed requests. A request is not a reader and not a purchase.'
          )}
        >
          <Bars
            role="img"
            aria-label={
              busiest
                ? t(
                    'settings.agentic.analytics.chart',
                    'Bar chart of requests per day. Highest: {count, number} on {date}.',
                    { count: max, date: day(busiest.date) }
                  )
                : t('settings.agentic.analytics.chartEmpty', 'Bar chart of requests per day: none.')
            }
            data-testid="mex-analytics-chart"
          >
            {series.map((entry) => (
              <Bar key={entry.date} $share={max ? entry.requests / max : 0} />
            ))}
          </Bars>
          <Flex justifyContent="space-between" gap={2}>
            <Typography variant="pi" textColor="neutral600">
              {day(summary.from)}
            </Typography>
            <Typography variant="pi" textColor="neutral600">
              {day(summary.to)}
            </Typography>
          </Flex>
          <CollapsibleDetails
            value="mex-analytics-days"
            title={t('settings.agentic.analytics.dayTable', 'Numbers per day')}
          >
            <NumberTable
              testId="mex-analytics-days"
              columns={[
                t('settings.agentic.analytics.col.date', 'Day (UTC)'),
                t('settings.agentic.analytics.col.requests', 'Requests'),
                t('settings.agentic.analytics.col.clicks', 'Clicks'),
                t('settings.agentic.analytics.col.conversions', 'Conversions'),
              ]}
              rows={[...series].reverse().map((entry) => ({
                key: entry.date,
                cells: [
                  day(entry.date),
                  number(entry.requests),
                  number(entry.clicks),
                  number(entry.conversions),
                ],
              }))}
            />
          </CollapsibleDetails>
        </SectionCard>
      ) : null}

      {!empty ? (
        <SectionCard
          title={t('settings.agentic.analytics.crawlers', 'Crawlers')}
          subtitle={t(
            'settings.agentic.analytics.crawlers.subtitle',
            'Indicative only: a user agent can be faked. API requests are counted by Strapi; page views only when your front end reports them.'
          )}
        >
          {crawlers.length ? (
            <NumberTable
              testId="mex-analytics-crawlers"
              columns={[
                t('settings.agentic.analytics.col.crawler', 'Crawler'),
                t('settings.agentic.analytics.col.apiRequests', 'API requests'),
                t('settings.agentic.analytics.col.visits', 'Reported page views'),
              ]}
              rows={crawlers.map((row) => ({
                key: row.name,
                cells: [row.name, number(row.requests), number(row.visits)],
              }))}
            />
          ) : (
            <Typography variant="omega" textColor="neutral600">
              {t('settings.agentic.analytics.noCrawlers', 'No known crawler was counted in this period.')}
            </Typography>
          )}
        </SectionCard>
      ) : null}

      {!empty ? (
        <SectionCard
          title={t('settings.agentic.analytics.offers', 'Offers and campaigns')}
          subtitle={t(
            'settings.agentic.analytics.offers.subtitle',
            'Clicks come from the click beacon; conversions and payments from your server.'
          )}
        >
          {offers.length || campaigns.length ? (
            <Flex direction="column" alignItems="stretch" gap={4} minWidth={0}>
              {offers.length ? (
                <NumberTable
                  testId="mex-analytics-offers"
                  columns={[
                    t('settings.agentic.analytics.col.offer', 'Offer'),
                    t('settings.agentic.analytics.col.clicks', 'Clicks'),
                    t('settings.agentic.analytics.col.conversions', 'Conversions'),
                    t('settings.agentic.analytics.col.payments', 'Payments'),
                  ]}
                  rows={offers.map((row) => ({
                    key: row.id,
                    cells: [row.id, number(row.clicks), number(row.conversions), number(row.payments)],
                  }))}
                />
              ) : null}
              {campaigns.length ? (
                <NumberTable
                  testId="mex-analytics-campaigns"
                  columns={[
                    t('settings.agentic.analytics.col.campaign', 'Campaign'),
                    t('settings.agentic.analytics.col.clicks', 'Clicks'),
                    t('settings.agentic.analytics.col.conversions', 'Conversions'),
                    t('settings.agentic.analytics.col.payments', 'Payments'),
                  ]}
                  rows={campaigns.map((row) => ({
                    key: row.id,
                    cells: [row.id, number(row.clicks), number(row.conversions), number(row.payments)],
                  }))}
                />
              ) : null}
            </Flex>
          ) : (
            <Typography variant="omega" textColor="neutral600">
              {t('settings.agentic.analytics.noOffers', 'No offer or campaign was clicked in this period.')}
            </Typography>
          )}
        </SectionCard>
      ) : null}
    </Flex>
  );
};

export default AnalyticsTab;
