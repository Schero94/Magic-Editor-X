import { css } from 'styled-components';
import { setOpacity } from '@strapi/design-system';
import { CODE_FONT } from '../code-font.mjs';
import { FOOTNOTE_BLOCK_CLASS } from '../footnote-blocks.mjs';

/**
 * Styles for the Editor.js core UI and every tool, scoped under `.mex-editor`.
 *
 * Only Strapi Design System theme tokens are used, so light and dark mode and
 * host theme overrides apply automatically. The admin root font size is
 * 62.5% (1rem = 10px), so sizes come from `theme.fontSizes`/`theme.spaces`.
 * Editor.js defines its own CSS custom properties for popovers; they are
 * re-pointed to theme values here.
 */

const c =
  (name) =>
  ({ theme }) =>
    theme.colors[name];
const s =
  (index) =>
  ({ theme }) =>
    theme.spaces[index];
const f =
  (index) =>
  ({ theme }) =>
    theme.fontSizes[index];
const radius = ({ theme }) => theme.borderRadius;

/** Half width (and height) of the select caret: a 12 x 6 px triangle like the DS CaretDown at 16 px. */
const SELECT_CARET = '0.6rem';

/**
 * DS CaretDown drawn as two half-square gradients in neutral500 on the inline
 * end of a native select (the 1px soft stop smooths the diagonal edge).
 */
const selectCaret = css`
  background-image:
    linear-gradient(45deg, transparent calc(50% - 0.5px), ${c('neutral500')} calc(50% + 0.5px)),
    linear-gradient(135deg, ${c('neutral500')} calc(50% - 0.5px), transparent calc(50% + 0.5px));
  background-position:
    right calc(${s(3)} + ${SELECT_CARET}) center,
    right ${s(3)} center;
  background-size: ${SELECT_CARET} ${SELECT_CARET};
  background-repeat: no-repeat;
`;

const ALERT_TONES = {
  primary: ['primary100', 'primary600', 'primary700'],
  secondary: ['secondary100', 'secondary600', 'secondary700'],
  info: ['secondary100', 'secondary600', 'secondary700'],
  success: ['success100', 'success600', 'success700'],
  warning: ['warning100', 'warning600', 'neutral800'],
  danger: ['danger100', 'danger600', 'danger700'],
  light: ['neutral100', 'neutral300', 'neutral800'],
  dark: ['neutral800', 'neutral800', 'neutral0'],
};

const alertTones = Object.entries(ALERT_TONES).map(
  ([type, [bg, border, text]]) => css`
    .mex-alert--${type} {
      background: ${c(bg)};
      border-inline-start-color: ${c(border)};
      color: ${c(text)};
    }
  `
);

