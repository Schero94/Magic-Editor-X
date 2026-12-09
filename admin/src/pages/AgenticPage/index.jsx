import { useState } from 'react';
import { Box, Button, Tabs } from '@strapi/design-system';
import { Page, useRBAC } from '@strapi/strapi/admin';
import { PERMISSIONS } from '../../permissions';
import { PageShell, useT } from '../../components/ui';
import { API } from '../../utils/api';
import { ProjectFooter } from '../ConfigurationPage/ProjectFooter';
import { PAGE_HEADING } from '../focusTargets.mjs';
import { useFocusRestore } from '../useFocusRestore';
import { useAdminGet } from './useAdminGet';
import { OverviewTab } from './OverviewTab';
import { AnalyticsTab } from './AnalyticsTab';
import { RobotsTab } from './RobotsTab';

/**
 * Settings -> Magic Editor X -> AI & Agentic Web (2.26).
 *
 * Three tabs, each shown only with its permission:
 * - Overview (`settings.read`): the state of every agentic feature, what is missing, the
 *   `config/plugins.js` snippet that turns it on and its guide. The options stay config-only, so
 *   the page saves nothing (no Save button, nothing to lose when leaving).
 * - Analytics (`analytics.read`): aggregate counters (`GET /agentic/analytics`).
 * - robots.txt (`settings.read`): a generator to copy; nothing is written to the site.
 * @returns {JSX.Element} Page.
 */
const AgenticPage = () => {
  const t = useT();
  const settings = useRBAC(PERMISSIONS.settingsRead);
  const analytics = useRBAC(PERMISSIONS.analyticsRead);
  const canSettings = Boolean(settings.allowedActions.canRead);
  const canAnalytics = Boolean(analytics.allowedActions.canRead);
  const status = useAdminGet(API.agenticStatus, { enabled: !settings.isLoading && canSettings });
  const [tab, setTab] = useState(null);
  const requestFocus = useFocusRestore();
  const title = t('settings.agentic.title', 'AI & Agentic Web');

  if (
    settings.isLoading ||
    analytics.isLoading ||
    (canSettings && status.status === 'loading' && !status.data)
  )
    return (
      <>
        <Page.Title>{title}</Page.Title>
        <Page.Loading />
      </>
    );
  if (!canSettings && !canAnalytics)
    return (
      <>
        <Page.Title>{title}</Page.Title>
        <Page.NoPermissions />
      </>
    );
  if (canSettings && status.status === 'error')
    return (
      <>
        <Page.Title>{title}</Page.Title>
        <Page.Error
          content={t('settings.agentic.loadError', 'The status of the agentic features could not be loaded.')}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                status.reload();
                requestFocus([PAGE_HEADING]);
              }}
            >
              {t('settings.retry', 'Try again')}
            </Button>
          }
        />
      </>
    );

  const tabs = [
    canSettings ? 'overview' : null,
    canAnalytics ? 'analytics' : null,
    canSettings ? 'robots' : null,
  ].filter(Boolean);
  const current = tabs.includes(tab) ? tab : tabs[0];
  const data = status.data;

  return (
    <PageShell
      title={title}
      subtitle={t(
        'settings.agentic.subtitle',
        'How AI agents and search engines can read your content. The options live in config/plugins.js; this page shows their state and helps you set them up.'
      )}
    >
      <Tabs.Root value={current} onValueChange={setTab} variant="simple">
        <Tabs.List aria-label={t('settings.agentic.tabs', 'AI & Agentic Web views')}>
          {canSettings ? (
            <Tabs.Trigger value="overview">{t('settings.agentic.tab.overview', 'Overview')}</Tabs.Trigger>
          ) : null}
          {canAnalytics ? (
            <Tabs.Trigger value="analytics">{t('settings.agentic.tab.analytics', 'Analytics')}</Tabs.Trigger>
          ) : null}
          {canSettings ? (
            <Tabs.Trigger value="robots">{t('settings.agentic.tab.robots', 'robots.txt')}</Tabs.Trigger>
          ) : null}
        </Tabs.List>
        {canSettings && data ? (
          <Tabs.Content value="overview">
            <Box paddingTop={6}>
              <OverviewTab status={data} />
            </Box>
          </Tabs.Content>
        ) : null}
        {canAnalytics ? (
          <Tabs.Content value="analytics">
            <Box paddingTop={6}>{current === 'analytics' ? <AnalyticsTab /> : null}</Box>
          </Tabs.Content>
        ) : null}
        {canSettings ? (
          <Tabs.Content value="robots">
            <Box paddingTop={6}>
              <RobotsTab
                publicUrl={data ? data.agentic.publicUrl : ''}
                allowHttpLocalhost={Boolean(data && data.agentic.allowHttpLocalhost)}
              />
            </Box>
          </Tabs.Content>
        ) : null}
      </Tabs.Root>
      <ProjectFooter />
    </PageShell>
  );
};

export { AgenticPage };
export default AgenticPage;
