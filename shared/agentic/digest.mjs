/**
 * `renderDigest` (2.16) with the optional Magic Agentic Web key (2.21).
 *
 * Without the `agentic` option the result is exactly the 2.16 digest (`buildDigest`). With
 * `agentic: true` or an object of agentic options (`document`, `baseUrl`, `actionHosts`,
 * `publicActions`, `labels`, `now`) the digest gets `agentic`: the MAW 1.0 document of the same
 * value (`renderAgentic`), built from the same digest so both always agree.
 *
 * No dependencies; runs in browsers, edge runtimes and Node.
 */

import { isPlainObject } from '../editor-data.mjs';
import { buildDigest } from '../render/digest.mjs';
import { renderAgentic } from './document.mjs';

/**
 * Builds the digest of a stored field value.
 * @param {unknown} value - Stored field value (or a `?mex=json` value).
 * @param {object} [options] - Render options plus `wordsPerMinute` and, 2.21, `agentic`.
 * @param {{ markdown?: object, text?: object, tree?: object }} [perFormat] - Internal per-format options (server).
 * @param {{ extra?: Record<string, Function>, offers?: Function }} [internal] - Internal agentic hooks (server).
 * @returns {object} Digest (with `agentic` only when the option is set).
 */
export const renderDigest = (value, options = {}, perFormat = {}, internal = {}) => {
  const base = isPlainObject(options) ? options : {};
  const digest = buildDigest(value, base, perFormat);
  const agentic = base.agentic;
  if (agentic !== true && !isPlainObject(agentic)) return digest;
  const { agentic: _ignored, ...rest } = base;
  const agenticOptions = isPlainObject(agentic) ? { ...rest, ...agentic } : rest;
  return { ...digest, agentic: renderAgentic(value, agenticOptions, { ...internal, digest, perFormat }) };
};
