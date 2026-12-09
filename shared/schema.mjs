/**
 * JSON Schema (draft 2020-12) of a stored Magic Editor X value.
 *
 * It mirrors `BLOCK_POLICIES` in `sanitize-policy.mjs`: every key the policy
 * writes is described here, and `tests/schema.test.mjs` fails when the two
 * drift apart. `scripts/build-schema.mjs` writes the published file
 * `schema/magic-editor-x.schema.json` from `buildEditorSchema()`.
 */

import { BUILT_IN_MARKER, MARKED_BLOCKS, AGENTIC_TUNE_PRESENTATIONS } from './sanitize-policy.mjs';
import { BUTTON_ACTIONS } from './agentic/constants.mjs';
import { FIELD_KEY_PATTERN } from './field-identity.mjs';
import { PROVENANCE_ORIGINS, PROVENANCE_SOURCES } from './provenance.mjs';
import { TABLE_ALIGNS, TABLE_LIMITS } from './table.mjs';
import { COMPONENT_ATTRIBUTE, COMPONENT_LIMITS, COMPONENT_UID } from './components.mjs';
import {
  COLUMNS_GAPS,
  COLUMNS_LAYOUT_NAMES,
  COLUMNS_LIMITS,
  COLUMNS_VALIGNS,
  COLUMN_ID,
  COLUMN_ITEM_TYPES,
  COLUMN_LIST_STYLES,
} from './columns.mjs';

export const SCHEMA_ID = 'https://schero94.github.io/Magic-Editor-X/schema/magic-editor-x.schema.json';

const str = (maxLength) => (maxLength ? { type: 'string', maxLength } : { type: 'string' });
const html = { $ref: '#/$defs/inlineHtml' };
const url = { $ref: '#/$defs/url' };
const bool = { type: 'boolean' };
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const enumOf = (...values) => ({ type: 'string', enum: values });
const COUNTER_TYPES = ['numeric', 'lower-roman', 'upper-roman', 'lower-alpha', 'upper-alpha'];
const focalPoint = { $ref: '#/$defs/focalPoint' };
const marker = {
  type: 'integer',
  minimum: 1,
  description:
    'Built-in block marker (2.3: 1). Tells the built-in block apart from a custom block created before 2.3 under the same name.',
};
const JSON_TYPES = { array: 'array', object: 'object', string: 'string' };

/**
 * `if` condition of a `MARKED_BLOCKS` type: the marker, or exactly the built-in
 * shape (only its keys, the anchor key with its type). Mirrors `isBuiltInBlock`.
 * @param {string} type - Block type.
 * @returns {object} Schema of the block.
 */
const markedCondition = (type) => {
  const { keys, anchor } = MARKED_BLOCKS[type];
  const shape = {
    properties: Object.fromEntries(
      keys.map((key) => [key, anchor && anchor[0] === key ? { type: JSON_TYPES[anchor[1]] } : {}])
    ),
    additionalProperties: false,
    ...(anchor ? { required: [anchor[0]] } : {}),
  };
  return {
    properties: {
      type: { const: type },
      data: {
        type: 'object',
        anyOf: [{ required: [BUILT_IN_MARKER], properties: { [BUILT_IN_MARKER]: marker } }, shape],
      },
    },
    required: ['type', 'data'],
  };
};

/**
 * Closed object schema.
 * @param {Record<string, object>} properties - Properties.
 * @param {string[]} [required] - Required keys.
 * @param {string} [description] - Description.
 * @returns {object} Schema.
 */
const obj = (properties, required = [], description) => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

/**
 * Data schema per built-in block type. Keys equal `BLOCK_POLICIES`.
 * Required keys are those the policy always writes.
 */
