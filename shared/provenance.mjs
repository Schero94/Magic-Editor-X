/**
 * AI provenance of a field value (2.30).
 *
 * A Magic Editor X value may carry `provenance`: how AI contributed to the text and whether a
 * person reviewed it. The record is part of the stored value (like `fieldKey`), so it travels with
 * the content through saves, history, imports and the Content API.
 *
 * - `origin`: `human` (written by people), `ai-assisted` (people's text with accepted AI or agent
 *   changes) or `ai-generated` (the text was largely produced by AI).
 * - `editoriallyReviewed` (boolean) and `reviewedAt` (`YYYY-MM-DD`, only when reviewed): a person
 *   reviewed the content and the publisher holds editorial responsibility. No names or ids are kept.
 * - `updatedAt` (ISO time) and `updatedBy` (`editor`, `ai` or `agent`): when and through which path
 *   the record last changed. The kind of change only, never a person.
 *
 * Rules: accepted AI or agent changes raise `origin` to at least `ai-assisted` and reset the
 * review (an AI change after sign-off needs a new review); nothing automatic ever lowers it. An
 * editor may lower it in the field's dialog (an explicit, newer decision).
 *
 * This module only records and describes; whether and how content must be labelled is for the
 * publisher to decide (see docs/guides/ai-provenance.md). Pure functions, no dependencies, so the
 * server, the admin bundle and the front-end helpers share the same rules.
 */

/** Origins in rising order of AI involvement. */
export const PROVENANCE_ORIGINS = Object.freeze(['human', 'ai-assisted', 'ai-generated']);
/** Paths that change a record: the editor in the field dialog, an accepted AI suggestion, an MCP agent. */
export const PROVENANCE_SOURCES = Object.freeze(['editor', 'ai', 'agent']);
/** Label positions in rendered output (the EU Code of Practice suggests the top of the text). */
export const PROVENANCE_POSITIONS = Object.freeze(['start', 'end']);
/** Longest label text (characters). */
export const PROVENANCE_LABEL_MAX = 200;

/**
 * Default label texts (English). Sites set their own, per locale if needed, in
 * `provenance.label.text` (for example `aiAssistedReviewed: { de: 'Mit KI erstellt, redaktionell geprüft' }`).
 */
export const DEFAULT_PROVENANCE_LABELS = Object.freeze({
  aiAssisted: 'Created with AI assistance.',
  aiAssistedReviewed: 'Created with AI assistance and reviewed by the editorial team.',
  aiGenerated: 'Generated with AI.',
  aiGeneratedReviewed: 'Generated with AI and reviewed by the editorial team.',
});

/** Label keys in the order of `DEFAULT_PROVENANCE_LABELS`. */
export const PROVENANCE_LABEL_KEYS = Object.freeze(Object.keys(DEFAULT_PROVENANCE_LABELS));

/**
 * IPTC Digital Source Type terms (NewsCodes, scheme of 2024-10-23) and the matching schema.org
 * `IPTCDigitalSourceEnumeration` members (schema.org V30.1). IPTC defines the terms for media; there
 * is no adopted term set for text, so these are the closest standard terms. `human` has no
 * schema.org member and is left out of structured data.
 */
export const DIGITAL_SOURCE_TYPES = Object.freeze({
  'ai-assisted': Object.freeze({
    iptc: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia',
    schemaOrg: 'https://schema.org/CompositeWithTrainedAlgorithmicMediaDigitalSource',
  }),
  'ai-generated': Object.freeze({
    iptc: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
    schemaOrg: 'https://schema.org/TrainedAlgorithmicMediaDigitalSource',
  }),
});

const RANK = Object.freeze({ human: 0, 'ai-assisted': 1, 'ai-generated': 2 });
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?Z$/;
const LOCALE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/;

/**
 * Plain object test (no dependency on editor-data.mjs, which imports this module).
 * @param {unknown} value - Value.
 * @returns {boolean} Result.
 */
const isPlainObject = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

/**
 * True for a real calendar date `YYYY-MM-DD` between 2000 and 2999.
 * @param {unknown} value - Candidate.
 * @returns {boolean} Result.
 */
