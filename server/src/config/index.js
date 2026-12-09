'use strict';

const { z } = require('zod');
const { isTimeZone } = require('../utils/time-zone');
const { isValidLinkPattern, MAX_LINK_PATTERN_LENGTH } = require('../../../shared/link-pattern.mjs');
const { isListablePrivateOrigin } = require('../utils/url-security');
const { TOKEN_PATTERN, PALETTE_LIMITS } = require('../../../shared/inline-format.mjs');
const { cleanOfferDefinition, MAX_OFFERS } = require('../../../shared/agentic/offers.mjs');
const {
  PROVENANCE_POSITIONS,
  PROVENANCE_LABEL_KEYS,
  isValidLabelText,
} = require('../../../shared/provenance.mjs');
const {
  INDEXNOW_ENDPOINTS,
  INDEXNOW_KEY,
  INDEXNOW_TIMEOUT,
} = require('../../../shared/agentic/index-now.mjs');

/**
 * Plugin configuration (config/plugins.js -> 'magic-editor-x': { config: {...} }).
 *
 * Infrastructure decisions live here (collaboration transport, private AI
 * hosts, raw HTML policy, size limits). Settings an admin may change at
 * runtime (the AI provider) live in the plugin store and are edited in
 * Settings -> Magic Editor X.
 *
 * Arrays have no non-empty defaults because Strapi merges config arrays index
 * by index (lodash defaultsDeep).
 */

const MiB = 1024 * 1024;