export const BLOCK_DATA_SCHEMAS = Object.freeze({
  paragraph: obj({ text: html }, ['text']),
  header: obj({ text: html, level: int(1, 6) }, ['text', 'level']),
  quote: obj({ text: html, caption: html, alignment: enumOf('left', 'center') }, [
    'text',
    'caption',
    'alignment',
  ]),
  list: obj(
    {
      style: enumOf('ordered', 'unordered', 'checklist'),
      items: { type: 'array', items: { $ref: '#/$defs/listItem' } },
      meta: obj({ start: int(0, 100000), counterType: enumOf(...COUNTER_TYPES) }),
    },
    ['style', 'items']
  ),
  checklist: obj(
    { items: { type: 'array', items: obj({ text: html, checked: bool }, ['text', 'checked']) } },
    ['items']
  ),
  warning: obj({ title: html, message: html }, ['title', 'message']),
  alert: obj(
    {
      type: enumOf('primary', 'secondary', 'info', 'success', 'warning', 'danger', 'light', 'dark'),
      align: enumOf('left', 'center', 'right'),
      message: html,
    },
    ['type', 'align', 'message']
  ),
  toggle: obj(
    {
      text: html,
      status: enumOf('open', 'closed'),
      fk: str(64),
      items: {
        ...int(0, 5000),
        description: 'Number of blocks right after the toggle that form its content.',
      },
    },
    ['text', 'status', 'items']
  ),
  code: obj({ code: str(500000) }, ['code']),
  codeFlask: obj(
    {
      code: str(500000),
      language: { type: 'string', pattern: '^[a-zA-Z0-9+#-]{1,32}$' },
      showlinenumbers: bool,
      filename: {
        ...str(200),
        minLength: 1,
        description:
          'Optional file name label shown above the code (plain text, no control characters; 2.4). Omitted when empty.',
      },
    },
    ['code', 'language']
  ),
  raw: obj(
    {
      html: {
        ...str(500000),
        description: 'Raw HTML, sanitised or emptied according to the `rawHtml` option.',
      },
    },
    ['html']
  ),
  table: obj(
    {
      withHeadings: { ...bool, description: 'The first row is a header row.' },
      stretched: bool,
      content: {
        type: 'array',
        maxItems: TABLE_LIMITS.rows,
        items: { type: 'array', maxItems: TABLE_LIMITS.cols, items: html },
        description:
          'Rows of cells. With `merges` the grid is rectangular and the cells a merge covers are empty strings.',
      },
      headerColumn: {
        ...bool,
        description: '2.4: the first column is a header column (only written when true).',
      },
      align: {
        type: 'array',
        maxItems: TABLE_LIMITS.cols,
        items: { enum: [...TABLE_ALIGNS, null] },
        description: '2.4: alignment per column (null = not set); trailing nulls are removed.',
      },
      merges: {
        type: 'array',
        maxItems: TABLE_LIMITS.merges,
        description:
          '2.4: merged cells, sorted by row and column. Inside the grid, never overlapping, at least two cells, never from the header row into the body.',
        items: obj(
          {
            row: int(0, TABLE_LIMITS.rows - 1),
            col: int(0, TABLE_LIMITS.cols - 1),
            rowspan: int(1, TABLE_LIMITS.rows),
            colspan: int(1, TABLE_LIMITS.cols),
          },
          ['row', 'col', 'rowspan', 'colspan']
        ),
      },
      caption: { ...html, description: '2.4: table caption (inline HTML, only written when not empty).' },
    },
    ['withHeadings', 'stretched', 'content']
  ),
  image: obj(
    {
      file: obj(
        {
          url,
          id: { type: ['integer', 'string'], description: 'Media Library file id.' },
          documentId: str(64),
          alt: { ...str(500), description: 'Alternative text.' },
          mime: str(500),
          name: str(500),
          hash: str(500),
          ext: str(500),
          width: { type: 'number' },
          height: { type: 'number' },
          size: { type: 'number' },
          formats: {
            type: 'object',
            description: 'Media Library formats (thumbnail, small, medium, large) for responsive images.',
            additionalProperties: { $ref: '#/$defs/mediaFormat' },
          },
        },
        ['url']
      ),
      caption: html,
      withBorder: bool,
      withBackground: bool,
      stretched: bool,
      decorative: {
        type: 'boolean',
        description: 'True when the image is decorative (rendered with an empty alt).',
      },
      focalPoint,
    },
    ['file', 'caption', 'withBorder', 'withBackground', 'stretched']
  ),
  simpleImage: obj(
    {
      url,
      caption: html,
      withBorder: bool,
      withBackground: bool,
      stretched: bool,
      alt: str(500),
      decorative: {
        type: 'boolean',
        description: 'True when the image is decorative (rendered with an empty alt).',
      },
    },
    ['url', 'caption', 'withBorder', 'withBackground', 'stretched']
  ),
  gallery: obj(
    {
      images: {
        type: 'array',
        maxItems: 50,
        items: obj(
          {
            file: { $ref: '#/$defs/imageFile' },
            caption: html,
            decorative: {
              type: 'boolean',
              description: 'True when the image is decorative (rendered with an empty alt).',
            },
            focalPoint,
          },
          ['file', 'caption']
        ),
      },
      layout: { ...enumOf('grid', 'carousel'), description: 'Layout hint for frontends.' },
      columns: { ...int(1, 6), description: 'Columns of the grid layout (hint).' },
      caption: html,
      _mex: marker,
    },
    ['images', 'layout', 'columns', 'caption', '_mex']
  ),
  video: obj(
    {
      file: { $ref: '#/$defs/mediaFile' },
      poster: { $ref: '#/$defs/imageFile' },
      title: str(200),
      caption: html,
      loop: bool,
      muted: bool,
      tracks: { type: 'array', maxItems: 8, items: { $ref: '#/$defs/mediaTrack' } },
      _mex: marker,
    },
    ['file', 'title', 'caption', 'loop', 'muted', 'tracks', '_mex']
  ),
  audio: obj(
    {
      file: { $ref: '#/$defs/mediaFile' },
      title: str(200),
      caption: html,
      loop: bool,
      tracks: { type: 'array', maxItems: 8, items: { $ref: '#/$defs/mediaTrack' } },
      _mex: marker,
    },
    ['file', 'title', 'caption', 'loop', 'tracks', '_mex']
  ),
  linkTool: obj(
    {
      link: url,
      meta: obj(
        { title: str(500), description: str(2000), site_name: str(200), image: obj({ url }, ['url']) },
        ['title', 'description']
      ),
    },
    ['link', 'meta']
  ),
  attaches: obj(
    {
      file: obj(
        {
          url,
          id: { type: ['integer', 'string'], description: 'Media Library file id (2.5).' },
          documentId: str(64),
          name: str(255),
          extension: str(16),
          size: { type: 'number' },
          title: str(255),
        },
        ['url']
      ),
      title: str(255),
    },
    ['file', 'title']
  ),
  embed: obj(
    {
      service: { type: 'string', pattern: '^([a-zA-Z0-9_-]{1,40})?$' },
      source: url,
      embed: url,
      width: int(1, 10000),
      height: int(1, 10000),
      caption: html,
    },
    ['service', 'source', 'embed', 'caption']
  ),
  personality: obj({ name: str(500), description: str(2000), link: url, photo: url }, [
    'name',
    'description',
    'link',
    'photo',
  ]),
  button: obj(
    {
      text: str(200),
      link: url,
      style: enumOf('primary', 'secondary', 'outline', 'ghost', 'danger', 'success'),
      openInNewTab: bool,
    },
    ['text', 'link', 'style', 'openInNewTab']
  ),
  delimiter: obj({}),
  paywall: obj(
    {
      _mex: marker,
      offer: {
        ...str(64),
        pattern: '^[a-z0-9][a-z0-9-]{0,63}$',
        description:
          '2.21: id of the paywall offer shown to callers without access (config `paywall.offers`).',
      },
    },
    ['_mex'],
    'Paywall break (2.20): the free preview ends here. Callers that are not entitled get the blocks before it.'
  ),
  sponsored: obj(
    {
      _mex: marker,
      campaignId: {
        ...str(64),
        pattern: '^([a-z0-9][a-z0-9-]{0,63})?$',
        description: 'Public campaign id; empty for none.',
      },
      advertiser: {
        ...str(200),
        description: 'Who pays for the placement (required for the block to render).',
      },
      advertiserUrl: url,
      sponsor: {
        ...str(200),
        description: 'Brand shown when it differs from the advertiser; empty for none.',
      },
      disclosure: { ...str(120), description: 'Disclosure label; empty renders "Sponsored".' },
      headline: { ...str(300), description: 'Public headline (required for the block to render).' },
      description: str(2000),
      product: { ...str(200), description: 'Product or service name; empty for none.' },
      url: {
        ...url,
        description: 'Landing page (http, https or a site-relative path); rendered with rel="sponsored".',
      },
      cta: { ...str(120), description: 'Call to action; empty renders "Learn more".' },
      image: obj({ url, alt: str(300) }, ['url', 'alt']),
      offer: obj(
        {
          amount: { ...str(17), pattern: '^\\d{1,12}(\\.\\d{1,4})?$' },
          currency: { ...str(3), pattern: '^[A-Z]{3}$' },
          billingModel: enumOf('one_time', 'subscription'),
          interval: enumOf('day', 'week', 'month', 'year'),
        },
        ['amount', 'currency', 'billingModel'],
        'Optional public price (decimal string; rendered in integer minor units).'
      ),
      language: str(35),
      categories: { type: 'array', maxItems: 10, items: str(80) },
      topics: { type: 'array', maxItems: 20, items: str(80) },
      startsAt: { ...str(40), description: 'ISO 8601 start; empty for none.' },
      endsAt: { ...str(40), description: 'ISO 8601 end; empty for none.' },
      status: enumOf('active', 'inactive'),
      affiliate: bool,
      affiliateDisclosure: str(300),
      termsUrl: url,
    },
    [
      '_mex',
      'campaignId',
      'advertiser',
      'advertiserUrl',
      'sponsor',
      'disclosure',
      'headline',
      'description',
      'product',
      'url',
      'cta',
      'language',
      'categories',
      'topics',
      'startsAt',
      'endsAt',
      'status',
      'affiliate',
      'affiliateDisclosure',
      'termsUrl',
    ],
    'Sponsored content (2.23): a disclosed advertisement. Renders only while status is active and the current time is inside startsAt and endsAt. Budgets, targeting and billing are not part of the block.'
  ),
  toc: obj(
    {
      title: { ...str(200), description: 'Plain-text title; empty for none.' },
      minLevel: { ...int(1, 6), description: 'Lowest heading level listed (at most maxLevel).' },
      maxLevel: { ...int(1, 6), description: 'Highest heading level listed.' },
      style: enumOf('ordered', 'unordered'),
      _mex: marker,
    },
    ['title', 'minLevel', 'maxLevel', 'style', '_mex'],
    'Table of contents. The entries are built from the headings when the content is rendered.'
  ),
  math: obj(
    {
      tex: {
        ...str(10000),
        description:
          'TeX source of the formula (only the source is stored). Renderers output MathML with `options.math`, else the source between \\[ \\] delimiters.',
      },
      display: {
        ...bool,
        description: 'Display style (default true); false renders the formula in text style.',
      },
      _mex: marker,
    },
    ['tex', 'display', '_mex'],
    'Math block (2.4).'
  ),
  component: obj(
    {
      uid: {
        type: 'string',
        pattern: `^(${COMPONENT_UID.source.slice(1, -1)})?$`,
        description:
          'Uid of the Content-Type Builder component (category.name); empty when invalid. The field option allowedComponents lists the uids editors may insert.',
      },
      values: {
        type: 'object',
        maxProperties: COMPONENT_LIMITS.attributes,
        propertyNames: { pattern: COMPONENT_ATTRIBUTE.source },
        additionalProperties: {
          anyOf: [{ ...str(COMPONENT_LIMITS.text) }, { type: 'number' }, bool],
        },
        description:
          'Attribute values (plain text, numbers, booleans; never HTML). Checked against the current component schema on save: unknown attributes are dropped, values are coerced to their type.',
      },
      _mex: marker,
    },
    ['uid', 'values', '_mex'],
    'Component block (2.6): a Content-Type Builder component with scalar attributes. Renderers output nothing unless the site passes `componentBlocks[uid]`.'
  ),
  columns: obj(
    {
      columns: {
        type: 'array',
        minItems: COLUMNS_LIMITS.minColumns,
        maxItems: COLUMNS_LIMITS.maxColumns,
        description:
          'Columns in reading order (also the order when renderers stack them on narrow screens). Ids are unique inside the block and stay the same while it is edited.',
        items: obj(
          {
            id: { type: 'string', pattern: COLUMN_ID.source },
            items: {
              type: 'array',
              maxItems: COLUMNS_LIMITS.items,
              items: obj(
                {
                  id: { type: 'string', pattern: COLUMN_ID.source },
                  type: enumOf(...COLUMN_ITEM_TYPES),
                  text: { ...html, description: 'Inline HTML of the item.' },
                  level: { ...int(1, 6), description: 'Heading level (heading items only, default 3).' },
                  style: {
                    ...enumOf(...COLUMN_LIST_STYLES),
                    description:
                      'List style (list items only). Consecutive list items of one style render as one list.',
                  },
                },
                ['id', 'type', 'text']
              ),
            },
          },
          ['id', 'items']
        ),
      },
      layout: {
        ...enumOf(...COLUMNS_LAYOUT_NAMES.filter((name) => name !== 'equal')),
        description:
          'Width preset (only written when not equal): wide-left / wide-right (2 or 3 columns), wide-center (3 columns).',
      },
      gap: {
        ...enumOf(...COLUMNS_GAPS.filter((name) => name !== 'medium')),
        description: 'Space between columns (default medium).',
      },
      valign: {
        ...enumOf(...COLUMNS_VALIGNS.filter((name) => name !== 'top')),
        description: 'Vertical alignment of the columns (default top).',
      },
      _mex: marker,
    },
    ['columns', '_mex'],
    'Columns block (2.6): 2 to 4 columns of paragraphs, headings and list items. No nested blocks.'
  ),
  synced: obj(
    {
      ref: {
        type: 'string',
        pattern: '^([a-z0-9]{1,64})?$',
        description:
          'documentId of the synced block source (Settings > Templates). Only the reference is stored; `?mex=` output and the renderers (`options.synced`) expand it. Empty when invalid.',
      },
      _mex: marker,
    },
    ['ref', '_mex'],
    'Synced block: a reference to shared content that is edited in one place.'
  ),
});