export const editorStyles = css`
  .mex-editor {
    --selectionColor: ${c('primary100')};
    --inlineSelectionColor: ${c('primary200')};
    --bg-light: ${c('neutral100')};
    --grayText: ${c('neutral600')};
    --color-dark: ${c('neutral800')};
    --color-active-icon: ${c('primary600')};
    --color-gray-border: ${c('neutral200')};
    --color-line-gray: ${c('neutral150')};
    --content-width: 100%;
    color: ${c('neutral800')};
    font-size: ${f(2)};
    line-height: 1.6;

    .codex-editor {
      z-index: auto;
    }

    .codex-editor__redactor {
      padding-bottom: ${s(6)} !important;
    }

    /*
     * 2.12.1: blocks outside the viewport skip style, layout and paint work
     * (content-visibility: auto), so a menu, dialog or panel that makes the
     * browser recalculate the page styles costs the visible blocks only, not
     * thousands. The text stays in the accessibility tree and in find in page.
     * The block with the caret or an open tool, selected blocks and blocks with
     * footnotes (a counter numbers them across blocks, which style containment
     * would reset; editor/footnote-blocks.mjs marks them) are left out. 4rem is
     * the estimated height of a block that has not been shown yet; once shown,
     * the browser keeps its real height.
     *
     * contain-intrinsic-size is set on every block, also the excluded ones: the
     * browser keeps a block's last size only while the block has "auto" in it.
     * With "auto" on the unfocused blocks only, the block the caret left (a tall
     * table, for example) fell back to 4rem for one layout, the text below jumped
     * up under the pointer and a fast double or triple click hit another block
     * (the wrong paragraph was selected).
     */
    .codex-editor__redactor > .ce-block {
      contain-intrinsic-size: auto 4rem;
    }

    .codex-editor__redactor
      > .ce-block:not(:focus-within):not(.ce-block--selected):not(.${FOOTNOTE_BLOCK_CLASS}) {
      content-visibility: auto;
    }

    .ce-block__content,
    .ce-toolbar__content {
      max-width: none;
      margin-inline: 0;
    }

    .ce-block__content {
      padding-inline-start: ${s(1)};
      padding-inline-end: ${s(1)};
    }

    .ce-toolbar__content {
      margin-inline-start: 0;
    }

    .ce-toolbar__actions {
      inset-inline-start: 0;
      inset-inline-end: auto;
      padding-inline-end: 0;
      background: transparent;
    }

    .ce-toolbar__plus,
    .ce-toolbar__settings-btn {
      color: ${c('neutral600')};
      border-radius: ${radius};
      /* 2.7.8: Editor.js turns the handles into white floating buttons below 650 px (fixed light
         colours, 2.4:1 in dark mode). They use DS surface, border and size instead: 32 px touch
         targets on phones, 24 px from the DS small breakpoint up; 2.12.1: 44 px on touch screens
         (components/ui/touch.js, applied by the field frame). */
      width: 32px;
      height: 32px;
      background-color: ${c('neutral0')};
      border-color: ${c('neutral200')};
      box-shadow: none;

      ${({ theme }) => theme.breakpoints.small} {
        width: 24px;
        height: 24px;
      }

      &:hover {
        background: ${c('neutral150')};
        color: ${c('neutral800')};
      }

      /* 2.7.8: the handles are keyboard buttons (editor/toolbar-a11y.mjs). */
      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 1px;
        color: ${c('neutral800')};
      }
    }

    .ce-toolbar__settings-btn[draggable='true'] {
      cursor: grab;
    }

    /* 2.13: hold and drag the handle with a finger (editor/tools/drag-drop.js): no scroll, callout or
       text selection starts from it. */
    @media (pointer: coarse) {
      .ce-toolbar__settings-btn {
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
      }
    }

    .ce-block--selected .ce-block__content,
    ::selection {
      background: ${c('primary100')};
    }

    .ce-block--drop-target .ce-block__content::before {
      border-color: ${c('primary600')};
    }

    .ce-block.mex-dragging {
      opacity: 0.4;
    }

    .ce-block.mex-drop-before {
      box-shadow: inset 0 2px 0 ${c('primary600')};
    }

    .ce-block.mex-drop-after {
      box-shadow: inset 0 -2px 0 ${c('primary600')};
    }

    [contenteditable='true']:focus-visible {
      outline: none;
    }

    /* 2.7.8: every control inside a block shows a focus ring (tools may refine it below). */
    .ce-block
      :is(
        button,
        select,
        input[type='checkbox'],
        input[type='radio'],
        [role='switch'],
        [role='button'],
        a[href]
      ):focus-visible {
      outline: 2px solid ${c('primary600')};
      outline-offset: 2px;
    }

    [data-placeholder]:empty::before,
    .ce-paragraph[data-placeholder]:empty::before,
    .mex-tool__editable[data-placeholder]:empty::before {
      content: attr(data-placeholder);
      color: ${c('neutral600')};
      cursor: text;
    }

    .ce-paragraph,
    .cdx-block {
      padding: ${s(1)} 0;
    }

    .ce-header {
      color: ${c('neutral800')};
      font-weight: 600;
      line-height: 1.25;
      margin: ${s(2)} 0 ${s(1)};
      padding: ${s(1)} 0;
    }

    h1.ce-header {
      font-size: ${f(7)};
    }
    h2.ce-header {
      font-size: ${f(6)};
    }
    h3.ce-header {
      font-size: ${f(5)};
    }
    h4.ce-header {
      font-size: ${f(4)};
    }
    h5.ce-header {
      font-size: ${f(3)};
    }
    h6.ce-header {
      font-size: ${f(2)};
    }

    a {
      color: ${c('primary600')};
      text-decoration: underline;
    }

    mark.cdx-marker {
      background: ${c('warning200')};
      color: ${c('neutral800')};
      padding: 0 2px;
      border-radius: 2px;
    }

    code.inline-code {
      background: ${c('neutral150')};
      color: ${c('neutral800')};
      border-radius: ${radius};
      padding: 1px ${s(1)};
      font-family: ${CODE_FONT};
      font-size: 0.9em;
    }

    .cdx-tooltip {
      border-bottom: 1px dashed ${c('primary600')};
      cursor: help;
    }

    .cdx-input,
    .mex-tool__input,
    .mex-tool__select,
    .mex-inline-input {
      width: 100%;
      min-width: 0;
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      font-size: ${f(2)};
      padding: ${s(2)} ${s(3)};
      box-shadow: none;
      line-height: 1.43;

      &::placeholder {
        color: ${c('neutral600')};
      }

      &:focus,
      &:focus-visible {
        outline: none;
        border-color: ${c('primary600')};
        box-shadow: ${c('primary600')} 0 0 0 2px;
      }

      &:disabled {
        background: ${c('neutral150')};
        color: ${c('neutral600')};
      }
    }

    /*
     * Native <select> styled like the DS SingleSelect trigger: same border,
     * radius, font and focus ring as the other block inputs (so a select and
     * an input in one row have the same height), the DS caret (CaretDown,
     * neutral500) on the inline end, pointer cursor, neutral300 border on
     * hover. The element stays a native select, so labels, keyboard and
     * screen reader behaviour are the browser's. The caret is drawn with two
     * gradients from theme tokens: no image request, nothing for a strict
     * img-src CSP to block, and it follows dark mode.
     */
    .mex-tool__select {
      appearance: none;
      cursor: pointer;
      color-scheme: ${({ theme }) => theme.colorScheme};
      padding-inline-end: calc(${s(3)} + ${SELECT_CARET} * 2 + ${s(2)});
      text-overflow: ellipsis;
      white-space: nowrap;
      overflow: hidden;
      ${selectCaret}

      &:hover:not(:disabled):not(:focus) {
        border-color: ${c('neutral300')};
      }

      &:disabled {
        cursor: not-allowed;
        background-color: ${c('neutral150')};
        ${selectCaret}
      }

      &:dir(rtl) {
        background-position:
          left ${s(3)} center,
          left calc(${s(3)} + ${SELECT_CARET}) center;
      }

      option {
        background: ${c('neutral0')};
        color: ${c('neutral800')};
      }
    }

    .cdx-button,
    .mex-tool__button {
      display: inline-flex;
      align-items: center;
      gap: ${s(2)};
      min-height: 32px;
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      font-size: ${f(1)};
      font-weight: 600;
      padding: ${s(1)} ${s(3)};
      cursor: pointer;
      box-shadow: none;

      &:hover {
        background: ${c('neutral100')};
      }

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 2px;
      }

      &:disabled {
        cursor: not-allowed;
        color: ${c('neutral600')};
        background: ${c('neutral150')};
      }

      svg {
        width: 16px;
        height: 16px;
      }
    }

    .mex-tool__button--primary {
      background: ${c('buttonPrimary600')};
      border-color: ${c('buttonPrimary600')};
      color: ${c('buttonNeutral0')};

      &:hover {
        background: ${c('buttonPrimary500')};
      }
    }

    .mex-tool__button-icon {
      display: inline-flex;
    }

    .mex-tool__field {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      min-width: 0;
    }

    .mex-tool__label {
      font-size: ${f(1)};
      font-weight: 600;
      color: ${c('neutral800')};
    }

    .mex-tool__grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr));
      gap: ${s(3)};
      margin: ${s(3)} 0;
    }

    .mex-tool__check,
    .mex-inline-check {
      display: inline-flex;
      align-items: center;
      gap: ${s(2)};
      /* The whole label toggles the box: it is the target and at least 24 px high (WCAG 2.5.8). */
      min-height: ${s(6)};
      font-size: ${f(1)};
      color: ${c('neutral800')};
      cursor: pointer;

      input[type='checkbox'] {
        flex: none;
        width: ${s(5)};
        height: ${s(5)};
        margin: 0;
        accent-color: ${c('primary600')};
      }
    }

    .mex-tool__muted {
      color: ${c('neutral600')};
      font-size: ${f(1)};
      margin: ${s(1)} 0;
    }

    .mex-tool__error {
      color: ${c('danger600')};
      font-size: ${f(1)};
      margin: ${s(1)} 0;

      &:empty {
        display: none;
      }
    }

    .mex-alt {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      margin-top: ${s(2)};
      min-width: 0;

      .mex-alt__input[aria-invalid='true'] {
        border-color: ${c('danger600')};
      }
    }

    .image-tool .mex-alt {
      margin-bottom: ${s(2)};
    }

    /* The official tool places the caption absolutely inside a fixed 50 px bottom padding;
       taller content below the image (alternative text, AI suggestion) then ran under it.
       The caption follows in normal flow instead. */
    .image-tool--caption {
      padding-bottom: 0;
    }

    .image-tool .image-tool__caption {
      position: static;
      margin-bottom: 0;
    }

    .image-tool:not(.image-tool--caption) .image-tool__caption {
      display: none;
    }

    /* 2.3: AI alternative text suggestion (editor/ai-alt-text.js) */
    .mex-alt-ai {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: ${s(2)};
      min-width: 0;

      .mex-alt-ai__status {
        color: ${c('neutral600')};
        font-size: ${f(1)};
        margin: 0;

        &:empty {
          display: none;
        }
      }

      .mex-alt-ai__result {
        align-self: stretch;
        border: 1px solid ${c('primary200')};
        background: ${c('primary100')};
        border-radius: ${radius};
        padding: ${s(2)} ${s(3)};
        min-width: 0;
      }

      .mex-alt-ai__label {
        color: ${c('primary700')};
        font-size: ${f(1)};
        font-weight: 600;
        margin: 0 0 ${s(1)};
      }

      .mex-alt-ai__text {
        color: ${c('neutral800')};
        margin: 0 0 ${s(2)};
        overflow-wrap: anywhere;
      }

      .mex-alt-ai__actions {
        display: flex;
        flex-wrap: wrap;
        gap: ${s(2)};
      }
    }

    ::highlight(mex-grammar) {
      text-decoration: underline wavy ${c('danger600')};
      background-color: ${c('danger100')};
      color: ${c('neutral800')};
    }

    ::highlight(mex-find) {
      background-color: ${c('warning200')};
      color: ${c('neutral800')};
    }

    /* 2.4 range comments: commented text, and the thread the caret is in. */
    ::highlight(mex-comment) {
      background-color: ${c('secondary100')};
      text-decoration: underline 2px ${c('secondary500')};
      text-underline-offset: 3px;
    }

    ::highlight(mex-comment-active) {
      background-color: ${c('secondary200')};
      text-decoration: underline 2px ${c('secondary700')};
      text-underline-offset: 3px;
      color: ${c('neutral800')};
    }

    .mex-tool__caption {
      color: ${c('neutral600')};
      font-size: ${f(1)};
      margin-top: ${s(2)};
      text-align: center;
    }

    /* Popovers (block menu, toolbox, inline toolbar) */
    .ce-popover {
      --color-background: ${c('neutral0')};
      --color-border: ${c('neutral150')};
      --color-shadow: transparent;
      --color-text-primary: ${c('neutral800')};
      --color-text-secondary: ${c('neutral600')};
      --color-border-icon: ${c('neutral200')};
      --color-border-icon-disabled: ${c('neutral150')};
      --color-text-icon-active: ${c('primary600')};
      --color-background-icon-active: ${c('primary100')};
      --color-background-item-focus: ${c('primary100')};
      --color-shadow-item-focus: transparent;
      --color-background-item-hover: ${c('neutral100')};
      --color-background-item-confirm: ${c('danger600')};
      --color-background-item-confirm-hover: ${c('danger700')};
      --border-radius: ${radius};
      --width: 240px;
    }

    .ce-popover__container {
      box-shadow: ${({ theme }) => theme.shadows.popupShadow};
    }

    /* 2.7.8: the bottom sheet's backdrop (Editor.js below 650 px) is the DS overlay colour, and the
       sheet keeps the DS radius instead of Editor.js' 10 px. */
    .ce-popover__overlay {
      background: ${({ theme }) => setOpacity(theme.colors.neutral800, 0.2)};
      opacity: 1;
    }

    .ce-popover .ce-popover__container {
      border-radius: ${radius};
    }

    .ce-popover-item__title,
    .ce-popover-header__text {
      font-size: ${f(2)};
    }

    .ce-popover-item--confirmation .ce-popover-item__title,
    .ce-popover-item--confirmation .ce-popover-item__icon {
      color: ${c('buttonNeutral0')};
    }

    .cdx-search-field {
      background: ${c('neutral100')};
      border-color: ${c('neutral200')};
    }

    .cdx-search-field:focus-within {
      border-color: ${c('primary600')};
    }

    .cdx-search-field__input {
      color: ${c('neutral800')};
      font-size: ${f(2)};
      border: 0;
      outline: none;
      box-shadow: none;
    }

    .ce-inline-tool,
    .ce-inline-toolbar__dropdown {
      color: ${c('neutral800')};

      &:hover {
        background: ${c('neutral100')};
      }
    }

    .ce-inline-tool--active {
      color: ${c('primary600')};
    }

    .mex-inline-actions {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      padding: ${s(2)};
      min-width: 24rem;
    }

    .mex-link-picker__toggle {
      align-self: flex-start;
    }

    .mex-link-picker {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      width: 100%;
      min-width: 0;
      border-top: 1px solid ${c('neutral150')};
      padding-top: ${s(2)};

      &[hidden] {
        display: none;
      }
    }

    .mex-link-picker__controls {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: ${s(2)};
    }

    .mex-link-picker__results {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      max-height: 24rem;
      overflow: auto;

      &:empty {
        display: none;
      }
    }

    .mex-link-picker__option {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      border: 1px solid ${c('neutral150')};
      border-radius: ${radius};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      padding: ${s(2)} ${s(3)};
      cursor: pointer;
      font-size: ${f(2)};

      &:hover,
      &[aria-selected='true'] {
        background: ${c('primary100')};
        border-color: ${c('primary600')};
      }

      &[aria-disabled='true'] {
        cursor: not-allowed;
        color: ${c('neutral600')};
      }
    }

    .mex-link-picker__title {
      overflow-wrap: anywhere;
    }

    .mex-link-picker__meta {
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }

    .ce-stub {
      background: ${c('neutral100')};
      color: ${c('neutral800')};
      border: 1px dashed ${c('neutral300')};
      border-radius: ${radius};
    }

    .ce-stub__info {
      color: ${c('neutral600')};
    }

    /* Official tools */
    .cdx-quote {
      border-inline-start: 3px solid ${c('neutral300')};
      padding-inline-start: ${s(4)};
    }

    .cdx-quote__text {
      min-height: 0;
      font-style: italic;
      border: none;
      box-shadow: none;
      padding-inline: 0;
    }

    .cdx-quote__caption {
      border: none;
      box-shadow: none;
      padding-inline: 0;
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }

    .cdx-warning {
      background: ${c('warning100')};
      border-radius: ${radius};
      padding: ${s(3)} ${s(4)};

      &::before {
        display: none;
      }

      .cdx-input {
        background: transparent;
        border: none;
        box-shadow: none;
        padding: ${s(1)} 0;
      }

      .cdx-warning__title {
        font-weight: 600;
      }
    }

    .ce-code__textarea,
    .cdx-list {
      font-size: ${f(2)};
    }

    .ce-code__textarea {
      font-family: ${CODE_FONT};
      background: ${c('neutral100')};
      color: ${c('neutral800')};
      min-height: 120px;
    }

    .cdx-list__checkbox-check {
      border-color: ${c('neutral300')};
      background: ${c('neutral0')};
    }

    .cdx-list__checkbox--checked .cdx-list__checkbox-check {
      background: ${c('primary600')};
      border-color: ${c('primary600')};
      color: ${c('buttonNeutral0')};
    }

    /* Table (2.4, tools/table.js): a real table with its own scroll region. */
    .mex-table-tool {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      min-width: 0;
      max-width: 100%;
    }

    /* Below the medium breakpoint the Editor.js block actions (plus, drag) sit over the
       start of the block: the first toolbar buttons start after them. */
    .mex-table-tool__toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${s(1)};
      padding: ${s(1)};
      padding-inline-start: ${s(10)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral100')};
    }

    .mex-table-tool__separator {
      align-self: stretch;
      width: 1px;
      margin: 0 ${s(1)};
      background: ${c('neutral200')};
    }

    .mex-table-tool__button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: none;
      border-radius: ${radius};
      background: transparent;
      color: ${c('neutral800')};
      cursor: pointer;

      &:hover:not(:disabled) {
        background: ${c('neutral150')};
      }

      &[aria-pressed='true'] {
        background: ${c('primary100')};
        color: ${c('primary700')};
      }

      /* Toolbar buttons get focus only from the keyboard (a mouse press keeps it in the cell). */
      &:focus,
      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 1px;
      }

      &:disabled {
        color: ${c('neutral500')};
        cursor: not-allowed;
        opacity: 0.6;
      }

      svg {
        width: 18px;
        height: 18px;
      }
    }

    .mex-table-tool__scroll {
      max-width: 100%;
      overflow-x: auto;
    }

    .mex-table-tool__table {
      width: 100%;
      border-collapse: collapse;
      color: ${c('neutral800')};
      font-size: ${f(2)};
    }

    .mex-table-tool__cell {
      min-width: 9.6rem;
      padding: 0;
      border: 1px solid ${c('neutral200')};
      background: ${c('neutral0')};
      text-align: start;
      vertical-align: top;

      &:focus-within {
        box-shadow: inset 0 0 0 2px ${c('primary600')};
      }

      &.mex-align-left {
        text-align: left;
      }

      &.mex-align-center {
        text-align: center;
      }

      &.mex-align-right {
        text-align: right;
      }
    }

    th.mex-table-tool__cell {
      background: ${c('neutral100')};
      font-weight: 600;
    }

    .mex-table-tool__cell--selected,
    th.mex-table-tool__cell--selected {
      background: ${c('primary100')};
    }

    .mex-table-tool__input {
      min-height: 3.6rem;
      padding: ${s(2)} ${s(3)};
      overflow-wrap: anywhere;
      outline: none;
    }

    .mex-table-tool__caption {
      padding: ${s(1)} ${s(2)};
      border-radius: ${radius};
      color: ${c('neutral600')};
      font-size: ${f(1)};

      &:focus {
        box-shadow: 0 0 0 2px ${c('primary600')};
      }
    }

    .mex-table-tool__status {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    /* Columns (2.6, tools/columns.js): own items, no nested editors. The columns sit side by
       side when the block is wide enough (container query on the block, 10px rem root) and
       stack in reading order when it is narrow. */
    .mex-columns-tool {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      min-width: 0;
      max-width: 100%;
      container-type: inline-size;
    }

    .mex-columns-tool__toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${s(1)};
      padding: ${s(1)};
      padding-inline-start: ${s(10)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral100')};
    }

    .mex-columns-tool__separator {
      align-self: stretch;
      width: 1px;
      margin: 0 ${s(1)};
      background: ${c('neutral200')};
    }

    .mex-columns-tool__select {
      height: 32px;
      padding: 0 ${s(7)} 0 ${s(2)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background-color: ${c('neutral0')};
      color: ${c('neutral800')};
      font-size: ${f(2)};
      appearance: none;
      ${selectCaret};

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 1px;
      }

      &:disabled {
        color: ${c('neutral600')};
        cursor: not-allowed;
      }
    }

    .mex-columns-tool__button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      border: none;
      border-radius: ${radius};
      background: transparent;
      color: ${c('neutral800')};
      cursor: pointer;

      &:hover {
        background: ${c('neutral150')};
      }

      &[aria-pressed='true'] {
        background: ${c('primary100')};
        color: ${c('primary700')};
      }

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 1px;
      }

      &[hidden] {
        display: none;
      }

      svg {
        width: 18px;
        height: 18px;
      }
    }

    .mex-columns-tool__grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: ${s(4)};
      align-items: start;

      &[data-gap='small'] {
        gap: ${s(2)};
      }

      &[data-gap='large'] {
        gap: ${s(7)};
      }

      &[data-valign='center'] {
        align-items: center;
      }

      &[data-valign='bottom'] {
        align-items: end;
      }
    }

    /* (2 * 180 + 40) / 10 rem: two columns side by side from 400px of block width. */
    @container (min-width: 40rem) {
      .mex-columns-tool__grid[data-count='2'] {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .mex-columns-tool__grid[data-count='2'][data-layout='wide-left'] {
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      }

      .mex-columns-tool__grid[data-count='2'][data-layout='wide-right'] {
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
      }
    }

    /* (3 * 160 + 2 * 24) / 10 rem: three columns side by side from 528px of block width. */
    @container (min-width: 52.8rem) {
      .mex-columns-tool__grid[data-count='3'] {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }

      .mex-columns-tool__grid[data-count='3'][data-layout='wide-left'] {
        grid-template-columns: minmax(0, 2fr) repeat(2, minmax(0, 1fr));
      }

      .mex-columns-tool__grid[data-count='3'][data-layout='wide-center'] {
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr);
      }

      .mex-columns-tool__grid[data-count='3'][data-layout='wide-right'] {
        grid-template-columns: repeat(2, minmax(0, 1fr)) minmax(0, 2fr);
      }
    }

    /* (4 * 130 + 3 * 24) / 10 rem: four columns side by side from 592px of block width. */
    @container (min-width: 59.2rem) {
      .mex-columns-tool__grid[data-count='4'] {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
    }

    .mex-columns-tool__column {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      min-width: 0;
      padding: ${s(2)};
      border: 1px dashed ${c('neutral300')};
      border-radius: ${radius};
      background: ${c('neutral0')};

      &:focus-within {
        border-style: solid;
        border-color: ${c('primary600')};
      }
    }

    .mex-columns-tool--readonly .mex-columns-tool__column {
      border-color: ${c('neutral200')};
    }

    .mex-columns-tool__item {
      display: flex;
      gap: ${s(2)};
      min-width: 0;

      &[data-marker]::before {
        content: attr(data-marker);
        flex: 0 0 auto;
        min-width: 1.6rem;
        padding-block-start: ${s(1)};
        color: ${c('neutral600')};
        text-align: end;
      }
    }

    .mex-columns-tool__input {
      flex: 1 1 auto;
      min-width: 0;
      min-height: 3.2rem;
      padding: ${s(1)} ${s(2)};
      border-radius: ${radius};
      color: ${c('neutral800')};
      font-size: ${f(2)};
      line-height: 1.5;
      overflow-wrap: anywhere;
      outline: none;

      &:focus-visible {
        box-shadow: 0 0 0 2px ${c('primary600')};
      }

      &:empty::before {
        content: attr(data-placeholder);
        color: ${c('neutral600')};
        pointer-events: none;
      }
    }

    .mex-columns-tool__item--h2 .mex-columns-tool__input {
      font-size: ${f(5)};
      font-weight: 600;
    }

    .mex-columns-tool__item--h3 .mex-columns-tool__input {
      font-size: ${f(4)};
      font-weight: 600;
    }

    .mex-columns-tool__item--h4 .mex-columns-tool__input {
      font-size: ${f(3)};
      font-weight: 600;
    }

    .mex-columns-tool__status {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    /* @editorjs/attaches colours its texts with its own variables (fixed light colours); our
       rules tie in specificity and the package style loads later, so the variables are set. */
    .cdx-attaches {
      --color-line: ${c('neutral200')};
      --color-bg: ${c('neutral0')};
      --color-bg-secondary: ${c('neutral150')};
      /* 2.7.8: the download button's hover colour (the package's own rule wins a tie). */
      --color-bg-secondary--hover: ${c('neutral200')};
      --color-text-secondary: ${c('neutral600')};
    }

    .cdx-attaches {
      background: ${c('neutral0')};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
    }

    .cdx-attaches__title,
    .cdx-attaches__size {
      color: ${c('neutral800')};
    }

    .cdx-attaches__download-button {
      background: ${c('neutral150')};
      color: ${c('neutral800')};
    }

    /* 2.7.8: @editorjs/image and Editor.js' loader and empty search use fixed light colours. */
    .image-tool {
      --bg-color: ${c('neutral150')};
      --front-color: ${c('primary600')};
      --border-color: ${c('neutral200')};
    }

    .cdx-loader {
      border-color: ${c('neutral200')};

      &::before {
        border-color: ${c('neutral200')};
        border-left-color: ${c('primary600')};
      }
    }

    .ce-popover__nothing-found-message {
      color: ${c('neutral600')};
    }

    /* 2.7.8: native checkboxes, radios, selects and date inputs in blocks follow the admin theme. */
    .ce-block :is(input, select, textarea) {
      color-scheme: ${({ theme }) => theme.colorScheme};
    }

    .image-tool__image {
      background: ${c('neutral100')};
      border-radius: ${radius};
    }

    .image-tool--withBorder .image-tool__image {
      border-color: ${c('neutral200')};
    }

    .image-tool--withBackground .image-tool__image {
      background: ${c('neutral100')};
    }

    .image-tool__caption,
    .mex-embed-unknown {
      border: 1px dashed ${c('neutral300')};
      border-radius: ${radius};
      background: ${c('neutral100')};
      color: ${c('neutral800')};
      padding: ${s(3)} ${s(4)};
      font-size: ${f(2)};
      overflow-wrap: anywhere;

      p {
        margin: 0;
      }

      p + p {
        margin-top: ${s(1)};
      }
    }

    .mex-embed-unknown__source {
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }

    .embed-tool__caption {
      color: ${c('neutral600')};
    }

    .embed-tool__content {
      max-width: 100%;
      border-radius: ${radius};
    }

    .ce-rawtool__textarea {
      font-family: ${CODE_FONT};
      background: ${c('neutral100')};
      color: ${c('neutral800')};
      border-color: ${c('neutral200')};
    }

    /* Tunes */
    .mex-align--left {
      text-align: left;
    }
    .mex-align--center {
      text-align: center;
    }
    .mex-align--right {
      text-align: right;
    }
    .mex-align--justify {
      text-align: justify;
    }

    .mex-variant--call-out {
      background: ${c('primary100')};
      border-radius: ${radius};
      padding: ${s(3)} ${s(4)};
    }

    .mex-variant--citation {
      border-inline-start: 3px solid ${c('neutral300')};
      padding-inline-start: ${s(4)};
      font-style: italic;
    }

    .mex-variant--details {
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }

    /* Alert */
    .mex-alert {
      border-inline-start: 4px solid ${c('neutral300')};
      border-radius: ${radius};
      padding: ${s(3)} ${s(4)};
      margin: ${s(1)} 0;
    }

    ${alertTones}

    .mex-alert--align-center {
      text-align: center;
    }

    .mex-alert--align-right {
      text-align: right;
    }

    .mex-alert__message {
      min-height: 1.6em;
    }

    /* Delimiter */
    .mex-delimiter {
      height: 1px;
      background: ${c('neutral200')};
      margin: ${s(5)} ${s(8)};
    }

    /* Paywall break (2.20): a dashed line with a lock and the label, a hint below */
    .mex-paywall {
      margin: ${s(4)} 0;
      text-align: center;
    }

    .mex-paywall__line {
      display: flex;
      align-items: center;
      gap: ${s(2)};
      min-width: 0;

      &::before,
      &::after {
        content: '';
        flex: 1 1 ${s(4)};
        min-width: ${s(4)};
        border-top: 1px dashed ${c('primary600')};
      }
    }

    .mex-paywall__icon {
      display: inline-flex;
      flex: none;
      color: ${c('primary600')};

      svg {
        width: 1.6rem;
        height: 1.6rem;
      }
    }

    .mex-paywall__label {
      flex: 0 1 auto;
      min-width: 0;
      padding: ${s(1)} ${s(3)};
      border-radius: ${radius};
      background: ${c('primary100')};
      color: ${c('primary700')};
      font-size: ${f(1)};
      font-weight: 600;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }

    .mex-paywall__hint {
      margin: ${s(2)} 0 0;
      color: ${c('neutral600')};
      font-size: ${f(1)};
      overflow-wrap: anywhere;
    }

    /* 2.26: the "Offer shown to readers" select below the hint */
    .mex-paywall__offer {
      width: min(100%, 36rem);
      margin: ${s(3)} auto 0;
      text-align: start;
    }

    /* neutral800: warning700 is 4.42:1 on the light editor background (AA needs 4.5:1). */
    .mex-paywall__offer-note {
      margin: 0;
      color: ${c('neutral800')};
      font-size: ${f(1)};
      overflow-wrap: anywhere;

      &:empty {
        display: none;
      }
    }

    /* 2.23: sponsored content (disclosure badge, state line, short form, more options) */
    .mex-sponsored-tool {
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral100')};
      padding: ${s(3)} ${s(4)};
      margin: ${s(2)} 0;
      min-width: 0;
    }

    .mex-sponsored-tool__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${s(2)};
    }

    .mex-sponsored-tool__badge {
      display: inline-flex;
      padding: ${s(1)} ${s(2)};
      border-radius: ${radius};
      background: ${c('warning100')};
      /* 2.26: neutral800, warning700 on warning100 is 4.03:1 in the light theme. */
      color: ${c('neutral800')};
      font-size: ${f(1)};
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .mex-sponsored-tool__state {
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }

    .mex-sponsored-tool__headline {
      margin: ${s(2)} 0 0;
      font-weight: 600;
      color: ${c('neutral800')};
      overflow-wrap: anywhere;
    }

    .mex-sponsored-tool__more > summary {
      cursor: pointer;
      min-height: ${s(6)};
      font-size: ${f(1)};
      font-weight: 600;
      color: ${c('primary600')};
    }

    /* Table of contents (settings + live preview of the headings) */
    .mex-toc {
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral100')};
      padding: ${s(3)} ${s(4)};
      margin: ${s(2)} 0;

      .mex-tool__grid {
        margin-top: 0;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
      }

      .mex-tool__muted {
        margin: 0;
      }
    }

    .mex-toc__title {
      margin: 0 0 ${s(2)};
      font-weight: 600;
      color: ${c('neutral800')};
    }

    ul.mex-toc__list {
      list-style: disc;
    }

    ol.mex-toc__list {
      list-style: decimal;
    }

    .mex-toc__list {
      margin: 0;
      padding-inline-start: ${s(5)};
      color: ${c('neutral800')};
      overflow-wrap: anywhere;

      .mex-toc__list {
        margin-top: ${s(1)};
      }
    }

    .mex-toc__item + .mex-toc__item {
      margin-top: ${s(1)};
    }

    /* Mention chip (inline entry reference, <a data-mex-mention>) */
    .ce-block a[data-mex-mention] {
      text-decoration: none;
      color: ${c('primary700')};
      background: ${c('primary100')};
      border: 1px solid ${c('primary200')};
      border-radius: ${radius};
      padding: 0 ${s(1)};
      white-space: normal;
      overflow-wrap: anywhere;
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;

      &::before {
        content: '@';
        color: ${c('primary600')};
      }

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 1px;
      }
    }

    /* Inline math (2.4): the TeX source is editable text in a chip. */
    .ce-block span[data-mex-math] {
      font-family: ${CODE_FONT};
      font-size: 0.92em;
      color: ${c('neutral800')};
      background: ${c('secondary100')};
      border: 1px solid ${c('secondary200')};
      border-radius: ${radius};
      padding: 0 ${s(1)};
      overflow-wrap: anywhere;
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;
    }

    /* Footnote markers (2.4): numbered in reading order with a CSS counter. */
    .codex-editor__redactor {
      counter-reset: mex-footnote;
    }

    .ce-block sup[data-mex-footnote] {
      counter-increment: mex-footnote;
      display: inline-block;
      min-width: 1.6em;
      font-size: 0;
      line-height: 1;
      vertical-align: super;
      text-align: center;
      cursor: pointer;
      user-select: all;
      color: ${c('primary700')};
      background: ${c('primary100')};
      border: 1px solid ${c('primary200')};
      border-radius: ${radius};

      &::before {
        content: counter(mex-footnote);
        font-size: ${f(0)};
        font-weight: 600;
        padding: 0 ${s(1)};
      }

      &:hover {
        background: ${c('primary200')};
      }
    }

    /* Math block (2.4) */
    .mex-math-tool {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      padding: ${s(3)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral0')};
    }

    .mex-math-tool__input {
      font-family: ${CODE_FONT};
      min-height: 4.4rem;
      resize: vertical;
      width: 100%;
      box-sizing: border-box;

      &[aria-invalid='true'] {
        border-color: ${c('danger600')};
      }
    }

    .mex-math-tool__preview {
      min-height: 3.2rem;
      overflow-x: auto;
      color: ${c('neutral800')};
      font-size: ${f(3)};
      padding: ${s(2)} 0;
    }

    .mex-math-tool__preview--display {
      text-align: center;
    }

    .mex-math-tool__error {
      margin: 0;
      color: ${c('danger600')};
      font-size: ${f(1)};
      overflow-wrap: anywhere;
    }

    /* Toggle */
    .mex-toggle {
      display: flex;
      align-items: flex-start;
      gap: ${s(2)};
    }

    .mex-toggle__button {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border: none;
      border-radius: ${radius};
      background: transparent;
      color: ${c('neutral600')};
      cursor: pointer;
      transition: transform 0.15s ease;

      &[aria-expanded='true'] {
        transform: rotate(90deg);
      }

      &:hover {
        background: ${c('neutral150')};
      }

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
      }

      svg {
        width: 18px;
        height: 18px;
      }

      @media (prefers-reduced-motion: reduce) {
        transition: none;
      }
    }

    .mex-toggle__title {
      flex: 1;
      min-width: 0;
      font-weight: 600;
      padding: ${s(1)} 0;
    }

    .mex-toggle__count {
      flex: none;
      color: ${c('neutral600')};
      font-size: ${f(1)};
      padding-top: ${s(1)};
    }

    .ce-block.mex-toggle-child .ce-block__content {
      border-inline-start: 2px solid ${c('neutral150')};
      padding-inline-start: calc(${s(8)} + ${s(4)});
    }

    .ce-block.mex-toggle-child--hidden {
      display: none;
    }

    /* Code with highlighting */
    .mex-code {
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral100')};
      overflow: hidden;
    }

    .mex-code__header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: flex-end;
      gap: ${s(2)};
      padding: ${s(2)};
      border-bottom: 1px solid ${c('neutral200')};

      /* 2.4: file name label (input while editing, text when read-only) on the inline start. */
      .mex-code__filename {
        flex: 1 1 16rem;
        min-width: 0;
        min-height: ${s(8)};
        width: auto;
        padding-block: ${s(1)};
        padding-inline: ${s(2)};
        font-family: ${CODE_FONT};
        font-size: ${f(1)};
      }

      .mex-code__filename-text {
        flex: 1 1 auto;
        min-width: 0;
        overflow-wrap: anywhere;
        font-family: ${CODE_FONT};
        font-size: ${f(1)};
        color: ${c('neutral800')};
      }

      /* Compact like the DS SingleSelect size S; the inline end keeps room for the caret. */
      .mex-tool__select {
        width: auto;
        max-width: 100%;
        min-height: ${s(8)};
        padding-block: ${s(1)};
        padding-inline-start: ${s(2)};
        font-size: ${f(1)};
      }
    }

    .mex-code__language {
      font-size: ${f(1)};
      color: ${c('neutral600')};
    }

    .mex-code__body {
      display: flex;
      font-family: ${CODE_FONT};
      font-size: ${f(1)};
      line-height: 1.6;
    }

    .mex-code__gutter {
      display: none;
      white-space: pre;
      text-align: end;
      padding: ${s(3)} ${s(2)};
      color: ${c('neutral600')};
      border-inline-end: 1px solid ${c('neutral200')};
      user-select: none;
    }

    .mex-code--numbers .mex-code__gutter {
      display: block;
    }

    .mex-code__stack {
      position: relative;
      flex: 1;
      min-width: 0;
    }

    .mex-code__pre,
    .mex-code__input {
      margin: 0;
      padding: ${s(3)};
      font: inherit;
      line-height: inherit;
      white-space: pre;
      tab-size: 2;
      overflow: auto;
      min-height: 80px;
    }

    .mex-code__pre {
      color: ${c('neutral800')};
      pointer-events: none;
    }

    .mex-code__input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      resize: none;
      border: none;
      background: transparent;
      color: transparent;
      caret-color: ${c('neutral800')};

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: -2px;
      }

      &::placeholder {
        color: ${c('neutral600')};
      }
    }

    /* Strapi's Blocks field loads a Prism theme globally (prism-solarizedlight): every token
       gets a colour here first, so that theme never decides the contrast of a code block. */
    .mex-code__pre .mex-code__code .token {
      color: ${c('neutral800')};
      background: none;
      opacity: 1;
    }

    .mex-code__pre .mex-code__code .token.builtin,
    .mex-code__pre .mex-code__code .token.url {
      color: ${c('success700')};
    }

    .mex-code__pre .mex-code__code .token.entity,
    .mex-code__pre .mex-code__code .token.namespace {
      color: ${c('neutral800')};
      cursor: inherit;
    }

    .mex-code__code .token.comment,
    .mex-code__code .token.prolog,
    .mex-code__code .token.doctype,
    .mex-code__code .token.cdata {
      color: ${c('neutral600')};
      font-style: italic;
    }

    .mex-code__code .token.keyword,
    .mex-code__code .token.selector,
    .mex-code__code .token.important,
    .mex-code__code .token.atrule {
      color: ${c('alternative700')};
    }

    .mex-code__code .token.string,
    .mex-code__code .token.char,
    .mex-code__code .token.attr-value,
    .mex-code__code .token.inserted {
      color: ${c('success700')};
    }

    .mex-code__code .token.number,
    .mex-code__code .token.boolean,
    .mex-code__code .token.constant,
    .mex-code__code .token.symbol {
      /* warning700 is 4.09:1 on the light code background; danger600 is AA in light and dark. */
      color: ${c('danger600')};
    }

    .mex-code__code .token.function,
    .mex-code__code .token.class-name,
    .mex-code__code .token.tag {
      color: ${c('primary700')};
    }

    .mex-code__code .token.property,
    .mex-code__code .token.attr-name,
    .mex-code__code .token.variable,
    .mex-code__code .token.regex {
      color: ${c('secondary700')};
    }

    .mex-code__code .token.deleted {
      color: ${c('danger700')};
    }

    .mex-code__code .token.punctuation,
    .mex-code__code .token.operator {
      color: ${c('neutral700')};
    }

    /* Simple image */
    .mex-simple-image__frame {
      border-radius: ${radius};
      overflow: hidden;
      text-align: center;
    }

    .mex-simple-image__img {
      max-width: 100%;
      height: auto;
      display: inline-block;
      vertical-align: bottom;
    }

    .mex-simple-image--border .mex-simple-image__frame {
      border: 1px solid ${c('neutral200')};
    }

    .mex-simple-image--background .mex-simple-image__frame {
      background: ${c('neutral100')};
      padding: ${s(4)};

      .mex-simple-image__img {
        max-width: 60%;
      }
    }

    .mex-simple-image--stretched .mex-simple-image__img {
      width: 100%;
    }

    /* Media Library blocks (gallery, video, audio) and the focal point control */
    .mex-gallery-tool,
    .mex-media {
      display: flex;
      flex-direction: column;
      gap: ${s(3)};
      min-width: 0;
    }

    .mex-media__toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      gap: ${s(3)};
      min-width: 0;

      .mex-tool__field {
        flex: 1 1 14rem;
      }
    }

    .mex-media__toolbar-action,
    .mex-media__row {
      display: flex;
      flex-wrap: wrap;
      gap: ${s(2)};
    }

    .mex-gallery-tool__items {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
      gap: ${s(3)};
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .mex-gallery-tool__item {
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
      min-width: 0;
      padding: ${s(3)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background: ${c('neutral0')};
    }

    .mex-gallery-tool__media {
      border-radius: ${radius};
      background: ${c('neutral100')};
      overflow: hidden;
      aspect-ratio: 4 / 3;
    }

    .mex-gallery-tool__thumb {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }

    .mex-gallery-tool__head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: ${s(2)};
    }

    .mex-gallery-tool__position,
    .mex-media__file {
      margin: 0;
      color: ${c('neutral600')};
      font-size: ${f(1)};
      overflow-wrap: anywhere;
      min-width: 0;
    }

    .mex-gallery-tool__actions {
      display: flex;
      gap: ${s(1)};
    }

    .mex-tool__button--icon {
      justify-content: center;
      min-width: 32px;
      padding: ${s(1)};
    }

    .mex-tool__button--danger {
      color: ${c('danger700')};
      border-color: ${c('danger200')};

      &:hover {
        background: ${c('danger100')};
      }
    }

    .mex-media__caption {
      text-align: start;
    }

    .mex-media__preview {
      border-radius: ${radius};
      background: ${c('neutral100')};
      overflow: hidden;
    }

    .mex-media__player {
      display: block;
      width: 100%;
      max-height: 48rem;
    }

    .mex-media--audio .mex-media__preview {
      padding: ${s(3)};
    }

    .mex-media__flags {
      display: flex;
      flex-wrap: wrap;
      gap: ${s(4)};
    }

    .mex-media__section {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: ${s(2)};
      padding-top: ${s(3)};
      border-top: 1px solid ${c('neutral150')};
      min-width: 0;

      > * {
        max-width: 100%;
      }
    }

    .mex-media__poster {
      max-width: min(100%, 24rem);
      border-radius: ${radius};
    }

    .mex-media__tracks {
      display: flex;
      flex-direction: column;
      gap: ${s(3)};
      list-style: none;
      margin: 0;
      padding: 0;
      align-self: stretch;
    }

    .mex-media__track {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: ${s(2)};
      padding: ${s(3)};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};

      .mex-tool__grid {
        align-self: stretch;
        margin: 0;
      }
    }

    .mex-focal {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: ${s(2)};
      min-width: 0;
    }

    .image-tool .mex-focal {
      margin-bottom: ${s(2)};
    }

    /* 2.12: "Set focal point" and "Edit in Media Library" in one row. */
    .mex-focal__row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${s(2)};
      min-width: 0;
    }

    .mex-focal__panel {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: ${s(2)};
      max-width: 100%;

      &[hidden] {
        display: none;
      }
    }

    .mex-focal__surface {
      position: relative;
      display: block;
      width: min(100%, 36rem);
      cursor: crosshair;
      border-radius: ${radius};
      line-height: 0;

      &:focus-visible {
        outline: 2px solid ${c('primary600')};
        outline-offset: 2px;
      }
    }

    .mex-focal__img {
      display: block;
      width: 100%;
      height: auto;
      border-radius: ${radius};
      user-select: none;
    }

    .mex-focal__marker {
      position: absolute;
      width: 24px;
      height: 24px;
      margin: -12px 0 0 -12px;
      border: 3px solid ${c('neutral0')};
      border-radius: 50%;
      box-shadow:
        0 0 0 2px ${c('primary600')},
        inset 0 0 0 2px ${c('primary600')};
      pointer-events: none;

      &[hidden] {
        display: none;
      }
    }

    .mex-focal__value {
      margin: 0;
      font-size: ${f(1)};
      color: ${c('neutral800')};
    }

    /* Person */
    .mex-person {
      display: flex;
      gap: ${s(4)};
      align-items: flex-start;
      flex-wrap: wrap;
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      padding: ${s(4)};
    }

    .mex-person__photo {
      position: relative;
      flex: none;
      width: 72px;
      height: 72px;
      border-radius: 50%;
      background: ${c('neutral150')};
      overflow: hidden;

      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
    }

    .mex-person__photo-button {
      position: absolute;
      inset-inline-end: 0;
      inset-block-end: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: ${s(8)};
      min-height: ${s(8)};
      padding: ${s(1)};
      border-radius: 50%;
    }

    .mex-person__body {
      flex: 1 1 24rem;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: ${s(2)};
    }

    .mex-person__name {
      font-weight: 600;
      margin: 0;
    }

    .mex-person__description {
      color: ${c('neutral600')};
      margin: 0;
    }

    /* Button block */
    .mex-button-block__stage {
      text-align: center;
      padding: ${s(3)} 0;
    }

    .mex-button-block__preview {
      display: inline-block;
      border-radius: ${radius};
      padding: ${s(2)} ${s(5)};
      font-weight: 600;
      border: 1px solid ${c('buttonPrimary600')};
      overflow-wrap: anywhere;
    }

    .mex-button-block__preview--primary {
      background: ${c('buttonPrimary600')};
      color: ${c('buttonNeutral0')};
    }

    .mex-button-block__preview--secondary {
      background: ${c('neutral150')};
      color: ${c('neutral800')};
      border-color: ${c('neutral200')};
    }

    .mex-button-block__preview--outline {
      background: transparent;
      color: ${c('primary600')};
      border-color: ${c('primary600')};
    }

    .mex-button-block__preview--ghost {
      background: transparent;
      color: ${c('primary600')};
      border-color: transparent;
    }

    .mex-button-block__preview--danger {
      background: ${c('danger600')};
      color: ${c('buttonNeutral0')};
      border-color: ${c('danger600')};
    }

    .mex-button-block__preview--success {
      background: ${c('success600')};
      color: ${c('buttonNeutral0')};
      border-color: ${c('success600')};
    }

    /* Link preview */
    .mex-link__card {
      display: flex;
      gap: ${s(4)};
      align-items: stretch;
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      padding: ${s(3)} ${s(4)};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      text-decoration: none;
      flex-wrap: wrap;
    }

    .mex-link__text {
      flex: 1 1 0;
      min-width: 0;
    }

    /* A blocked preview image: the notice takes its own row under the text instead of squeezing it. */
    .mex-link__card > .mex-csp-blocked {
      flex: 1 1 100%;
      order: 1;
    }

    /* 2.7.8: the same for a blocked person photo (the notice was squeezed into the 72 px circle). */
    .mex-person > .mex-csp-blocked {
      flex: 1 1 100%;
      order: 1;
    }

    /* 2.7.8: the blocked person photo is hidden; the circle shows its placeholder colour. */
    .mex-person__photo img.mex-csp-hidden {
      display: none;
    }

    .mex-link__title {
      font-weight: 600;
      margin: 0 0 ${s(1)};
      overflow-wrap: anywhere;
    }

    .mex-link__description {
      color: ${c('neutral600')};
      font-size: ${f(1)};
      margin: 0 0 ${s(1)};
    }

    .mex-link__site {
      color: ${c('neutral600')};
      font-size: ${f(1)};
      margin: 0;
      overflow-wrap: anywhere;
    }

    .mex-link__image {
      flex: none;
      width: 96px;
      height: 72px;
      object-fit: cover;
      border-radius: ${radius};
    }

    /* Embedded entry and custom blocks */
    .mex-entry,
    .mex-custom {
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      padding: ${s(3)} ${s(4)};
      background: ${c('neutral0')};
    }

    .mex-entry__card {
      display: flex;
      align-items: flex-start;
      gap: ${s(3)};
    }

    .mex-entry__icon,
    .mex-custom__icon {
      flex: none;
      display: inline-flex;
      color: ${c('primary600')};

      svg {
        width: 20px;
        height: 20px;
      }
    }

    .mex-entry__text {
      flex: 1;
      min-width: 0;
    }

    .mex-entry__title {
      font-weight: 600;
      margin: 0;
      overflow-wrap: anywhere;
    }

    .mex-entry__meta {
      color: ${c('neutral600')};
      font-size: ${f(1)};
      margin: 0;
    }

    .mex-entry__fields {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: ${s(1)} ${s(3)};
      margin: ${s(2)} 0 0;
      font-size: ${f(1)};

      dt {
        color: ${c('neutral600')};
      }

      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
    }

    .mex-entry__results {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      max-height: 24rem;
      overflow: auto;
    }

    .mex-entry__result {
      width: 100%;
      text-align: start;
      border: 1px solid ${c('neutral150')};
      border-radius: ${radius};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      padding: ${s(2)} ${s(3)};
      cursor: pointer;
      font-size: ${f(2)};

      &:hover,
      &:focus-visible {
        background: ${c('primary100')};
        border-color: ${c('primary600')};
        outline: none;
      }
    }

    .mex-custom__header {
      display: flex;
      align-items: center;
      gap: ${s(2)};
      color: ${c('neutral600')};
      font-size: ${f(1)};
      font-weight: 600;
      margin-bottom: ${s(2)};
    }

    .mex-custom__content {
      min-height: 1.6em;
    }

    .mex-custom__preview {
      overflow-wrap: anywhere;

      img {
        max-width: 100%;
        height: auto;
      }
    }

    .mex-custom__image {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: ${s(2)};

      img {
        max-width: 12rem;
        max-height: 8rem;
        border-radius: ${radius};
      }
    }

    .mex-media-placeholder {
      border: 1px dashed ${c('neutral300')};
      border-radius: ${radius};
      color: ${c('neutral600')};
      padding: ${s(4)};
      text-align: center;
      font-size: ${f(1)};
    }

    /* Placeholder for embeds and images the admin CSP blocks (csp-guard.js). */
    /* 2.7.4: Editor.js animates new blocks, popovers and toolbar buttons (fade-in, panelShowing,
       bounceIn) and the embed, image and core loaders spin without end; with reduced motion all of
       them stand still (a loader stays visible as a ring). Selectors match the package rules'
       specificity plus the wrapper. */
    @media (prefers-reduced-motion: reduce) {
      .ce-block,
      .ce-popover--opened > .ce-popover__container,
      .ce-toolbar__plus--active,
      .ce-toolbar__settings-btn--active,
      .cdx-settings-button--focused-animated,
      .wobble,
      .cdx-loader::before,
      .embed-tool__preloader::before,
      .image-tool__image-preloader::after {
        animation: none;
      }

      .ce-block__content,
      .ce-toolbar,
      .ce-inline-toolbar {
        transition: none;
      }
    }

    .mex-csp-blocked {
      display: flex;
      align-items: flex-start;
      gap: ${s(3)};
      max-width: 100%;
      box-sizing: border-box;
      padding: ${s(4)};
      border: 1px solid ${c('warning200')};
      border-inline-start: 4px solid ${c('warning600')};
      border-radius: ${radius};
      background: ${c('warning100')};
      color: ${c('neutral800')};
      font-size: ${f(2)};
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .mex-csp-blocked + iframe,
    .mex-csp-blocked + img {
      display: none !important;
    }

    .mex-csp-blocked__icon {
      flex: 0 0 auto;
      display: inline-flex;
      color: ${c('warning700')};
    }

    .mex-csp-blocked__text {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      min-width: 0;
    }

    .mex-csp-blocked__text p {
      margin: 0;
    }

    .mex-csp-blocked__title {
      font-weight: 600;
    }

    .mex-csp-blocked__link {
      align-self: flex-start;
      display: inline-flex;
      align-items: center;
      min-height: ${s(6)};
      color: ${c('primary700')};
      font-weight: 600;
      text-decoration: underline;
    }

    .mex-csp-blocked__link:focus-visible {
      outline: 2px solid ${c('primary600')};
      outline-offset: 2px;
      border-radius: ${radius};
    }

    ${({ theme }) => theme.breakpoints.medium} {
      .ce-block__content {
        padding-inline-start: ${s(10)};
      }

      .mex-table-tool__toolbar,
      .mex-columns-tool__toolbar {
        padding-inline-start: ${s(1)};
      }
    }

    /* 2.13: on touch screens the "+" and "⋮⋮" handles are 44 px (components/ui/touch.js). Where they
       sit beside the text (Editor.js' desktop layout, from 650 px), two 44 px handles are wider than
       the gutter: on a tablet (iPad, WebKit and Chromium alike) a tap on the first letters of a block
       hit "⋮⋮" and opened the block menu instead of placing the caret. From the DS small breakpoint up
       the text starts after both handles (between 520 and 650 px Editor.js puts them below the block;
       there the wider gutter only costs text width). */
    @media (pointer: coarse) {
      ${({ theme }) => theme.breakpoints.small} {
        .ce-block__content {
          padding-inline-start: calc(2 * ${({ theme }) => theme.sizes.button.M.initial} + ${s(2)});
        }
      }
    }
  }

  /* Inline math preview (2.4), next to the editor holder. */
  .mex-math-popover {
    position: absolute;
    z-index: 3;
    max-width: min(36rem, calc(100% - ${s(4)}));
    box-sizing: border-box;
    padding: ${s(2)} ${s(3)};
    background: ${c('neutral0')};
    color: ${c('neutral800')};
    border: 1px solid ${c('neutral200')};
    border-radius: ${radius};
    box-shadow: ${({ theme }) => theme.shadows.filterShadow};
    overflow-x: auto;
    font-size: ${f(3)};
  }

  .mex-math-popover__error {
    margin: 0;
    font-size: ${f(1)};
    color: ${c('neutral600')};
    overflow-wrap: anywhere;

    &:empty {
      display: none;
    }
  }

  .mex-math-popover__error--invalid {
    color: ${c('danger600')};
  }

  /*
   * 2.4: suggestions of the \`@\` mention trigger. The popup is a sibling of
   * the editor holder (outside \`.mex-editor\`), positioned at the caret.
   */
  .mex-mention-popup {
    position: fixed;
    z-index: ${({ theme }) => theme.zIndices.popover};
    display: flex;
    flex-direction: column;
    gap: ${s(2)};
    box-sizing: border-box;
    width: 32rem;
    max-width: calc(100vw - 16px);
    max-height: min(36rem, calc(100vh - 16px));
    padding: ${s(2)};
    border: 1px solid ${c('neutral150')};
    border-radius: ${radius};
    background: ${c('neutral0')};
    color: ${c('neutral800')};
    box-shadow: ${({ theme }) => theme.shadows.popupShadow};
    font-size: ${f(2)};
    line-height: 1.43;

    &[hidden],
    [hidden] {
      display: none;
    }

    .mex-mention-popup__type {
      display: flex;
      align-items: center;
      gap: ${s(2)};
      min-width: 0;
    }

    .mex-mention-popup__label {
      flex: 0 0 auto;
      font-size: ${f(1)};
      font-weight: 600;
      color: ${c('neutral800')};
    }

    .mex-mention-popup__select {
      flex: 1 1 auto;
      min-width: 0;
      appearance: none;
      cursor: pointer;
      color-scheme: ${({ theme }) => theme.colorScheme};
      border: 1px solid ${c('neutral200')};
      border-radius: ${radius};
      background-color: ${c('neutral0')};
      color: ${c('neutral800')};
      font-size: ${f(1)};
      padding-block: ${s(1)};
      padding-inline: ${s(2)} calc(${s(3)} + ${SELECT_CARET} * 2 + ${s(2)});
      text-overflow: ellipsis;
      white-space: nowrap;
      overflow: hidden;
      ${selectCaret}

      &:focus,
      &:focus-visible {
        outline: none;
        border-color: ${c('primary600')};
        box-shadow: ${c('primary600')} 0 0 0 2px;
      }

      &:dir(rtl) {
        background-position:
          left ${s(3)} center,
          left calc(${s(3)} + ${SELECT_CARET}) center;
      }

      option {
        background: ${c('neutral0')};
        color: ${c('neutral800')};
      }
    }

    .mex-mention-popup__results {
      position: relative;
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      min-height: 0;
      overflow: auto;

      &:empty {
        display: none;
      }
    }

    .mex-mention-popup__option {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      border: 1px solid ${c('neutral150')};
      border-radius: ${radius};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
      padding: ${s(2)} ${s(3)};
      cursor: pointer;

      &:hover,
      &[aria-selected='true'] {
        background: ${c('primary100')};
        border-color: ${c('primary600')};
      }

      &[aria-disabled='true'] {
        cursor: not-allowed;
        color: ${c('neutral600')};
      }

      .mex-link-picker__title {
        overflow-wrap: anywhere;
      }

      .mex-link-picker__meta {
        color: ${c('neutral600')};
        font-size: ${f(1)};
      }
    }

    .mex-mention-popup__status {
      margin: 0;
      color: ${c('neutral600')};
      font-size: ${f(1)};

      &:empty {
        display: none;
      }
    }

    .mex-mention-popup__status--error {
      color: ${c('danger600')};
    }

    .mex-mention-popup__hint {
      margin: 0;
      padding-top: ${s(1)};
      border-top: 1px solid ${c('neutral150')};
      color: ${c('neutral600')};
      font-size: ${f(1)};
    }
  }

  /*
   * 2.5: the inline toolbar never gets wider than the screen: on narrow
   * screens its buttons wrap to a second row instead of running off the
   * edge (Editor.js lays them out in one row). Not scoped to .mex-editor:
   * Editor.js measures the toolbar width on a copy outside the editor before
   * it positions it.
   */
  .ce-popover--inline:not(.ce-popover--nested) > .ce-popover__container {
    /* A column, so the wrapped item rows give the toolbar its height. */
    flex-direction: column;
    min-width: 0;
    /* Narrower than the editor's text column (screen minus the field's gutters), so Editor.js keeps it inside. */
    max-width: calc(100vw - 6.4rem);
    /* max-content, not auto: Editor.js sets both top and bottom on this box. */
    height: max-content;
    min-height: var(--height);
  }

  .ce-popover--inline:not(.ce-popover--nested) > .ce-popover__container > .ce-popover__items {
    flex-wrap: wrap;
    row-gap: ${s(1)};
  }

  /* A menu of the toolbar (Convert to, Colour) opens below the toolbar, also when it has two rows. */
  .ce-popover--inline .ce-popover--nested-level-1 .ce-popover__container {
    top: calc(100% + 3px);
  }

  /* 2.5: inline formatting (colour, annotations). */
  .mex-editor {
    /* 2.5: highlights keep the text colour of the theme; token colours come from PaletteStyles. */
    .ce-block mark[data-mex-highlight] {
      color: inherit;
      padding: 0 1px;
      border-radius: 2px;
      box-decoration-break: clone;
      -webkit-box-decoration-break: clone;
    }

    /* 2.5: inline annotations (abbreviation, glossary, ...) are marked with a dotted underline. */
    .ce-block span[data-mex-annotation] {
      text-decoration: underline dotted ${c('primary600')};
      text-decoration-thickness: 2px;
      text-underline-offset: 3px;
    }

    .mex-annotation-form {
      max-width: min(32rem, calc(100vw - 4rem));
    }

    .mex-annotation-form__row {
      display: flex;
      flex-direction: column;
      gap: ${s(1)};
      font-size: ${f(1)};
      font-weight: 600;
      color: ${c('neutral800')};
    }

    .mex-annotation-form__error {
      margin: 0;
      color: ${c('danger600')};
      font-size: ${f(1)};
    }

    .mex-annotation-form__buttons {
      display: flex;
      justify-content: flex-end;
      flex-wrap: wrap;
      gap: ${s(2)};
    }

    .mex-annotation-form__apply,
    .mex-annotation-form__remove {
      min-height: 3.2rem;
      padding: 0 ${s(3)};
      border-radius: ${radius};
      font-size: ${f(1)};
      font-weight: 600;
      cursor: pointer;
    }

    /* 2.7.8: the DS default button tokens (white on primary in both themes; neutral0 was dark text
       on primary in dark mode). */
    .mex-annotation-form__apply {
      border: 1px solid ${c('buttonPrimary600')};
      background: ${c('buttonPrimary600')};
      color: ${c('buttonNeutral0')};

      &:hover {
        border-color: ${c('buttonPrimary500')};
        background: ${c('buttonPrimary500')};
      }
    }

    .mex-annotation-form__remove {
      border: 1px solid ${c('neutral200')};
      background: ${c('neutral0')};
      color: ${c('neutral800')};
    }

    .mex-annotation-form__apply:focus-visible,
    .mex-annotation-form__remove:focus-visible {
      outline: 2px solid ${c('primary600')};
      outline-offset: 2px;
    }
  }
`;

export default editorStyles;