const isDate = (value) => {
  if (typeof value !== 'string') return false;
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 2000 || year > 2999) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/**
 * True for an ISO time in UTC (`2026-12-09T10:00:00.000Z`) with a real date.
 * @param {unknown} value - Candidate.
 * @returns {boolean} Result.
 */
const isTime = (value) =>
  typeof value === 'string' &&
  TIME.test(value) &&
  isDate(value.slice(0, 10)) &&
  Number.isFinite(Date.parse(value));

/**
 * Whether a value is a known origin.
 * @param {unknown} value - Candidate.
 * @returns {boolean} Result.
 */
export const isProvenanceOrigin = (value) => typeof value === 'string' && PROVENANCE_ORIGINS.includes(value);

/**
 * Cleans a provenance record: known origin, boolean review, valid dates, known source; every other
 * key is dropped. `reviewedAt` is kept only while `editoriallyReviewed` is true.
 * @param {unknown} input - Record from a stored or submitted value.
 * @returns {{ origin: string, editoriallyReviewed: boolean, reviewedAt?: string, updatedAt?: string, updatedBy?: string } | null}
 *   Clean record, or null when there is none.
 */
export const cleanProvenance = (input) => {
  if (!isPlainObject(input) || !isProvenanceOrigin(input.origin)) return null;
  const out = { origin: input.origin, editoriallyReviewed: input.editoriallyReviewed === true };
  if (out.editoriallyReviewed && isDate(input.reviewedAt)) out.reviewedAt = input.reviewedAt;
  if (isTime(input.updatedAt)) out.updatedAt = input.updatedAt;
  if (typeof input.updatedBy === 'string' && PROVENANCE_SOURCES.includes(input.updatedBy))
    out.updatedBy = input.updatedBy;
  return out;
};

/**
 * The provenance record of a stored value (object or JSON string).
 * @param {unknown} value - Field value.
 * @returns {ReturnType<typeof cleanProvenance>} Record or null.
 */
export const provenanceOfValue = (value) => {
  let data = value;
  if (typeof data === 'string') {
    if (!data.includes('provenance')) return null;
    try {
      data = JSON.parse(data);
      if (typeof data === 'string') data = JSON.parse(data);
    } catch {
      return null;
    }
  }
  return isPlainObject(data) ? cleanProvenance(data.provenance) : null;
};

/**
 * Compares two origins.
 * @param {string|null|undefined} a - Origin (missing counts as `human`).
 * @param {string|null|undefined} b - Origin (missing counts as `human`).
 * @returns {number} Negative when `a` is lower, 0 when equal, positive when higher.
 */
export const compareOrigins = (a, b) => (RANK[a] || 0) - (RANK[b] || 0);

/**
 * ISO time of `now` (a Date, a number or an ISO string; default: the current time).
 * @param {unknown} now - Time.
 * @returns {string} ISO time in UTC.
 */
const isoOf = (now) => {
  const date = now instanceof Date ? now : new Date(now === undefined ? Date.now() : now);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date().toISOString();
};

/**
 * Time stamp of a change made from `before`: now, but always later than `before.updatedAt`. A
 * stored time ahead of this clock (another device's clock, an API client) therefore never makes
 * a later decision look older to the save guard.
 * @param {ReturnType<typeof cleanProvenance>} before - Record the change starts from.
 * @param {unknown} now - Time.
 * @returns {string} ISO time in UTC.
 */
const stampAfter = (before, now) => {
  const time = Date.parse(isoOf(now));
  const last = before && before.updatedAt ? Date.parse(before.updatedAt) : 0;
  return last >= time ? new Date(last + 1).toISOString() : new Date(time).toISOString();
};

/**
 * The record after an accepted AI or agent change: `origin` becomes at least `ai-assisted`
 * (`ai-generated` stays), a review is reset (an AI change after sign-off needs a new review), and
 * `updatedAt` is later than the current record's.
 * @param {unknown} current - Current record (or null).
 * @param {{ by?: 'ai'|'agent', now?: Date|number|string }} [options] - Source and time.
 * @returns {{ record: object, raised: boolean, reviewReset: boolean }} New record, whether the origin
 *   rose and whether a review was reset.
 */
