import { useId, useState } from 'react';
import { Box, Field, Flex, LinkButton, Radio, TextInput, Textarea, Typography } from '@strapi/design-system';
import { ExternalLink } from '@strapi/icons';
import { CodeSnippet, CollapsibleDetails, SectionCard, useT } from '../../components/ui';
import { ROBOTS_AGENTS, ROBOTS_AGENTS_CHECKED, buildRobotsTxt } from '../../../../shared/agentic/robots.mjs';
import { actionUrlProblem } from '../../../../shared/agentic/urls.mjs';
import { FEATURE_GUIDES } from './features.mjs';

/** Most paths of the "More options" list (the builder keeps up to 100). */
const MAX_PATHS = 100;

/**
 * Lines of a path list that are not robots.txt paths (`/` first, no space, `#` or control
 * character), the rule `buildRobotsTxt` applies.
 * @param {string} text - One path per line.
 * @returns {string[]} Invalid lines.
 */
export const invalidPaths = (text) =>
  String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter(
      (line) =>
        !line.startsWith('/') ||
        line.length > 2048 ||
        [...line].some((char) => {
          const code = char.charCodeAt(0);
          return code < 33 || code === 127 || char === '#';
        })
    );

/**
 * Message of a sitemap URL problem (`actionUrlProblem`).
 * @param {Function} t - Translate.
 * @param {string|null} problem - Problem code.
 * @returns {string|undefined} Message.
 */
const sitemapError = (t, problem) => {
  if (!problem || problem === 'empty') return undefined;
  if (problem === 'relative_without_base')
    return t(
      'settings.agentic.robots.sitemap.relative',
      'Enter the full URL (https://...). A path alone needs agentic.publicUrl.'
    );
  if (problem === 'protocol') return t('settings.agentic.robots.sitemap.protocol', 'Use an https URL.');
  return t('settings.agentic.robots.sitemap.invalid', 'Enter a valid https URL.');
};

/**
 * One allow/block choice.
 * @param {{ t: Function, label: string, hint: string, value: string, onChange: (value: string) => void, recommended: 'allow'|'disallow', testId: string }} props - Props.
 * @returns {JSX.Element} Radio group.
 */
