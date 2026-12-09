/**
 * JSON Schema (2020-12) of Magic Agentic Web 1.0, published as `schema/maw-1.0.schema.json`
 * (`magic-editor-x/schema/maw`) by `npm run schema`. A test validates every document the
 * renderers build against it.
 *
 * MAW 1.0 is an experimental Magic Editor X specification, not an adopted standard.
 */

import {
  MAW_VERSION,
  MAW_SCHEMA_ID,
  DOCUMENT_TYPES,
  BLOCK_TYPES,
  PRESENTATIONS,
  ACTION_TYPES,
  BILLING_MODELS,
  INTERVAL_UNITS,
  AVAILABILITY,
  ACCESS_STATUS,
  ACCESS_TYPES,
} from './constants.mjs';
import { PROVENANCE_ORIGINS, PROVENANCE_LABEL_MAX } from '../provenance.mjs';

const str = (max, extra = {}) => ({ type: 'string', maxLength: max, ...extra });
const enumOf = (values) => ({ type: 'string', enum: [...values] });
const nullable = (schema) => ({ anyOf: [schema, { type: 'null' }] });
const obj = (properties, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const ref = (name) => ({ $ref: `#/$defs/${name}` });
const list = (items, max) => ({ type: 'array', items, ...(max ? { maxItems: max } : {}) });

/** Availability values in output (editor values plus the computed `expired` and `scheduled`). */
const OUTPUT_AVAILABILITY = [...AVAILABILITY, 'expired', 'scheduled'];

/**
 * Builds the MAW 1.0 JSON Schema.
 * @returns {object} Schema.
 */
export const buildAgenticSchema = () => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: MAW_SCHEMA_ID,
  title: 'Magic Agentic Web 1.0 document',
  description:
    'Experimental Magic Editor X specification (not an adopted standard): a public, provider-independent semantic representation of one piece of content after access control. Presentation values are descriptive hints; consumers fall back to the text forms.',
  $ref: '#/$defs/document',
  $defs: {
    url: str(2048, {
      pattern: '^https?://',
      description: 'Absolute https URL (http only for local development hosts).',
    }),
    date: str(40, { pattern: '^\\d{4}-\\d{2}-\\d{2}' }),
    spec: obj(
      {
        name: { const: 'Magic Agentic Web' },
        url: ref('url'),
        status: { const: 'experimental' },
      },
      ['name', 'url', 'status']
    ),
    party: obj({ name: str(300), url: ref('url') }, ['name']),
    presentation: obj(
      { preferred: enumOf(PRESENTATIONS), alternatives: list(enumOf(PRESENTATIONS), PRESENTATIONS.length) },
      ['preferred', 'alternatives']
    ),
    action: obj(
      {
        type: enumOf(ACTION_TYPES),
        label: str(120, { minLength: 1 }),
        url: ref('url'),
        method: { const: 'GET' },
        requiresUserInteraction: { const: true },
        offerId: str(64),
        sponsored: { const: true, description: '2.23: the link of a sponsored content block.' },
      },
      ['type', 'label', 'url', 'method', 'requiresUserInteraction']
    ),
    price: obj(
      {
        amountMinor: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
        currency: str(3, { pattern: '^[A-Z]{3}$' }),
        decimal: str(32, { pattern: '^\\d+(\\.\\d{1,4})?$' }),
        text: str(40),
      },
      ['amountMinor', 'currency', 'decimal', 'text']
    ),
    image: obj(
      {
        url: ref('url'),
        alt: str(300),
        decorative: { const: true },
        caption: str(300),
        width: { type: 'integer', minimum: 1 },
        height: { type: 'integer', minimum: 1 },
      },
      ['url']
    ),
    offer: obj(
      {
        id: str(64, { pattern: '^[a-z0-9][a-z0-9-]{0,63}$' }),
        kind: enumOf(['access', 'product', 'service']),
        title: str(300, { minLength: 1 }),
        description: str(2000),
        price: ref('price'),
        billingModel: enumOf(BILLING_MODELS),
        billingInterval: obj(
          { unit: enumOf(INTERVAL_UNITS), count: { type: 'integer', minimum: 1, maximum: 36 } },
          ['unit', 'count']
        ),
        availability: enumOf(OUTPUT_AVAILABILITY),
        validFrom: ref('date'),
        validUntil: ref('date'),
        publisher: ref('party'),
        brand: str(200),
        sku: str(100),
        url: ref('url'),
        termsUrl: ref('url'),
        tax: obj({ included: { type: 'boolean' }, note: str(200) }),
        image: ref('image'),
        actionLabel: str(120),
        summary: str(600),
        text: str(4000),
      },
      ['kind', 'title', 'billingModel', 'availability', 'summary', 'text']
    ),
    sponsorship: obj(
      {
        paid: { const: true },
        advertiser: str(200, { minLength: 1 }),
        sponsor: str(200),
        disclosure: str(200, { minLength: 1 }),
        affiliate: { type: 'boolean' },
        affiliateDisclosure: str(300),
        campaignId: str(64),
        termsUrl: ref('url'),
        blockId: nullable(str(64)),
      },
      ['paid', 'advertiser', 'disclosure']
    ),
    block: {
      type: 'object',
      properties: {
        id: nullable(str(64)),
        type: enumOf(BLOCK_TYPES),
        presentation: ref('presentation'),
        text: { type: 'string' },
        actions: list(ref('action'), 20),
      },
      required: ['id', 'type', 'presentation', 'text'],
      description:
        'A semantic block. `text` is the plain-text fallback; the other keys depend on `type` (see docs/guides/agentic-web.md, "Block mapping").',
      allOf: [
        {
          if: { properties: { type: { const: 'offer' } } },
          then: { properties: { offer: ref('offer') }, required: ['offer'] },
        },
        {
          if: { properties: { type: { const: 'sponsoredContent' } } },
          then: {
            properties: {
              sponsorship: ref('sponsorship'),
              headline: str(300, { minLength: 1 }),
              description: str(2000),
              product: str(200),
              advertiserUrl: ref('url'),
              url: ref('url'),
              image: ref('image'),
              offer: ref('offer'),
              language: str(35),
              categories: list(str(80), 10),
              topics: list(str(80), 20),
              validFrom: ref('date'),
              validUntil: ref('date'),
            },
            required: ['sponsorship', 'headline', 'categories', 'topics'],
          },
        },
        {
          if: { properties: { type: { const: 'table' } } },
          then: {
            properties: {
              header: nullable(list({ type: 'string' })),
              rows: list(list({ type: 'string' })),
            },
            required: ['header', 'rows'],
          },
        },
        {
          if: { properties: { type: { const: 'image' } } },
          then: { properties: { url: ref('url') }, required: ['url'] },
        },
      ],
    },
    access: obj(
      {
        status: enumOf(ACCESS_STATUS),
        isAccessibleForFree: { type: 'boolean' },
        type: enumOf(ACCESS_TYPES),
      },
      ['status', 'isAccessibleForFree']
    ),
    fallback: obj(
      {
        text: { type: 'string' },
        markdown: { type: 'string' },
        actionLabel: str(120),
        actionUrl: ref('url'),
      },
      ['text', 'markdown']
    ),
    document: obj(
      {
        schemaVersion: { const: MAW_VERSION },
        type: enumOf(DOCUMENT_TYPES),
        spec: ref('spec'),
        id: nullable(str(128)),
        canonicalUrl: nullable(ref('url')),
        contentType: str(40),
        locale: nullable(str(35)),
        title: nullable(str(300)),
        description: str(2000),
        publisher: nullable(ref('party')),
        authors: list(ref('party'), 20),
        datePublished: nullable(ref('date')),
        dateModified: nullable(ref('date')),
        access: ref('access'),
        preview: obj(
          {
            text: { type: 'string' },
            blocks: { type: 'integer', minimum: 0 },
            words: { type: 'integer', minimum: 0 },
          },
          ['text', 'blocks', 'words']
        ),
        presentation: ref('presentation'),
        blocks: list(ref('block'), 1000),
        outline: list(
          obj({ level: { type: 'integer', minimum: 1, maximum: 6 }, text: str(500), anchor: str(80) }, [
            'level',
            'text',
          ]),
          200
        ),
        links: list(
          obj(
            {
              url: ref('url'),
              text: str(500),
              kind: enumOf(['external', 'relative', 'fragment', 'mailto', 'tel', 'other']),
              blockId: nullable(str(64)),
            },
            ['url', 'text', 'kind', 'blockId']
          ),
          200
        ),
        media: list(
          {
            type: 'object',
            properties: {
              type: enumOf(['image', 'video', 'audio', 'file']),
              url: ref('url'),
              blockId: nullable(str(64)),
            },
            required: ['type', 'url', 'blockId'],
          },
          200
        ),
        offers: list(ref('offer'), 200),
        actions: list(ref('action'), 400),
        sponsorships: list(ref('sponsorship'), 200),
        // 2.30: optional, present only where the site records AI provenance.
        provenance: {
          ...obj(
            {
              origin: enumOf(PROVENANCE_ORIGINS),
              editoriallyReviewed: { type: 'boolean' },
              reviewedAt: str(10, { format: 'date' }),
              digitalSourceType: str(200, { format: 'uri' }),
              label: str(PROVENANCE_LABEL_MAX),
            },
            ['origin', 'editoriallyReviewed']
          ),
          description:
            'Magic Editor X extension (2.30): how AI contributed to the text, as the publisher recorded it. `origin` is Magic Editor X vocabulary (human, ai-assisted, ai-generated); `digitalSourceType` is the closest IPTC Digital Source Type term (defined for media; no adopted term set for text exists); `label` is the visible label when the site shows one.',
        },
        structuredData: list({ type: 'object', required: ['@type'] }, 400),
        fallback: ref('fallback'),
        stats: obj(
          {
            blocks: { type: 'integer', minimum: 0 },
            words: { type: 'integer', minimum: 0 },
            readingMinutes: { type: 'integer', minimum: 0 },
            approxTokens: { type: 'integer', minimum: 0 },
          },
          ['blocks', 'words', 'readingMinutes', 'approxTokens']
        ),
        truncated: { const: true },
      },
      [
        'schemaVersion',
        'type',
        'spec',
        'id',
        'canonicalUrl',
        'contentType',
        'locale',
        'title',
        'publisher',
        'authors',
        'datePublished',
        'dateModified',
        'access',
        'presentation',
        'blocks',
        'outline',
        'links',
        'media',
        'offers',
        'actions',
        'sponsorships',
        'structuredData',
        'fallback',
        'stats',
      ]
    ),
    manifest: obj(
      {
        schemaVersion: { const: MAW_VERSION },
        type: { const: 'manifest' },
        spec: ref('spec'),
        site: obj({ name: str(300), url: ref('url') }, ['url']),
        publisher: nullable(ref('party')),
        representations: list(
          obj(
            {
              format: enumOf(['html', 'markdown', 'agent', 'llms-txt', 'sitemap']),
              mediaType: str(100),
              description: str(300),
              urlTemplate: str(2048),
              url: ref('url'),
            },
            ['format', 'mediaType']
          ),
          20
        ),
        feeds: obj({ content: ref('url'), offers: ref('url'), sponsored: ref('url') }),
        policies: obj({ advertising: ref('url'), contact: ref('url'), terms: ref('url') }),
        disclosure: str(500),
      },
      ['schemaVersion', 'type', 'spec', 'site', 'representations']
    ),
    feed: obj(
      {
        schemaVersion: { const: MAW_VERSION },
        type: enumOf(['offerFeed', 'sponsoredFeed']),
        spec: ref('spec'),
        generatedAt: ref('date'),
        disclosure: str(500),
        // 2.24: pagination of the server feeds (`?page=`).
        page: obj(
          {
            number: { type: 'integer', minimum: 1, maximum: 1000 },
            size: { type: 'integer', minimum: 1, maximum: 500 },
            total: { type: 'integer', minimum: 0 },
            pages: { type: 'integer', minimum: 1 },
          },
          ['number', 'size', 'total', 'pages']
        ),
        items: list({ type: 'object' }, 500),
      },
      ['schemaVersion', 'type', 'spec', 'generatedAt', 'items']
    ),
  },
});
