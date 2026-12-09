import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Box, Button, Flex, Loader, Modal, Tabs, Typography } from '@strapi/design-system';
import { unstable_useContentManagerContext as useContentManagerContext } from '@strapi/strapi/admin';
import { API } from '../../utils/api';
import { CodeSnippet } from '../ui/CodeSnippet';
import { TouchModalContent } from '../ui/touch';

/**
 * "Agent preview" (2.26, More tools > View): what an anonymous reader without access, a search
 * engine or an AI agent gets from this field, as HTML, Markdown, plain text and (agentic output
 * on) the Magic Agentic Web JSON. The server renders the editor's current content, unsaved
 * changes included (`POST /agentic/preview`): the paywall cuts it as it would for a reader
 * without access, and links to other entries stay unresolved, so the preview never shows more
 * than such a reader can get. Nothing is saved or sent anywhere else.
 */

/** Plain form values the outputs may name (title, description, slug, dates), bounded. */
const ATTRIBUTE_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/;

/**
 * The plain string values of the Content Manager form (entry title, summary, slug, dates).
 * @param {object|null} values - Form values.
 * @returns {Record<string, string>} Attributes.
 */
export const formAttributes = (values) => {
  const out = {};
  if (!values || typeof values !== 'object') return out;
  for (const [key, value] of Object.entries(values)) {
    if (Object.keys(out).length >= 200) break;
    if (ATTRIBUTE_KEY.test(key) && typeof value === 'string' && value.length <= 2000) out[key] = value;
  }
  return out;
};

/** Tabs in order; `agent` only while the agentic output is on. */
const FORMATS = [
  { id: 'html', label: ['editor.agentView.tab.html', 'HTML'] },
  { id: 'markdown', label: ['editor.agentView.tab.markdown', 'Markdown'] },
  { id: 'text', label: ['editor.agentView.tab.text', 'Text'] },
  { id: 'agent', label: ['editor.agentView.tab.agent', 'MAW JSON'] },
];

/**
 * @param {object} props - Props.
 * @param {Function} props.t - Translator.
 * @param {() => Promise<{ value: object|null }>} props.readContent - The editor's current content.
 * @param {Function} props.post - Admin fetch client `post` (stable between renders).
 * @param {{ uid: string, documentId?: string|null, locale?: string|null }} props.target - Entry.
 * @param {string} props.field - Field path.
 * @param {() => void} props.onClose - Closes the dialog.
 * @returns {JSX.Element} Dialog.
 */
