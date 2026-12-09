import { useId, useRef } from 'react';
import { Button, Flex, Typography } from '@strapi/design-system';
import { Duplicate } from '@strapi/icons';
import { useClipboard, useNotification } from '@strapi/strapi/admin';
import styled from 'styled-components';
import { useT } from './useT';

/**
 * Scrollable, keyboard-focusable code block. Colours and sizes come from the
 * theme so it follows light and dark mode; long lines scroll inside the block
 * instead of widening the page. `$maxHeight` (a theme space index) bounds tall
 * output, `$wrap` wraps long lines (plain text).
 */
export const CodeBlock = styled.pre`
  margin: 0;
  max-width: 100%;
  max-height: ${({ theme, $maxHeight }) => ($maxHeight ? `calc(${theme.spaces[10]} * ${$maxHeight})` : 'none')};
  overflow: auto;
  padding: ${({ theme }) => theme.spaces[4]};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral100};
  color: ${({ theme }) => theme.colors.neutral800};
  font-family: 'SF Mono', SFMono-Regular, ui-monospace, Menlo, Consolas, monospace;
  font-size: ${({ theme }) => theme.fontSizes[1]};
  line-height: 1.6;
  white-space: ${({ $wrap }) => ($wrap ? 'pre-wrap' : 'pre')};
  overflow-wrap: ${({ $wrap }) => ($wrap ? 'anywhere' : 'normal')};

  &:focus-visible {
    outline: 2px solid ${({ theme }) => theme.colors.primary600};
    outline-offset: 2px;
  }
`;

/**
 * Selects the text of an element so it can be copied by hand.
 * @param {HTMLElement|null} node - Element.
 * @returns {void}
 */
export const selectText = (node) => {
  if (!node || typeof window.getSelection !== 'function') return;
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  node.focus();
};

/**
 * A labelled code block with a Copy button (2.26). A copy the browser refuses selects the text
 * instead, so it can be copied with the keyboard; a notice says which of the two happened.
 * @param {object} props - Props.
 * @param {string} props.code - Text to show and copy.
 * @param {string} props.label - Visible label (names the block and the button).
 * @param {string} [props.testId] - `data-testid` of the code block.
 * @param {number} [props.maxHeight] - Highest height in `theme.spaces[10]` steps (scrolls beyond).
 * @param {boolean} [props.wrap] - Wrap long lines.
 * @returns {JSX.Element} Snippet.
 */
export const CodeSnippet = ({ code, label, testId, maxHeight, wrap }) => {
  const t = useT();
  const { copy } = useClipboard();
  const { toggleNotification } = useNotification();
  const ref = useRef(null);
  const labelId = `mex-snippet-${useId().replace(/:/g, '')}`;

  const onCopy = async () => {
    const ok = await copy(code);
    if (ok) {
      toggleNotification({
        type: 'success',
        message: t('settings.snippet.copied', 'Copied to the clipboard.'),
      });
      return;
    }
    selectText(ref.current);
    toggleNotification({
      type: 'warning',
      message: t(
        'settings.snippet.copyFailed',
        'The browser did not allow copying. The text is selected; copy it with Ctrl+C or Cmd+C.'
      ),
    });
  };

  return (
    <Flex direction="column" alignItems="stretch" gap={2} minWidth={0}>
      <Flex justifyContent="space-between" alignItems="center" gap={2} wrap="wrap">
        <Typography variant="pi" fontWeight="bold" textColor="neutral800" id={labelId}>
          {label}
        </Typography>
        <Button
          variant="tertiary"
          size="S"
          startIcon={<Duplicate />}
          onClick={onCopy}
          aria-label={t('settings.snippet.copyNamed', 'Copy: {name}', { name: label })}
        >
          {t('settings.snippet.copy', 'Copy')}
        </Button>
      </Flex>
      <CodeBlock
        ref={ref}
        tabIndex={0}
        aria-labelledby={labelId}
        data-testid={testId}
        $maxHeight={maxHeight}
        $wrap={wrap}
      >
        <code>{code}</code>
      </CodeBlock>
    </Flex>
  );
};

export default CodeSnippet;