const defaults = {
  debug: false,
  /** Raw HTML block: 'sanitize' (default) cleans it on save, 'allow' stores it as typed, 'disable' empties it. */
  rawHtml: 'sanitize',
  /** Normalise and sanitise Magic Editor X fields on every Document Service write. */
  sanitizeOnSave: true,
  /** Master key for stored secrets (AI key). Prefer the MAGIC_EDITOR_X_ENCRYPTION_KEY env var. */
  encryptionKey: undefined,
  uploads: {
    maxImageBytes: 10 * MiB,
    maxFileBytes: 20 * MiB,
    /** 2.4: size cap of a video or audio file copied from a URL (pasted <video>/<audio>; buffered in memory). */
    maxMediaBytes: 50 * MiB,
    /** 2.4: exact origins the image and media by-URL routes may fetch although they are private or loopback (no redirects). */
    allowPrivateOrigins: [],
  },
  linkPreview: {
    enabled: true,
    timeoutMs: 8000,
  },
  api: {
    /** Parse 1.x JSON strings into objects in Content API responses. */
    autoParseJSON: true,
    /**
     * 2.25: `X-Robots-Tag: noindex` on successful `?mex=` responses (html, markdown, text, json,
     * blocks, digest, agent), so search engines index the site's own page (the canonical URL)
     * instead of the API representation. Off by default, so responses stay as they were; turn it
     * on when the Content API is reachable from the internet.
     */
    noindex: false,
  },
  ai: {
    /** Allow AI base URLs on private or loopback hosts (local models). Owner opt-in only. */
    allowPrivateBaseUrl: false,
    /**
     * Optional API key from the environment; when set it wins over a key stored in the
     * settings, but only for the base URL it is configured for (`apiKeyBaseUrl`).
     */
    apiKey: undefined,
    /**
     * Base URL the `apiKey` is sent to (for example `https://llm.example.com`). Unset: the
     * official Anthropic and OpenAI APIs only. Another base URL in the settings gets the
     * key only when an admin enters it there (it is then stored encrypted).
     */
    apiKeyBaseUrl: undefined,
    requestsPerMinute: 20,
    timeoutMs: 60000,
    altText: {
      /**
       * 2.4: exact origins (`http://minio.internal:9000`) of self-hosted image
       * storage on a private network (S3/MinIO) that alt text suggestions may
       * read images from. Relaxes the SSRF protection for these origins only:
       * redirects are never followed, size, type and dimension caps stay, and
       * link-local or cloud metadata addresses stay refused (also refused here
       * at boot). Empty (default) reads public URLs only. Config only, never in
       * the Settings UI.
       */
      allowPrivateOrigins: [],
    },
  },
  languageTool: {
    /** Allow LanguageTool base URLs on private or loopback hosts (self-hosted server in the LAN). Owner opt-in only. */
    allowPrivateBaseUrl: false,
    /** Grammar checks per editor and minute (shared by every process). */
    requestsPerMinute: 30,
    timeoutMs: 20000,
  },
  collaboration: {
    enabled: true,
    /** Socket.IO path on the Strapi HTTP server. */
    path: '/magic-editor-x/realtime',
    /** Extra browser origins allowed to open the socket (the admin and server URL are always allowed). */
    allowedOrigins: [],
    /** How often each process checks the database for updates from other processes. */
    pollIntervalMs: 400,
    /** Keep a room's live state this long after the last person left (survives restarts). */
    roomTtlMinutes: 30,
    /** Largest accepted socket message. */
    maxMessageBytes: 2 * MiB,
    /** Automatic version-history snapshot while people edit live. 0 disables. */
    snapshotIntervalMinutes: 10,
    /** Lifetime of the one-time session token that opens the socket. */
    tokenTtlSeconds: 60,
    /** Open sockets per admin across all processes. */
    maxConnectionsPerAdmin: 20,
    /** Different fields an admin may have open live at the same time. */
    maxRoomsPerAdmin: 20,
    /** Full permission re-check of open sockets (permission changes are applied within about a second anyway). */
    revalidateSeconds: 60,
    rateLimit: {
      /** Session tokens per admin and minute, shared by all processes. */
      sessionsPerMinute: 60,
      /** Updates per socket in 10 seconds. */
      updatesPer10s: 300,
      /** Update bytes per socket in 10 seconds. */
      bytesPer10s: 8 * MiB,
    },
    /**
     * Room compaction: a long-lived room keeps metadata for every edit (Yjs
     * tombstones). When a room has been idle for `idleSeconds` and its state
     * is `ratio` times larger than a fresh copy of the same content (and at
     * least `minBytes`), it is rebuilt as a new generation once across the
     * cluster; connected editors switch to it without reconnecting.
     */
    compaction: {
      enabled: true,
      idleSeconds: 60,
      minBytes: 256 * 1024,
      ratio: 4,
      checkIntervalSeconds: 30,
    },
  },
  history: {
    /** Snapshots kept per field and locale; older ones are removed. */
    maxSnapshotsPerField: 50,
  },
  comments: {
    /** Block comments in the editor (2.3). Off hides them and the comment routes answer 404. */
    enabled: true,
    /** Comments and replies one admin may post per minute, shared by all processes. */
    perMinute: 30,
    /** 2.4: @mention picker searches one admin may run per minute, shared by all processes. */
    mentionsPerMinute: 60,
    notifications: {
      /**
       * 2.4: e-mail people when they are mentioned, through Strapi's email plugin (owner opt-in).
       * The mail names who mentioned them, the entry title they can read and a link; never the comment text.
       */
      email: false,
      /** Mention e-mails one person receives per hour at most, shared by all processes. */
      emailPerHour: 10,
    },
  },
  suggestions: {
    /**
     * Block suggestions (2.4). Shown only to admins with `suggestions.create` or
     * `suggestions.review`; off hides them and the suggestion routes answer 404.
     */
    enabled: true,
    /** Suggestion requests (each "Send suggestions") one admin may make per minute, shared by all processes. */
    perMinute: 20,
  },
  qualityChecks: {
    externalLinks: {
      /** Let the quality panel check external links (outgoing requests through the SSRF-safe fetcher). Owner opt-in. */
      enabled: false,
      /** Time limit per request (and per redirect hop). */
      timeoutMs: 5000,
      /** External URLs one admin may check per minute, shared by all processes. */
      perMinute: 30,
      /**
       * Exact origins (`http://127.0.0.1:8080`) that may be checked although they
       * are private or loopback addresses, for intranet links or a local test
       * server. Redirects from them are not followed. Empty (default) keeps the
       * full SSRF protection for every link.
       */
      allowPrivateOrigins: [],
      /**
       * Scheduled check of every external link in all Magic Editor X fields
       * (needs `externalLinks.enabled`). Runs on one process of a cluster.
       */
      schedule: {
        enabled: false,
        /** Cron rule with five fields (minute hour day month weekday), in `tz` (default: the server time zone). */
        rule: '0 3 * * *',
        // `tz` (2.4, optional, no default): IANA time zone of the rule (`Europe/Berlin`, `UTC`);
        // unset uses the server time zone. Validated with utils/time-zone.js.
        /** Most URLs requested per run; the least recently checked go first. */
        maxUrlsPerRun: 500,
        /** Requests per minute of a run (all hosts). */
        perMinute: 60,
        /** Parallel requests to one host. */
        perHostConcurrency: 2,
      },
    },
  },
  audit: {
    /** Audit trail (2.4): who changed what and when, counts and block ids only, never content. */
    enabled: true,
    /** Days records are kept; older ones are pruned once an hour by one process. 0 keeps them. */
    retentionDays: 180,
  },
  links: {
    /**
     * href of internal links, e.g. '/{locale}/{collection}/{slug}' or 'https://www.example.com/{collection}/{documentId}'.
     * Placeholders: {documentId}, {locale}, {slug}, {collection}, {singular}. Empty uses '/{collection}/{documentId}'.
     */
    urlPattern: '',
  },
  /**
   * 2.5: text colour and highlight tokens. Editors pick a token, content stores
   * its name (`<span data-mex-color="accent">`), the site CSS styles the
   * renderer classes `mex-color-<name>` / `mex-highlight-<name>`. `light` and
   * `dark` (hex) are used for the editor display and the contrast check;
   * `background`/`text` (optional `{ light, dark }`) are the site's page colours
   * for that check. Fields offer the tokens only with the field option
   * "Text colour and highlight". Empty (default): no colour tool anywhere.
   */
  palette: {
    colors: [],
    highlights: [],
  },
  presence: {
    /**
     * 2.5: "Editing now" in the Magic Editor X side panel of the Content Manager: the panel sends a
     * heartbeat every 15 s while an entry is open (names only, 30 s lifetime) and lists other editors.
     */
    enabled: true,
    /** 2.5: ask once before editing an entry someone else is editing (a dialog; never a hard lock). */
    softLock: false,
    /** Presence requests one admin may make per minute, shared by all processes (all open tabs). */
    perMinute: 30,
  },
  /**
   * 2.5 local draft buffer: unsaved field content is kept in the admin's browser (IndexedDB)
   * until it is saved, discarded, expires or the admin logs out. Invisible until there is
   * something to restore.
   */
  drafts: {
    enabled: true,
    /** Lifetime of a buffer in hours (1 to 720). */
    ttlHours: 72,
  },
  /**
   * 2.5 lazy start: Editor.js and the live room of a field start when the field comes within
   * `marginPx` of the viewport (or is focused); until then a static render keeps its place.
   */
  lazyInit: {
    enabled: true,
    /** Distance in CSS pixels above and below the viewport (0 to 10000). */
    marginPx: 800,
  },
  mcp: {
    /**
     * MCP tools for AI clients (2.5): convert Markdown/HTML, validate and render content through
     * Strapi's MCP server (needs `server.mcp.enabled: true` in config/server and an admin token with
     * `plugin::magic-editor-x.mcp.use`). Off by default. 2.17 adds tools that list, read, suggest
     * and (with `plugin::magic-editor-x.mcp.write`) edit fields of entries.
     */
    enabled: false,
    /** 2.17: `mex_suggest_edits` and `mex_edit_field` calls one admin token owner may make per minute (1 to 1000). */
    writesPerMinute: 30,
  },
  coreBlocks: {
    /**
     * 2.7 Core Blocks bridge: custom block types registered with
     * `strapi.plugin('magic-editor-x').service('core-blocks').register({ type, validator })` pass
     * Strapi's validation of the core Blocks field. Off by default; the switch in Settings > Magic
     * Editor X > Configuration overrides this value once saved. Turns itself off when Strapi
     * validates custom blocks natively.
     */
    enabled: false,
  },
  paywall: {
    /**
     * 2.20 paywall. Values with a "Paywall break" block (or fields whose option `paywall` is
     * `blocks`/`words`) are gated in every Content API and GraphQL output: callers that are not
     * entitled get the free preview, the marker and the continue link, never the rest. Admin
     * routes (Content Manager, MCP with admin tokens) are not affected.
     *
     * Entitlement: a users-permissions user whose role type is in `roles`, or an API token whose
     * type is in `apiTokens` ('full-access', 'read-only', 'custom'). Both empty by default: no
     * Content API caller reads gated content until you say who may.
     */
    roles: [],
    apiTokens: [],
    /**
     * Optional hook `({ ctx, auth, user, entry, field, entitled }) => boolean | Promise<boolean>`.
     * `entitled` is the result of `roles`/`apiTokens`; `entry` is `{ uid, documentId, locale,
     * attributes }` (the response object); `field` the field path (`body`, `sections.0.body`).
     * A boolean replaces the default; anything else keeps it; an error means not entitled.
     */
    isEntitled: undefined,
    /** End-of-teaser marker (plain text, 1 to 20 characters). */
    marker: '…',
    /**
     * Continue link of a teaser. Placeholders as `links.urlPattern` ({documentId}, {locale},
     * {slug}, {collection}, {singular}); empty uses `links.urlPattern` when that is set, else no link.
     */
    continueUrl: '',
    /** Text of the continue link in Markdown, text and HTML output. */
    continueLabel: 'Continue reading',
    /**
     * 2.21: offers a teaser shows (title, price in minor units or a decimal string, billing
     * model, checkout or registration URL, terms). A break block names one with `data.offer`;
     * the field option `paywallOffer` sets the default. Shown only while valid and available.
     * Offers are links: nothing is charged here and access is still decided by `roles`,
     * `apiTokens` and `isEntitled`.
     */
    offers: [],
  },
  agentic: {
    /**
     * 2.21 Magic Agentic Web (MAW 1.0, experimental): `?mex=agent`, the `agentic` key of
     * `?mex=digest` and the GraphQL field `<field>Agent`. Off by default; without it every
     * response stays as it was. The output is built after the paywall, so it never holds more
     * than the caller may read.
     */
    enabled: false,
    /**
     * Public site URL (https origin with an optional path prefix). Canonical URLs (from
     * `links.urlPattern`) and site-relative action links are made absolute with it; without it
     * relative links are left out of agentic output, because an agent cannot use them.
     */
    publicUrl: '',
    /** Allow `http://localhost` URLs (development only). */
    allowHttpLocalhost: false,
    /**
     * Host allowlist for action links (checkout, booking, download, sponsored landing pages):
     * exact names or `*.example.com`. Empty: any https host. The public site's host is always allowed.
     */
    actionHosts: [],
    /** Publisher named in agentic output and structured data. */
    publisher: { name: '', url: '' },
    /** schema.org type of the article node: Article, NewsArticle, BlogPosting, WebPage, TechArticle or Report. */
    schemaType: 'Article',
    /**
     * 2.24: the site manifest at `GET /api/magic-editor-x/agentic/manifest` (public, read-only).
     * Off by default; needs `enabled` and `publicUrl`. Proxy it from your front end to
     * `/.well-known/mex-agentic.json`. It lists only public representations and feed URLs.
     */
    manifest: {
      enabled: false,
      /** Site name in the manifest (plain text). */
      siteName: '',
      /** URL template of the Markdown version of a page, with `{path}` (for example `{path}.md`). */
      markdown: '',
      /** URL template of the MAW JSON of a page, with `{path}` (for example `{path}.agent.json`). */
      agent: '',
      /** Public `llms.txt` and sitemap URLs (absolute or site-relative). */
      llmsTxt: '',
      sitemap: '',
      /** Public policy pages (absolute or site-relative). */
      policies: { advertising: '', contact: '', terms: '' },
      /** One-line advertising disclosure of the site (plain text). */
      disclosure: '',
    },
    /**
     * 2.24: public feeds (read-only, anonymous view only: never past a paywall cut). Off by default.
     * `offers`: the available `paywall.offers`. `sponsored`: active sponsored blocks of published
     * entries of the content types in `sources` (top-level Magic Editor X fields; the type's `find`
     * must be granted to the users-permissions Public role).
     */
    feeds: {
      offers: { enabled: false },
      sponsored: {
        enabled: false,
        /** `[{ uid: 'api::article.article' }]` (at most 10 content types). */
        sources: [],
        /** Newest published entries scanned per source (1 to 500). */
        scanLimit: 200,
      },
      /** Items per page (1 to 100). */
      pageSize: 20,
      /** `Cache-Control: public, max-age` of feeds and the manifest, in seconds (0 to 86400). */
      maxAge: 300,
      /**
       * Requests per client per window to the public manifest, feed and click routes, counted in
       * this process. The client is `ctx.ip`: set `server.proxy` when Strapi runs behind a proxy.
       */
      rateLimit: { max: 60, windowSeconds: 60 },
    },
    /**
     * 2.24: aggregate counters (per day and kind): agent, Markdown, manifest and feed requests,
     * requests by known crawlers, offer and sponsored clicks, and conversions reported by your
     * server. No IPs, user agents, cookies or user ids are stored. Off by default.
     */
    analytics: {
      enabled: false,
      /** Days the daily counters are kept (1 to 730). */
      retentionDays: 90,
      /** Accept anonymous click beacons at `POST /api/magic-editor-x/agentic/events`. */
      clicks: true,
    },
    /**
     * 2.25: IndexNow (https://www.indexnow.org). Off by default. When on, publishing, unpublishing
     * or deleting an entry with a Magic Editor X field (and saving one without Draft & Publish)
     * sends its public page URL to one fixed IndexNow endpoint, which shares it with the other
     * participating search engines. The only outgoing request of the agentic layer. Needs
     * `enabled`, an https `publicUrl` and a page pattern (`links.urlPattern`, else
     * `paywall.continueUrl`). It guarantees neither crawling nor indexing, and no AI assistant
     * is notified.
     */
    indexNow: {
      enabled: false,
      /**
       * 8 to 128 characters `a-z`, `A-Z`, `0-9`, `-` (for example `env('INDEXNOW_KEY')`). Your
       * site must serve it as `https://<site>/<key>.txt` (or at `keyLocation`).
       */
      key: '',
      /** Key file elsewhere on the site's host (https); only URLs below its directory are sent. */
      keyLocation: '',
      /** One of the endpoints listed on indexnow.org; no other host is accepted. */
      endpoint: 'https://api.indexnow.org/indexnow',
      /** Content types that take part (`api::article.article`); empty: every type with a field. */
      contentTypes: [],
      /** Time limit of one request in milliseconds (1000 to 30000). */
      timeoutMs: 5000,
    },
  },
  /**
   * 2.30 AI provenance. Off by default; nothing is recorded or output until it is on.
   * `enabled`: editors record per field how AI contributed (More tools > AI labelling: written
   * by people, AI-assisted, AI-generated, editorially reviewed with date). Accepted AI and agent
   * (MCP) changes mark the field AI-assisted and reset a review; nothing automatic lowers it. The
   * record is stored in the value and output as data: `provenance` in `?mex=digest` and the MAW
   * document, schema.org `digitalSourceType` in their structured data. Not legal advice: whether
   * content must be labelled is the publisher's decision (docs/guides/ai-provenance.md).
   */
  provenance: {
    enabled: false,
    /**
     * Visible label in the HTML, Markdown and text output (also inside `?mex=digest`, the MAW
     * fallback and WebMCP answers) of AI-assisted and AI-generated values. Off by default.
     */
    label: {
      enabled: false,
      /** 'start' (above the text, as the EU Code of Practice suggests) or 'end'. */
      position: 'start',
      /**
       * Texts per state: a string, or an object by locale code (`{ de: 'Mit KI erstellt,
       * redaktionell geprüft', en: '…' }`). Missing keys and locales use the English defaults.
       */
      text: {},
    },
  },
  reuse: {
    /**
     * 2.5 "Insert from another entry" in the field's More tools (needs Content Manager read on
     * the source). False hides it and the reuse routes answer 404.
     */
    enabled: true,
    /** Source requests (type list, entry content) one admin may make per minute, shared by all processes. */
    perMinute: 60,
  },
};