export const markAiChange = (current, { by = 'ai', now } = {}) => {
  const before = cleanProvenance(current);
  const origin = before && compareOrigins(before.origin, 'ai-assisted') > 0 ? before.origin : 'ai-assisted';
  return {
    record: {
      origin,
      editoriallyReviewed: false,
      updatedAt: stampAfter(before, now),
      updatedBy: by === 'agent' ? 'agent' : 'ai',
    },
    raised: !before || compareOrigins(origin, before.origin) > 0,
    reviewReset: Boolean(before && before.editoriallyReviewed),
  };
};

/**
 * Today's date (`YYYY-MM-DD`) in the time zone of the running environment.
 * @param {Date|number|string} [now] - Time (default: now).
 * @returns {string} Date.
 */
export const localDate = (now) => {
  const date = now instanceof Date ? now : new Date(now === undefined ? Date.now() : now);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/**
 * The record an editor chose in the field dialog. A newly confirmed review gets today's date; a
 * review that stays confirmed keeps its date. `human` has no review. `updatedAt` is later than the
 * current record's.
 * @param {unknown} current - Current record (or null).
 * @param {{ origin: string, editoriallyReviewed?: boolean, now?: Date|number|string }} choice - Choice.
 * @returns {object|null} New record, or null for an unknown origin.
 */
export const editorChoice = (current, { origin, editoriallyReviewed = false, now } = {}) => {
  if (!isProvenanceOrigin(origin)) return null;
  const before = cleanProvenance(current);
  const reviewed = origin !== 'human' && editoriallyReviewed === true;
  const record = { origin, editoriallyReviewed: reviewed };
  if (reviewed)
    record.reviewedAt =
      before && before.editoriallyReviewed && before.reviewedAt ? before.reviewedAt : localDate(now);
  record.updatedAt = stampAfter(before, now);
  record.updatedBy = 'editor';
  return record;
};

/**
 * Whether two records say the same (origin, review and review date; times and sources ignored).
 * @param {unknown} a - Record.
 * @param {unknown} b - Record.
 * @returns {boolean} Result.
 */
export const sameProvenance = (a, b) => {
  const x = cleanProvenance(a);
  const y = cleanProvenance(b);
  if (!x || !y) return !x && !y;
  return (
    x.origin === y.origin &&
    x.editoriallyReviewed === y.editoriallyReviewed &&
    (x.reviewedAt || '') === (y.reviewedAt || '')
  );
};

/**
 * Which record a write keeps (server guard against silent downgrades): the record with the newer
 * `updatedAt` wins; a write without a record, or with an older one, keeps the stored record. A
 * record that says the same as the stored one is kept as written.
 * @param {unknown} incoming - Record of the write.
 * @param {unknown} stored - Stored record.
 * @returns {{ record: object|null, kept: boolean }} Record to store and whether the stored one was kept.
 */
export const resolveProvenance = (incoming, stored) => {
  const next = cleanProvenance(incoming);
  const before = cleanProvenance(stored);
  if (!before) return { record: next, kept: false };
  if (!next) return { record: before, kept: true };
  if (sameProvenance(next, before)) return { record: next, kept: false };
  const nextTime = next.updatedAt ? Date.parse(next.updatedAt) : 0;
  const beforeTime = before.updatedAt ? Date.parse(before.updatedAt) : 0;
  if (nextTime > beforeTime) return { record: next, kept: false };
  return { record: before, kept: true };
};

/**
 * Cleans one label text: plain text, whitespace collapsed, at most `PROVENANCE_LABEL_MAX` characters.
 * @param {unknown} value - Text.
 * @returns {string} Text ('' when unusable).
 */
const cleanText = (value) => {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ') // eslint-disable-line no-control-regex
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > PROVENANCE_LABEL_MAX ? '' : text;
};

/**
 * Whether a configured label text is valid: a string of 1 to 200 characters, or an object of
 * locale codes to such strings (at most 50).
 * @param {unknown} value - Configured text.
 * @returns {boolean} Result.
 */
export const isValidLabelText = (value) => {
  if (typeof value === 'string') return Boolean(cleanText(value));
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.length <= 50 &&
    entries.every(
      ([locale, text]) => LOCALE.test(locale) && typeof text === 'string' && Boolean(cleanText(text))
    )
  );
};