export const AgentPreviewDialog = ({ t, readContent, post, target, field, onClose }) => {
  const context = useContentManagerContext();
  const values = context && context.form ? context.form.values : null;
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  });
  const [state, setState] = useState({ status: 'loading', data: null });
  const [tab, setTab] = useState('html');
  const [attempt, setAttempt] = useState(0);
  const errorRef = useRef(null);

  const load = useCallback(
    /**
     * Reads the editor and renders it on the server. Nothing is sent once the dialog is gone (or
     * StrictMode's first mount was cleaned up): `isActive` is checked after reading the editor.
     * @param {() => boolean} isActive - Whether the effect that started the load still runs.
     * @returns {Promise<object|null>} Preview, `{ empty: true }`, or null when cancelled.
     */
    async (isActive) => {
      const { value } = await readContent();
      if (!isActive()) return null;
      if (!value || !Array.isArray(value.blocks) || !value.blocks.length) return { empty: true };
      const response = await post(API.agenticPreview, {
        uid: target.uid,
        field,
        ...(target.documentId ? { documentId: target.documentId } : {}),
        ...(target.locale ? { locale: target.locale } : {}),
        value,
        attributes: formAttributes(valuesRef.current),
      });
      return response.data.data;
    },
    [readContent, post, target.uid, target.documentId, target.locale, field]
  );

  useEffect(() => {
    let active = true;
    load(() => active)
      .then((data) => {
        if (active && data) setState({ status: data.empty ? 'empty' : 'ready', data });
      })
      .catch(() => {
        if (active) setState({ status: 'error', data: null });
      });
    return () => {
      active = false;
    };
  }, [load, attempt]);

  useEffect(() => {
    if (state.status === 'error' && errorRef.current) errorRef.current.focus();
  }, [state.status]);

  const data = state.status === 'ready' ? state.data : null;
  const formats = data ? FORMATS.filter((format) => format.id in data.formats) : [];
  const current = formats.some((format) => format.id === tab) ? tab : 'html';
  const outputOf = (id) => {
    const output = data.formats[id];
    if (output === null || output === undefined) return '';
    return typeof output === 'string' ? output : JSON.stringify(output, null, 2);
  };

  return (
    <Modal.Root
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <TouchModalContent aria-describedby={undefined}>
        <Modal.Header closeLabel={t('editor.agentView.close', 'Close')}>
          <Modal.Title>{t('editor.agentView.title', 'Agent preview')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <Flex direction="column" alignItems="stretch" gap={4} minWidth={0}>
            <Flex gap={2} wrap="wrap" alignItems="center">
              <Badge backgroundColor="neutral150" textColor="neutral700" data-testid="mex-agent-view-label">
                {t('editor.agentView.badge', 'Anonymous reader view')}
              </Badge>
              {data && data.gated ? (
                <Badge backgroundColor="warning100" textColor="neutral800" data-testid="mex-agent-view-gated">
                  {t('editor.agentView.gatedBadge', 'Paywall applied')}
                </Badge>
              ) : null}
            </Flex>
            <Typography variant="omega" textColor="neutral800">
              {t(
                'editor.agentView.intro',
                'What readers without access, search engines and AI agents get from this field, including changes that are not saved yet.'
              )}
            </Typography>
            {state.status === 'loading' ? (
              <Flex justifyContent="center" padding={6}>
                <Loader small>{t('editor.agentView.loading', 'Loading the preview')}</Loader>
              </Flex>
            ) : null}
            {state.status === 'empty' ? (
              <Typography variant="omega" textColor="neutral600" data-testid="mex-agent-view-empty">
                {t('editor.agentView.empty', 'This field is empty.')}
              </Typography>
            ) : null}
            {state.status === 'error' ? (
              <Flex
                ref={errorRef}
                tabIndex={-1}
                direction="column"
                alignItems="flex-start"
                gap={3}
                data-testid="mex-agent-view-error"
              >
                <Typography variant="omega" fontWeight="bold" textColor="danger600">
                  {t('editor.agentView.errorTitle', 'The preview could not be loaded')}
                </Typography>
                <Typography variant="omega" textColor="neutral800">
                  {t(
                    'editor.agentView.error',
                    'Check your connection and try again. Your content in the editor is not affected.'
                  )}
                </Typography>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setState({ status: 'loading', data: null });
                    setAttempt((value) => value + 1);
                  }}
                >
                  {t('editor.agentView.retry', 'Try again')}
                </Button>
              </Flex>
            ) : null}
            {data ? (
              <>
                {data.gated ? (
                  <Typography variant="pi" textColor="neutral600" data-testid="mex-agent-view-gated-hint">
                    {t(
                      'editor.agentView.gated',
                      'The paywall cuts this field: everything after the free preview is left out, as for a reader without access.'
                    )}
                  </Typography>
                ) : null}
                <Tabs.Root value={current} onValueChange={setTab} variant="simple">
                  <Tabs.List aria-label={t('editor.agentView.tabs', 'Output formats')}>
                    {formats.map((format) => (
                      <Tabs.Trigger
                        key={format.id}
                        value={format.id}
                        data-testid={`mex-agent-view-tab-${format.id}`}
                      >
                        {t(format.label[0], format.label[1])}
                      </Tabs.Trigger>
                    ))}
                  </Tabs.List>
                  {formats.map((format) => (
                    <Tabs.Content key={format.id} value={format.id}>
                      <Box paddingTop={4}>
                        {format.id === 'agent' && data.fieldOptedOut ? (
                          <Typography
                            variant="omega"
                            textColor="neutral600"
                            data-testid="mex-agent-view-opted-out"
                          >
                            {t(
                              'editor.agentView.optedOut',
                              'This field is left out of the agent output (field option "Agent output" in the Content-Type Builder).'
                            )}
                          </Typography>
                        ) : (
                          <CodeSnippet
                            code={outputOf(format.id)}
                            label={t(format.label[0], format.label[1])}
                            testId={`mex-agent-view-output-${format.id}`}
                            maxHeight={6}
                            wrap={format.id === 'text' || format.id === 'markdown'}
                          />
                        )}
                      </Box>
                    </Tabs.Content>
                  ))}
                </Tabs.Root>
                <Typography variant="pi" textColor="neutral600">
                  {t(
                    'editor.agentView.references',
                    'Links to other entries and embedded entries are not resolved in this preview.'
                  )}
                </Typography>
              </>
            ) : null}
          </Flex>
        </Modal.Body>
        <Modal.Footer>
          <Modal.Close>
            <Button variant="tertiary">{t('editor.agentView.done', 'Close')}</Button>
          </Modal.Close>
        </Modal.Footer>
      </TouchModalContent>
    </Modal.Root>
  );
};

export default AgentPreviewDialog;
