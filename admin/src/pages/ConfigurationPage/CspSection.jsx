import { useRef, useState } from 'react';
import { Alert, Box, IconButton, Typography } from '@strapi/design-system';
import { Duplicate } from '@strapi/icons';
import { useClipboard, useNotification } from '@strapi/strapi/admin';
import {
  useT,
  SectionCard,
  PropertyList,
  CollapsibleDetails,
  CodeBlock,
  selectText,
} from '../../components/ui';

/**
 * Notice for admin CSP sources the editor preview misses (embeds, external
 * images). The plugin never changes the CSP; the owner copies the snippet into
 * config/middlewares.js. Renders nothing when nothing is blocked.
 * @param {{ csp?: { active: boolean, frameSrcMissing: string[], imgSrcMissing: boolean, snippet: string } }} props - environment.csp from GET /settings.
 * @returns {JSX.Element|null} Section.
 */
export const CspSection = ({ csp }) => {
  const t = useT();
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();
  const codeRef = useRef(null);
  const [alertOpen, setAlertOpen] = useState(true);
  // 2.12.3: the long snippet is collapsed; a failed copy opens it so the text can be selected.
  const [snippetOpen, setSnippetOpen] = useState(false);

  const frameMissing = (csp && Array.isArray(csp.frameSrcMissing) && csp.frameSrcMissing) || [];
  const imgMissing = Boolean(csp && csp.imgSrcMissing);
  if (!csp || !csp.active || !csp.snippet || (!frameMissing.length && !imgMissing)) return null;

  const onCopy = async () => {
    const ok = await copy(csp.snippet);
    if (ok) {
      toggleNotification({
        type: 'success',
        message: t('settings.csp.copied', 'Snippet copied to the clipboard.'),
      });
    } else {
      setSnippetOpen(true);
      // The code block mounts with the opened item; select it on the next frame.
      window.requestAnimationFrame(() => selectText(codeRef.current));
      toggleNotification({
        type: 'warning',
        message: t(
          'settings.csp.copyFailed',
          'The browser did not allow copying. The snippet is selected; copy it with Ctrl+C or Cmd+C.'
        ),
      });
    }
  };

  const allowed = t('settings.csp.allowed', 'Allowed');
  const codeLabel = t('settings.csp.codeLabel', 'Snippet for config/middlewares.js');

  return (
    <SectionCard
      title={t('settings.csp.title', 'Content Security Policy')}
      subtitle={t(
        'settings.csp.subtitle',
        'The admin Content Security Policy is set in config/middlewares.js. The plugin never changes it.'
      )}
    >
      {alertOpen ? (
        <Alert
          variant="warning"
          closeLabel={t('settings.close', 'Close')}
          onClose={() => setAlertOpen(false)}
          title={t('settings.csp.alertTitle', 'Some editor previews are blocked')}
        >
          {t(
            'settings.csp.alertBody',
            'Your Content Security Policy blocks content the editor shows. Stored content is not affected; editors see a placeholder instead. To allow it, add the sources below to the strapi::security middleware and restart Strapi.'
          )}
        </Alert>
      ) : null}
      <PropertyList
        items={[
          {
            key: 'frame',
            label: t('settings.csp.frames', 'Embeds (frame-src)'),
            value: frameMissing.length
              ? t('settings.csp.framesBlocked', 'Blocked: {sources}', { sources: frameMissing.join(', ') })
              : allowed,
          },
          {
            key: 'img',
            label: t('settings.csp.images', 'External images (img-src)'),
            value: imgMissing
              ? t(
                  'settings.csp.imagesBlocked',
                  'Blocked: images from other hosts (for example link previews)'
                )
              : allowed,
            hint: imgMissing
              ? t(
                  'settings.csp.imagesHint',
                  'The snippet adds https:. You can list your image hosts instead.'
                )
              : undefined,
          },
        ]}
      />
      <CollapsibleDetails
        value="csp-snippet"
        title={codeLabel}
        open={snippetOpen}
        onOpenChange={setSnippetOpen}
        actions={
          <IconButton label={t('settings.csp.copy', 'Copy the snippet')} variant="tertiary" onClick={onCopy}>
            <Duplicate />
          </IconButton>
        }
      >
        <Box minWidth={0}>
          <CodeBlock ref={codeRef} tabIndex={0} aria-label={codeLabel}>
            <code>{csp.snippet}</code>
          </CodeBlock>
        </Box>
        <Typography variant="pi" textColor="neutral600">
          {t(
            'settings.csp.mergeHint',
            'Keep your other directives (for example the hosts of your upload provider) and restart Strapi after the change.'
          )}
        </Typography>
      </CollapsibleDetails>
    </SectionCard>
  );
};

export default CspSection;
