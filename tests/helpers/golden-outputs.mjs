/**
 * Golden outputs (Magic Agentic Web, 2.21): every public output format of a fixed set of stored
 * values, so a change that alters existing output (instead of adding a new, opt-in one) fails a
 * test. `tests/golden-outputs.test.mjs` compares `goldenOutputs()` with the committed
 * `tests/fixtures/golden/outputs.json`, which was written from the 2.20.0 renderers before the
 * agentic layer existed. Regenerate only for an intended output change:
 * `node tests/helpers/golden-outputs.mjs --write`.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  renderHtml,
  renderText,
  renderMarkdown,
  renderDigest,
  renderStrapiBlocks,
} from '../../shared/render/index.mjs';
import { renderResolved } from '../../shared/resolve-references.mjs';
import { XSS, xssDocument } from './xss-corpus.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const GOLDEN_FILE = path.resolve(here, '../fixtures/golden/outputs.json');

const fixture = (name) => JSON.parse(readFileSync(path.resolve(here, '../fixtures', name), 'utf8'));
const para = (id, text) => ({ id, type: 'paragraph', data: { text } });
const head = (id, text, level = 2) => ({ id, type: 'header', data: { text, level } });

/**
 * The stored values of the golden set (synthetic content only).
 * @returns {Record<string, unknown>} Values by name.
 */
export const goldenValues = () => ({
  allBlocks: fixture('editor-2x-all-blocks.json'),
  legacyString: readFileSync(path.resolve(here, '../fixtures/editor-1x-string.json'), 'utf8'),
  xss: xssDocument(XSS.slice(0, 12).join(' ')),
  paywallBreak: {
    time: 1,
    version: '2.31.7',
    blocks: [
      head('g1', 'Why the harbour moved'),
      para('g2', 'The old harbour silted up in the 1890s.'),
      { id: 'g3', type: 'paywall', data: { _mex: 1 } },
      para('g4', 'Hidden part with <a href="https://hidden.example.test/x">a link</a>.'),
    ],
  },
  teaserValue: {
    time: 1,
    version: '2.31.7',
    blocks: [head('t1', 'Teaser heading'), para('t2', 'Free preview text.')],
    paywall: { gated: true, marker: '…', preview: { blocks: 2, words: 5 }, continueUrl: '/articles/harbour' },
  },
  faqAndTable: {
    time: 1,
    version: '2.31.7',
    blocks: [
      { id: 'q1', type: 'toggle', data: { text: 'Is it free?', status: 'open', items: 1 } },
      para('q2', 'Yes, the first chapter is free.'),
      {
        id: 'tb',
        type: 'table',
        data: {
          withHeadings: true,
          content: [
            ['Plan', 'Price'],
            ['Basic', 'EUR 4.99'],
          ],
        },
      },
      { id: 'bt', type: 'button', data: { text: 'Book a call', link: 'https://example.test/book' } },
      {
        id: 'at',
        type: 'attaches',
        data: { file: { url: 'https://example.test/r.pdf', name: 'r.pdf', size: 2048 }, title: 'Report' },
      },
    ],
  },
  empty: { time: 1, version: '2.31.7', blocks: [] },
});

/** Render option sets applied to every value. */
const OPTION_SETS = {
  default: {},
  headingIds: { headingIds: true },
  teaser: { teaser: true, paywall: { blocks: 1 } },
};

/**
 * Every output of the golden set.
 * @param {(value: unknown) => unknown} [mapValue] - Changes each stored value first (2.30: adds an
 *   AI provenance record, which must change no output without the `provenance` option).
 * @returns {Record<string, unknown>} Output by `<value>/<options>/<format>`.
 */
export const goldenOutputs = (mapValue = (value) => value) => {
  const out = {};
  for (const [name, stored] of Object.entries(goldenValues())) {
    const value = mapValue(stored);
    for (const [set, options] of Object.entries(OPTION_SETS)) {
      const key = `${name}/${set}`;
      out[`${key}/html`] = renderHtml(value, options);
      out[`${key}/text`] = renderText(value, options);
      out[`${key}/markdown`] = renderMarkdown(value, options);
      out[`${key}/digest`] = renderDigest(value, options);
      out[`${key}/blocks`] = renderStrapiBlocks(value, options);
    }
    const object = typeof value === 'string' ? JSON.parse(value) : value;
    for (const format of ['html', 'text', 'markdown', 'json', 'blocks', 'digest'])
      out[`${name}/resolved/${format}`] = renderResolved(object, format);
  }
  return out;
};

if (process.argv.includes('--write')) {
  mkdirSync(path.dirname(GOLDEN_FILE), { recursive: true });
  writeFileSync(GOLDEN_FILE, `${JSON.stringify(goldenOutputs(), null, 1)}\n`);
  process.stdout.write(`wrote ${GOLDEN_FILE}\n`);
}