/** Keys described by the schema that the current policy may not write yet (forward compatible). */
export const SCHEMA_ONLY_KEYS = Object.freeze({});

/**
 * Builds the published schema.
 * @returns {object} JSON Schema document.
 */
export const buildEditorSchema = () => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: SCHEMA_ID,
  title: 'Magic Editor X field value',
  description:
    'Editor.js document stored by a Magic Editor X 2.x field after server-side sanitising. Values written by 1.x are normalised to this shape on the next save. Custom blocks (any other `type`) have object data.',
  type: 'object',
  properties: {
    time: { type: 'integer', minimum: 0 },
    blocks: { type: 'array', maxItems: 5000, items: { $ref: '#/$defs/block' } },
    version: str(32),
    fieldKey: {
      type: 'string',
      pattern: FIELD_KEY_PATTERN.source,
      description:
        'Since 2.4: stable identity of a value inside a repeatable component or dynamic zone (random, URL-safe). Set by the server on save; renderers ignore it. Absent on top-level fields.',
    },
    provenance: {
      type: 'object',
      description:
        'Since 2.30 (only where the site turned on `provenance.enabled`): how AI contributed to the text. `origin` human, ai-assisted or ai-generated; `editoriallyReviewed` and `reviewedAt` (date) when a person reviewed it; `updatedAt` and `updatedBy` (editor, ai or agent) say when and through which path the record last changed. No personal data.',
      properties: {
        origin: { type: 'string', enum: [...PROVENANCE_ORIGINS] },
        editoriallyReviewed: { type: 'boolean' },
        reviewedAt: { type: 'string', format: 'date', maxLength: 10 },
        updatedAt: { type: 'string', format: 'date-time', maxLength: 30 },
        updatedBy: { type: 'string', enum: [...PROVENANCE_SOURCES] },
      },
      required: ['origin', 'editoriallyReviewed'],
      additionalProperties: false,
    },
  },
  required: ['time', 'blocks', 'version'],
  additionalProperties: false,
  $defs: {
    inlineHtml: {
      type: 'string',
      description:
        'Inline HTML limited to b, strong, i, em, u, s, mark, code, a, br, span, sub, sup with the attributes of the sanitising policy. Internal links carry data-mex-uid, data-mex-document-id and data-mex-locale; mentions (inline entry references) also data-mex-mention="true". Inline math (2.4): <span data-mex-math="true">TeX source</span> (text only). Footnote markers (2.4): <sup data-mex-footnote="id" data-mex-note="inline HTML of the note">n</sup> (the note follows the same rules without footnotes and entry references; the marker text is a placeholder). Since 2.5: text colour <span data-mex-color="token"> and highlight <mark data-mex-highlight="token"> (token /^[a-z][a-z0-9-]{0,31}$/ from the configured palette, never a style), inline annotations <span data-mex-annotation="name" data-mex-a-<key>="value"> (name /^[a-z][a-z0-9-]{1,39}$/, at most 8 values of at most 1000 characters; the attribute schema of a registered annotation is annotationJsonSchema(definition) from magic-editor-x/blocks), and plain <sup>/<sub>.',
    },
    url: {
      type: 'string',
      maxLength: 2048,
      description: 'http(s), mailto, tel or site-relative URL; empty when the stored URL was not allowed.',
    },
    mediaFormat: {
      type: 'object',
      properties: { url, width: { type: 'number' }, height: { type: 'number' } },
      additionalProperties: true,
    },
    focalPoint: obj(
      {
        x: { type: 'number', minimum: 0, maximum: 1, description: 'From the left edge, two decimals.' },
        y: { type: 'number', minimum: 0, maximum: 1, description: 'From the top edge, two decimals.' },
      },
      ['x', 'y'],
      'Focal point of the image (0..1). Media Library formats are resized, not cropped, so it applies to every format.'
    ),
    mediaFile: obj(
      {
        url,
        id: { type: ['integer', 'string'], description: 'Media Library file id.' },
        documentId: str(64),
        mime: str(500),
        name: str(500),
        hash: str(500),
        ext: str(500),
        width: { type: 'number' },
        height: { type: 'number' },
        size: { type: 'number' },
      },
      ['url'],
      'Media Library file (video, audio or WebVTT track).'
    ),
    imageFile: obj(
      {
        url,
        id: { type: ['integer', 'string'], description: 'Media Library file id.' },
        documentId: str(64),
        alt: { ...str(500), description: 'Alternative text.' },
        mime: str(500),
        name: str(500),
        hash: str(500),
        ext: str(500),
        width: { type: 'number' },
        height: { type: 'number' },
        size: { type: 'number' },
        formats: {
          type: 'object',
          description: 'Media Library formats (thumbnail, small, medium, large) for responsive images.',
          additionalProperties: { $ref: '#/$defs/mediaFormat' },
        },
      },
      ['url'],
      'Media Library image file.'
    ),
    mediaTrack: obj(
      {
        file: { $ref: '#/$defs/mediaFile' },
        kind: enumOf('captions', 'subtitles', 'descriptions', 'chapters'),
        srclang: { type: 'string', pattern: '^([A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3})?$' },
        label: str(100),
        default: bool,
      },
      ['file', 'kind', 'srclang', 'label'],
      'WebVTT text track from the Media Library.'
    ),
    listItem: {
      anyOf: [
        { type: 'string', description: 'Legacy list item (inline HTML).' },
        obj(
          {
            content: html,
            meta: obj({ checked: bool, start: int(0, 100000), counterType: enumOf(...COUNTER_TYPES) }),
            items: { type: 'array', items: { $ref: '#/$defs/listItem' } },
          },
          ['content', 'items']
        ),
      ],
    },
    tunes: obj({
      alignmentTune: obj({ alignment: enumOf('left', 'center', 'right', 'justify') }, ['alignment']),
      textVariant: enumOf('', 'call-out', 'citation', 'details'),
      indentTune: obj({ indentLevel: int(0, 10) }, ['indentLevel']),
      // 2.21: Magic Agentic Web hints (descriptive only; see docs/guides/agentic-web.md).
      agenticTune: obj({
        presentation: enumOf(...AGENTIC_TUNE_PRESENTATIONS),
        action: enumOf(...BUTTON_ACTIONS),
      }),
    }),
    block: {
      type: 'object',
      properties: {
        id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        type: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' },
        data: { type: 'object' },
        tunes: { $ref: '#/$defs/tunes' },
      },
      required: ['id', 'type', 'data'],
      additionalProperties: false,
      allOf: Object.keys(BLOCK_DATA_SCHEMAS).map((type) => ({
        // `MARKED_BLOCKS` types (2.3, math 2.4, component 2.5): data without the marker or the exact shape is custom block data.
        if: MARKED_BLOCKS[type]
          ? markedCondition(type)
          : { properties: { type: { const: type } }, required: ['type'] },
        then: { properties: { data: { $ref: `#/$defs/data_${type}` } } },
      })),
    },
    ...Object.fromEntries(
      Object.entries(BLOCK_DATA_SCHEMAS).map(([type, schema]) => [`data_${type}`, schema])
    ),
  },
});