/**
 * Picks the text for a locale: the exact locale, then its language, then `en`, then the default.
 * @param {unknown} value - Configured text (string or locale object).
 * @param {string|null|undefined} locale - Content locale.
 * @param {string} fallback - Default text.
 * @returns {string} Text.
 */
const textFor = (value, locale, fallback) => {
  if (typeof value === 'string') return cleanText(value) || fallback;
  if (!isPlainObject(value)) return fallback;
  const lower = new Map(Object.entries(value).map(([key, text]) => [key.toLowerCase(), text]));
  const wanted = typeof locale === 'string' ? locale.toLowerCase() : '';
  const candidates = [wanted, wanted.split('-')[0], 'en'].filter(Boolean);
  for (const key of candidates) {
    const text = cleanText(lower.get(key));
    if (text) return text;
  }
  return fallback;
};

/**
 * Label key of a record (`aiAssisted`, `aiAssistedReviewed`, ...), or null for `human`.
 * @param {unknown} record - Record.
 * @returns {string|null} Key.
 */
export const labelKeyOf = (record) => {
  const clean = cleanProvenance(record);
  if (!clean || clean.origin === 'human') return null;
  const base = clean.origin === 'ai-generated' ? 'aiGenerated' : 'aiAssisted';
  return clean.editoriallyReviewed ? `${base}Reviewed` : base;
};

/**
 * The visible label of a record ('' for `human` or no record).
 * @param {unknown} record - Record.
 * @param {{ text?: object, locale?: string|null }} [options] - Configured texts and the content locale.
 * @returns {string} Label.
 */
export const provenanceLabel = (record, { text, locale } = {}) => {
  const key = labelKeyOf(record);
  if (!key) return '';
  const texts = isPlainObject(text) ? text : {};
  return textFor(texts[key], locale, DEFAULT_PROVENANCE_LABELS[key]);
};

/**
 * The output description of a value's record: what digests, MAW documents and structured data
 * carry, and the label for the renderers. Null when there is nothing to say.
 * @param {unknown} record - Record (from `provenanceOfValue`).
 * @param {{ label?: boolean, text?: object, locale?: string|null, position?: string }} [options] -
 *   Whether the visible label is on, its texts, the content locale and the label position.
 * @returns {{ origin: string, editoriallyReviewed: boolean, reviewedAt?: string, digitalSourceType?: string, label?: string, position?: 'start'|'end' } | null}
 *   Description.
 */
export const describeProvenance = (record, { label = false, text, locale, position } = {}) => {
  const clean = cleanProvenance(record);
  if (!clean) return null;
  const out = { origin: clean.origin, editoriallyReviewed: clean.editoriallyReviewed };
  if (clean.reviewedAt) out.reviewedAt = clean.reviewedAt;
  const source = DIGITAL_SOURCE_TYPES[clean.origin];
  if (source) out.digitalSourceType = source.iptc;
  const shown = label ? provenanceLabel(clean, { text, locale }) : '';
  if (shown) {
    out.label = shown;
    out.position = position === 'end' ? 'end' : 'start';
  }
  return out;
};

/**
 * The schema.org `digitalSourceType` of a description (`undefined` for `human`).
 * @param {{ origin?: string }|null|undefined} description - From `describeProvenance`.
 * @returns {string|undefined} schema.org enumeration member URL.
 */
export const schemaOrgSourceType = (description) => {
  const source = description && DIGITAL_SOURCE_TYPES[description.origin];
  return source ? source.schemaOrg : undefined;
};

/**
 * The label of a render option ('' when none), cleaned again (the option may come from site code).
 * @param {unknown} option - `options.provenance` of a renderer.
 * @returns {{ label: string, origin: string, position: 'start'|'end' }|null} Label.
 */
export const renderLabelOf = (option) => {
  if (!isPlainObject(option)) return null;
  const label = cleanText(option.label);
  if (!label) return null;
  return {
    label,
    origin: isProvenanceOrigin(option.origin) ? option.origin : 'ai-assisted',
    position: option.position === 'end' ? 'end' : 'start',
  };
};