const Choice = ({ t, label, hint, value, onChange, recommended, testId }) => {
  const id = `mex-robots-${useId().replace(/:/g, '')}`;
  const recommendedText = t('settings.agentic.robots.recommended', '(recommended)');
  return (
    <Flex direction="column" alignItems="stretch" gap={2} minWidth={0}>
      <Typography variant="pi" fontWeight="bold" textColor="neutral800" id={`${id}-label`}>
        {label}
      </Typography>
      <Typography variant="pi" textColor="neutral600" id={`${id}-hint`}>
        {hint}
      </Typography>
      <Radio.Group
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-hint`}
        value={value}
        onValueChange={onChange}
        data-testid={testId}
      >
        <Radio.Item value="allow">
          {t('settings.agentic.robots.allow', 'Allow')}
          {recommended === 'allow' ? ` ${recommendedText}` : ''}
        </Radio.Item>
        <Radio.Item value="disallow">
          {t('settings.agentic.robots.block', 'Block')}
          {recommended === 'disallow' ? ` ${recommendedText}` : ''}
        </Radio.Item>
      </Radio.Group>
    </Flex>
  );
};

/**
 * robots.txt helper (2.26): builds a `robots.txt` for the public site with `buildRobotsTxt`
 * (search agents and user-requested fetches, training crawlers, sitemap, closed paths) to copy.
 * Nothing is saved or written to the site.
 * @param {{ publicUrl?: string, allowHttpLocalhost?: boolean }} props - `agentic.publicUrl` (cleaned)
 *   and the development switch, when the status could be read; a sitemap path needs the URL.
 * @returns {JSX.Element} Tab content.
 */
export const RobotsTab = ({ publicUrl = '', allowHttpLocalhost = false }) => {
  const t = useT();
  const [search, setSearch] = useState('allow');
  const [training, setTraining] = useState('disallow');
  const [sitemap, setSitemap] = useState('');
  const [paths, setPaths] = useState('');
  const urlOptions = { baseUrl: publicUrl || undefined, allowHttpLocalhost };
  const sitemapProblem = sitemap.trim() ? actionUrlProblem(sitemap.trim(), urlOptions) : null;
  const badPaths = invalidPaths(paths);
  const pathList = paths
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, MAX_PATHS);
  const output = buildRobotsTxt({
    search,
    training,
    sitemaps: sitemap.trim() && !sitemapProblem ? [sitemap.trim()] : [],
    disallow: pathList,
    baseUrl: publicUrl || undefined,
    allowHttpLocalhost,
  });

  return (
    <Flex direction="column" alignItems="stretch" gap={6} minWidth={0}>
      <SectionCard
        title={t('settings.agentic.robots.title', 'robots.txt helper')}
        subtitle={t(
          'settings.agentic.robots.subtitle',
          'Choose which crawlers may read your public site and copy the result into your front end. Nothing is saved or written to your site.'
        )}
      >
        <Flex direction="column" alignItems="stretch" gap={5} minWidth={0}>
          <Choice
            t={t}
            testId="mex-robots-search"
            label={t('settings.agentic.robots.search', 'AI search and pages people ask assistants for')}
            hint={t(
              'settings.agentic.robots.search.hint',
              'ChatGPT, Claude and Perplexity search. Block it and assistants cannot find or cite your pages.'
            )}
            value={search}
            onChange={setSearch}
            recommended="allow"
          />
          <Choice
            t={t}
            testId="mex-robots-training"
            label={t('settings.agentic.robots.training', 'AI training crawlers')}
            hint={t(
              'settings.agentic.robots.training.hint',
              'Crawlers that collect pages to train AI models. Blocking them does not affect search engines.'
            )}
            value={training}
            onChange={setTraining}
            recommended="disallow"
          />
          <Box minWidth={0} maxWidth="64rem">
            <Field.Root
              name="mex-robots-sitemap"
              hint={t(
                'settings.agentic.robots.sitemap.hint',
                'Optional. For example https://www.example.com/sitemap.xml.'
              )}
              error={sitemapError(t, sitemapProblem)}
            >
              <Field.Label>{t('settings.agentic.robots.sitemap', 'Sitemap URL')}</Field.Label>
              <TextInput
                type="url"
                value={sitemap}
                placeholder="https://"
                onChange={(event) => setSitemap(event.target.value)}
                data-testid="mex-robots-sitemap"
              />
              <Field.Hint />
              <Field.Error />
            </Field.Root>
          </Box>
          <CollapsibleDetails
            value="mex-robots-more"
            title={t('settings.agentic.robots.more', 'More options')}
          >
            <Field.Root
              name="mex-robots-paths"
              hint={t(
                'settings.agentic.robots.paths.hint',
                'One path per line, starting with /, for example /preview/. These stay closed for every crawler.'
              )}
              error={
                badPaths.length
                  ? t('settings.agentic.robots.paths.invalid', 'Not a path, left out: {paths}', {
                      paths: badPaths.slice(0, 5).join(', '),
                    })
                  : undefined
              }
            >
              <Field.Label>{t('settings.agentic.robots.paths', 'Paths no crawler may read')}</Field.Label>
              <Textarea
                value={paths}
                onChange={(event) => setPaths(event.target.value)}
                data-testid="mex-robots-paths"
              />
              <Field.Hint />
              <Field.Error />
            </Field.Root>
          </CollapsibleDetails>
        </Flex>
      </SectionCard>
      <SectionCard
        title={t('settings.agentic.robots.result', 'Your robots.txt')}
        subtitle={t(
          'settings.agentic.robots.result.subtitle',
          'Serve it at /robots.txt of your public site. Strapi does not serve it.'
        )}
      >
        <CodeSnippet code={output} label="robots.txt" testId="mex-robots-output" />
        <CollapsibleDetails
          value="mex-robots-agents"
          title={t('settings.agentic.robots.agents', 'Which crawlers are in each group')}
        >
          <Typography variant="pi" textColor="neutral600">
            {t(
              'settings.agentic.robots.agents.checked',
              'User agents from the operators’ documentation, checked on {date}.',
              { date: ROBOTS_AGENTS_CHECKED }
            )}
          </Typography>
          <Typography variant="omega" textColor="neutral800">
            {t('settings.agentic.robots.agents.search', 'Search and user requests: {agents}', {
              agents: ROBOTS_AGENTS.search.map((agent) => `${agent.token} (${agent.operator})`).join(', '),
            })}
          </Typography>
          <Typography variant="omega" textColor="neutral800">
            {t('settings.agentic.robots.agents.training', 'Training: {agents}', {
              agents: ROBOTS_AGENTS.training.map((agent) => `${agent.token} (${agent.operator})`).join(', '),
            })}
          </Typography>
          <Flex>
            <LinkButton
              href={FEATURE_GUIDES.robots}
              isExternal
              variant="tertiary"
              size="S"
              endIcon={<ExternalLink aria-hidden />}
            >
              {t('settings.agentic.guide', 'Read the guide')}
            </LinkButton>
          </Flex>
        </CollapsibleDetails>
      </SectionCard>
    </Flex>
  );
};

export default RobotsTab;
