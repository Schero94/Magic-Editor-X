/**
 * Magic Editor X renderers (`magic-editor-x/render`): HTML, plain text,
 * Markdown and a framework-neutral render tree from a stored field value.
 * Framework-free, no dependencies, deterministic and safe for untrusted
 * stored content. The React and Vue components live in
 * `magic-editor-x/react` and `magic-editor-x/vue`.
 */

export { renderHtml } from './html.mjs';
export { renderTree } from './tree.mjs';
export { serializeNodes } from './nodes.mjs';
export { renderText } from './text.mjs';
export { renderMarkdown, escapeMarkdown } from './markdown.mjs';
// 2.16: agent-ready digest (Markdown, text, outline, stats, links, media, FAQ, schema.org hints).
export { DIGEST_VERSION, WORDS_PER_MINUTE } from './digest.mjs';
// 2.21: Magic Agentic Web (MAW 1.0): `renderDigest(value, { agentic })` adds the `agentic` key.
export { renderDigest } from '../agentic/digest.mjs';
export { renderAgentic } from '../agentic/document.mjs';
export { escapeHtml, inlineToHtml, inlineToText } from './inline.mjs';
export { DEFAULT_EMBED_HOSTS } from './common.mjs';
// 2.30: AI provenance of a value (the `provenance` render option and the digest/MAW key).
export {
  describeProvenance,
  provenanceOfValue,
  provenanceLabel,
  cleanProvenance,
  PROVENANCE_ORIGINS,
  DEFAULT_PROVENANCE_LABELS,
  DIGITAL_SOURCE_TYPES,
} from '../provenance.mjs';
export { enhanceCodeBlocks, copyText } from './dom.mjs';
export { isBlockId, isFieldPath, strapiSourceValue } from './source.mjs';
// 2.13: Strapi Blocks JSON for @strapi/blocks-react-renderer (same converter as `?mex=blocks`).
export { renderStrapiBlocks, BLOCKS_FALLBACKS, EXTENSION_PREFIX } from '../convert/to-strapi-blocks.mjs';
export {
  locateMessage,
  editViewUrl,
  requestLocate,
  LOCATE_MESSAGE_TYPE,
  LOCATED_MESSAGE_TYPE,
} from '../preview-locate.mjs';