const positiveInt = (max) => z.number().int().min(1).max(max);
/** 2.24: manifest URL template: empty, or a path with `{path}` (checked again by `buildManifest`). */
const urlTemplate = z
  .string()
  .max(200)
  .refine((value) => !value || (/^\/?[A-Za-z0-9._~\-/{}]{0,200}$/.test(value) && value.includes('{path}')));

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const hexColor = z.string().regex(HEX_COLOR);
const colorPair = z.strictObject({ light: hexColor, dark: hexColor });
const paletteToken = z.strictObject({
  name: z.string().regex(TOKEN_PATTERN),
  label: z
    .union([
      z.string().min(1).max(PALETTE_LIMITS.label),
      z.record(
        z.string().regex(/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/),
        z.string().min(1).max(PALETTE_LIMITS.label)
      ),
    ])
    .optional(),
  light: hexColor,
  dark: hexColor.optional(),
});
const tokenList = z
  .array(paletteToken)
  .max(PALETTE_LIMITS.tokens)
  .refine((list) => new Set(list.map((token) => token.name)).size === list.length);

/** Five cron fields (no seconds field, so a run starts at most once a minute). */
const CRON_RULE = /^[0-9A-Za-z*,/?#-]{1,20}(?:[ \t]+[0-9A-Za-z*,/?#-]{1,20}){4}$/;

/**
 * True for a bare http(s) origin such as `http://127.0.0.1:8080`.
 * @param {string} value - Candidate.
 * @returns {boolean} Result.
 */
const isOrigin = (value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
};

/**
 * True for an http(s) URL without user name or password (`ai.apiKeyBaseUrl`).
 * @param {string} value - Candidate.
 * @returns {boolean} Result.
 */
const isBaseUrl = (value) => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
};

const configSchema = z.looseObject({
  debug: z.boolean(),
  rawHtml: z.enum(['sanitize', 'allow', 'disable']),
  sanitizeOnSave: z.boolean(),
  encryptionKey: z.string().min(32).max(512).optional(),
  uploads: z.looseObject({
    maxImageBytes: positiveInt(200 * MiB),
    maxFileBytes: positiveInt(500 * MiB),
    maxMediaBytes: positiveInt(200 * MiB),
    allowPrivateOrigins: z.array(z.string().max(300).refine(isOrigin)).max(20),
  }),
  linkPreview: z.looseObject({ enabled: z.boolean(), timeoutMs: z.number().int().min(1000).max(30000) }),
  api: z.looseObject({ autoParseJSON: z.boolean(), noindex: z.boolean().optional() }),
  ai: z.looseObject({
    allowPrivateBaseUrl: z.boolean(),
    apiKey: z.string().min(1).max(500).optional(),
    apiKeyBaseUrl: z.string().max(500).refine(isBaseUrl).optional(),
    requestsPerMinute: positiveInt(1000),
    timeoutMs: z.number().int().min(1000).max(300000),
    altText: z.looseObject({
      allowPrivateOrigins: z.array(z.string().max(300).refine(isListablePrivateOrigin)).max(20),
    }),
  }),
  languageTool: z.looseObject({
    allowPrivateBaseUrl: z.boolean(),
    requestsPerMinute: positiveInt(1000),
    timeoutMs: z.number().int().min(1000).max(120000),
  }),
  collaboration: z.looseObject({
    enabled: z.boolean(),
    path: z.string().regex(/^\/[A-Za-z0-9/_-]{1,100}$/),
    allowedOrigins: z.array(z.string().regex(/^https?:\/\/[^/\s]{1,253}$/)).max(50),
    pollIntervalMs: z.number().int().min(50).max(10000),
    roomTtlMinutes: z
      .number()
      .int()
      .min(1)
      .max(7 * 24 * 60),
    maxMessageBytes: z
      .number()
      .int()
      .min(64 * 1024)
      .max(20 * MiB),
    snapshotIntervalMinutes: z
      .number()
      .int()
      .min(0)
      .max(24 * 60),
    tokenTtlSeconds: z.number().int().min(10).max(600),
    maxConnectionsPerAdmin: positiveInt(500),
    maxRoomsPerAdmin: positiveInt(500),
    revalidateSeconds: z.number().int().min(5).max(3600),
    rateLimit: z.looseObject({
      sessionsPerMinute: positiveInt(10000),
      updatesPer10s: positiveInt(100000),
      bytesPer10s: positiveInt(200 * MiB),
    }),
    compaction: z.looseObject({
      enabled: z.boolean(),
      idleSeconds: z
        .number()
        .int()
        .min(15)
        .max(24 * 3600),
      minBytes: z
        .number()
        .int()
        .min(1024)
        .max(512 * MiB),
      ratio: z.number().min(1.5).max(1000),
      checkIntervalSeconds: z.number().int().min(1).max(3600),
    }),
  }),
  history: z.looseObject({ maxSnapshotsPerField: positiveInt(1000) }),
  comments: z.looseObject({
    enabled: z.boolean(),
    perMinute: positiveInt(1000),
    // 2.4 keys are optional so a 2.3 configuration validated without the defaults merged stays valid.
    mentionsPerMinute: positiveInt(1000).optional(),
    notifications: z
      .looseObject({ email: z.boolean().optional(), emailPerHour: positiveInt(1000).optional() })
      .optional(),
  }),
  suggestions: z.looseObject({ enabled: z.boolean(), perMinute: positiveInt(1000) }),
  qualityChecks: z
    .looseObject({
      externalLinks: z.looseObject({
        enabled: z.boolean(),
        timeoutMs: z.number().int().min(1000).max(15000),
        perMinute: positiveInt(1000),
        allowPrivateOrigins: z.array(z.string().max(300).refine(isOrigin)).max(20),
        schedule: z.looseObject({
          enabled: z.boolean(),
          rule: z.string().max(100).regex(CRON_RULE),
          tz: z.string().max(64).refine(isTimeZone).optional(),
          maxUrlsPerRun: positiveInt(10000),
          perMinute: positiveInt(600),
          perHostConcurrency: positiveInt(8),
        }),
      }),
    })
    .refine((value) => !value.externalLinks.schedule.enabled || value.externalLinks.enabled, {
      path: ['externalLinks', 'schedule', 'enabled'],
    }),
  audit: z.looseObject({
    enabled: z.boolean(),
    retentionDays: z
      .number()
      .int()
      .min(0)
      .max(10 * 366),
  }),
  links: z.looseObject({
    urlPattern: z.string().max(MAX_LINK_PATTERN_LENGTH).refine(isValidLinkPattern),
  }),
  palette: z
    .strictObject({
      background: colorPair.optional(),
      text: colorPair.optional(),
      colors: tokenList,
      highlights: tokenList,
    })
    .optional(),
  // 2.5: optional so a 2.4 configuration validated without the defaults merged stays valid.
  presence: z
    .looseObject({ enabled: z.boolean(), softLock: z.boolean(), perMinute: positiveInt(600) })
    .optional(),
  // 2.5: optional so a 2.4 configuration validated without the defaults merged stays valid.
  drafts: z
    .looseObject({
      enabled: z.boolean(),
      ttlHours: z.number().int().min(1).max(720),
    })
    .optional(),
  lazyInit: z
    .looseObject({
      enabled: z.boolean(),
      marginPx: z.number().int().min(0).max(10000),
    })
    .optional(),
  // 2.5: optional so a 2.4 configuration validated without the defaults merged stays valid.
  mcp: z.looseObject({ enabled: z.boolean(), writesPerMinute: positiveInt(1000).optional() }).optional(),
  // 2.7: optional so a 2.6 configuration validated without the defaults merged stays valid.
  coreBlocks: z.looseObject({ enabled: z.boolean() }).optional(),
  reuse: z
    .looseObject({ enabled: z.boolean().optional(), perMinute: positiveInt(1000).optional() })
    .optional(),
  // 2.20: optional so a 2.19 configuration validated without the defaults merged stays valid.
  paywall: z
    .looseObject({
      roles: z.array(z.string().min(1).max(100)).max(100).optional(),
      apiTokens: z
        .array(z.enum(['full-access', 'read-only', 'custom']))
        .max(3)
        .optional(),
      isEntitled: z.custom((value) => value === undefined || typeof value === 'function').optional(),
      marker: z.string().min(1).max(20).optional(),
      continueUrl: z
        .string()
        .max(MAX_LINK_PATTERN_LENGTH)
        .refine((value) => !value || isValidLinkPattern(value))
        .optional(),
      continueLabel: z.string().min(1).max(100).optional(),
      // 2.21: paywall offers; each problem names the offer index and field, never the value.
      offers: z
        .array(z.unknown())
        .max(MAX_OFFERS)
        .superRefine((list, ctx) => {
          const ids = new Set();
          list.forEach((input, index) => {
            const { offer, problems } = cleanOfferDefinition(input);
            for (const problem of problems)
              ctx.addIssue({
                code: 'custom',
                path: [index, ...problem.field.split('.').filter(Boolean)],
                message: problem.code,
              });
            if (offer && ids.has(offer.id))
              ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'duplicate' });
            if (offer) ids.add(offer.id);
          });
        })
        .optional(),
    })
    .optional(),
  // 2.30: optional so an older configuration validated without the defaults merged stays valid.
  provenance: z
    .looseObject({
      enabled: z.boolean().optional(),
      label: z
        .looseObject({
          enabled: z.boolean().optional(),
          position: z.enum(PROVENANCE_POSITIONS).optional(),
          text: z
            .strictObject(
              Object.fromEntries(
                PROVENANCE_LABEL_KEYS.map((key) => [key, z.unknown().refine(isValidLabelText).optional()])
              )
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
  // 2.21: optional so an older configuration validated without the defaults merged stays valid.
  agentic: z
    .looseObject({
      enabled: z.boolean().optional(),
      publicUrl: z
        .string()
        .max(2048)
        .refine((value) => !value || /^https?:\/\//i.test(value))
        .optional(),
      allowHttpLocalhost: z.boolean().optional(),
      actionHosts: z.array(z.string().min(1).max(253)).max(200).optional(),
      publisher: z
        .looseObject({ name: z.string().max(300).optional(), url: z.string().max(2048).optional() })
        .optional(),
      schemaType: z
        .enum(['Article', 'NewsArticle', 'BlogPosting', 'WebPage', 'TechArticle', 'Report'])
        .optional(),
      // 2.24: manifest, feeds and analytics (all optional, all off by default).
      manifest: z
        .looseObject({
          enabled: z.boolean().optional(),
          siteName: z.string().max(300).optional(),
          markdown: urlTemplate.optional(),
          agent: urlTemplate.optional(),
          llmsTxt: z.string().max(2048).optional(),
          sitemap: z.string().max(2048).optional(),
          policies: z
            .looseObject({
              advertising: z.string().max(2048).optional(),
              contact: z.string().max(2048).optional(),
              terms: z.string().max(2048).optional(),
            })
            .optional(),
          disclosure: z.string().max(500).optional(),
        })
        .optional(),
      feeds: z
        .looseObject({
          offers: z.looseObject({ enabled: z.boolean().optional() }).optional(),
          sponsored: z
            .looseObject({
              enabled: z.boolean().optional(),
              sources: z
                .array(z.looseObject({ uid: z.string().regex(/^api::[a-z0-9-]+\.[a-z0-9-]+$/) }))
                .max(10)
                .optional(),
              scanLimit: positiveInt(500).optional(),
            })
            .optional(),
          pageSize: positiveInt(100).optional(),
          maxAge: z.number().int().min(0).max(86400).optional(),
          rateLimit: z
            .looseObject({
              max: positiveInt(10000).optional(),
              windowSeconds: positiveInt(3600).optional(),
            })
            .optional(),
        })
        .optional(),
      analytics: z
        .looseObject({
          enabled: z.boolean().optional(),
          retentionDays: positiveInt(730).optional(),
          clicks: z.boolean().optional(),
        })
        .optional(),
      // 2.25: IndexNow (off by default). The key may be empty while it is off.
      indexNow: z
        .looseObject({
          enabled: z.boolean().optional(),
          key: z
            .string()
            .refine((value) => value === '' || INDEXNOW_KEY.test(value))
            .optional(),
          keyLocation: z
            .string()
            .max(2048)
            .refine((value) => !value || /^(?:https:\/\/|\/)/i.test(value))
            .optional(),
          endpoint: z.enum(INDEXNOW_ENDPOINTS).optional(),
          contentTypes: z
            .array(z.string().regex(/^api::[a-z0-9-]+\.[a-z0-9-]+$/))
            .max(200)
            .optional(),
          timeoutMs: z.number().int().min(INDEXNOW_TIMEOUT.min).max(INDEXNOW_TIMEOUT.max).optional(),
        })
        .optional(),
    })
    .optional(),
});

module.exports = {
  default: defaults,
  /**
   * Validates the merged configuration. Messages name the key, never the value.
   * @param {object} config - Merged plugin config.
   * @throws {Error} When a key has the wrong type or range.
   */
  validator(config) {
    const result = configSchema.safeParse(config);
    if (!result.success) {
      const keys = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))].join(', ');
      throw new Error(`[magic-editor-x] invalid configuration for: ${keys}`);
    }
  },
};
