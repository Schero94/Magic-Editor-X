# Contributing to Magic Editor X

Thanks for helping. Read [AGENTS.md](./AGENTS.md) first: it is the technical contract (routes, data format, collaboration protocol) and lists the rules every change follows.

## Setup

Requirements: Node 22.12 or later (22 or 24), npm 11 or 12. Node 22 bundles npm 10, which rejects the lockfile: run `npm install --global npm@11` first.

```bash
git clone https://github.com/Schero94/Magic-Editor-X.git
cd Magic-Editor-X
npm ci
npm run lint
npm run format:check
npm test
npm run test:admin
npm run build
npm run verify
```

`npm test` runs the unit tests and needs no Strapi host. `npm run test:admin` renders the admin entry points in React StrictMode in jsdom (harness in `tests/admin/harness/`, Magic Editor X fakes in `tests/admin/fakes/` and `tests/admin/harness.config.mjs`); it also needs no host. `npm run build` builds the admin and the server bundles (CJS and ESM) and checks that both load.

`npm run test:mcp-host` (after `npm run build` and `npm rebuild better-sqlite3`) boots Strapi programmatically from `tests/mcp-host/host.mjs` (an app under `.tmp/mcp-host-<id>/` with SQLite, random secrets, `admin.autoOpen: false`, `server.mcp.enabled` and the plugin option `mcp.enabled`, listening on 127.0.0.1 with a free port, deleted afterwards) and runs `tests/mcp-host/*.test.mjs`: admin tokens with different permissions call the MCP tools through `@modelcontextprotocol/client` against `/mcp`. It needs no separate host and runs in CI (job `mcp-host`, locked Strapi and newest 5.x). To check a packed build, unpack the tarball under `.tmp/` (so its dependencies resolve from this repository) and set `MEX_PLUGIN_DIR` to that folder; add `NODE_OPTIONS="--require <path>/scripts/bench-browser/block-egress.cjs"` to block every outbound connection.

`npm run test:paywall-host` (same preparation) boots Strapi the same way from `tests/paywall-host/host.mjs` (an app under `.tmp/paywall-host-<id>/` with users-permissions, GraphQL and i18n, synthetic articles with a Paywall break, users with a `subscriber`-like role and without, read-only and full-access API tokens, deleted afterwards) and checks that callers without access never get the text after the break through REST (raw, every `?mex=` format, relations, drafts, locales, `/users/me`, filters and sort) or GraphQL. CI job `paywall-host`, locked Strapi and newest 5.x. `MEX_PLUGIN_DIR` works as above.

## Isolated acceptance host

Integration and browser tests run against a separate Strapi 5 app that installs the packed plugin. Keep it outside this repository.

1. Create an app folder with `@strapi/strapi` 5.61.x, `@strapi/plugin-users-permissions`, `@strapi/provider-email-nodemailer` 5.61.x, `better-sqlite3`, `pg`, `react` 18, `react-dom` 18, `react-router-dom` 6 and `styled-components` 6, and add the plugin as `"magic-editor-x": "file:./pkg/magic-editor-x-<version>.tgz"`.
2. Pack the plugin into it: `npm run build && npm pack --pack-destination <app>/pkg`, then `npm install` in the app. `npm ls react styled-components` must show one version each.
3. Configure the app:
   - `config/server`: `host: '127.0.0.1'`, a port of its own (not 1337), `logger: { updates: { enabled: false } }`.
   - `config/admin`: `auth.secret`, `apiToken.salt`, `transfer.token.salt`, `secrets.encryptionKey` from the environment, and `rateLimit: { max: 60 }` (the suite logs in once per test file and user, the Super Admin in almost all of its 24 files; Strapi's default allows 5 logins per user and 5 minutes).
   - `config/api`: `rest: { strictParams: true }` (the output tests check that `?mex=` is a registered parameter).
   - `config/database`: SQLite file in the app folder, or PostgreSQL from `DATABASE_URL`.
   - `config/plugins`: `'magic-editor-x': { enabled: true, config: { ai: { allowPrivateBaseUrl: true }, languageTool: { allowPrivateBaseUrl: true }, qualityChecks: { externalLinks: { enabled: true, allowPrivateOrigins: ['http://127.0.0.1:1578'], schedule: { enabled: true } } } } }` so the tests can use a fake AI provider, a fake LanguageTool server and fake link targets on 127.0.0.1 (`tests/integration/link-schedule.test.mjs` starts link servers on `MEX_LINK_PORT`, default 1578, which must match the listed origin, and on `MEX_LINK_DENIED_PORT`, default 1579, which must stay unlisted). Make `languageTool.allowPrivateBaseUrl` follow an environment variable: `tests/integration/ai-23.test.mjs` runs a second time against the app started with it off and `MEX_LT_PRIVATE=false` to check the refusal of private grammar servers. 2.4 adds (each switch follows an environment variable of the host, shown in brackets):
     - `ai.altText.allowPrivateOrigins: ['http://127.0.0.1:1590']` (`MEX_ALT_PRIVATE`, default on): `tests/integration/ai-24.test.mjs` starts the fake AI provider on 1589 and the fake private image storage on 1590 and runs a second time against the app started with the list empty and `MEX_ALT_PRIVATE=false`;
     - `uploads: { allowPrivateOrigins: ['http://127.0.0.1:1587'], maxMediaBytes: 1048576 }`: `tests/integration/authoring.test.mjs` starts the fake media server on `MEX_MEDIA_PORT` (1587) and checks the size cap with a 2 MiB file;
     - `audit: { enabled: true, retentionDays: 180 }` and `qualityChecks.externalLinks.schedule.tz` (`MEX_LINK_TZ`): start the app with `MEX_LINK_TZ=Europe/Berlin` for `tests/integration/ops-24.test.mjs`;
     - `comments: { notifications: { email: <MEX_MENTION_EMAIL, default false> } }` and the Strapi email plugin with the `nodemailer` provider pointing at a fake SMTP server on 127.0.0.1:1591 (`{ host: '127.0.0.1', port: 1591, secure: false, ignoreTLS: true }`, `defaultFrom: 'strapi@example.test'`) that appends every message as a JSON line to a log file. `tests/integration/comment-mentions.test.mjs` reads that log from `MEX_MAIL_LOG`: run the suite with `MEX_MAIL_EXPECTED=off`, then that file again against the app started with `MEX_MENTION_EMAIL=true` and `MEX_MAIL_EXPECTED=on`.
   - `src/index.js`: register the example block of the block SDK (`tests/fixtures/callout-card.mjs`) in `register()` with `strapi.plugin('magic-editor-x').service('blocks').register(calloutCard)` (`tests/integration/sdk.test.mjs`).
   - `src/index.js` `bootstrap()`: when `process.env.MEX_PRIVATE_FILES === 'true'` (integration runs; in browser checks the rows would crowd the Media Library), create the Media Library rows of `tests/integration/ai-24.test.mjs` once, the way an S3/MinIO upload provider on a private network stores them (query engine `plugin::upload.file`, `provider: 'aws-s3'`, `mime: 'image/png'`, 16 x 16): `mex24-private-<case>.png` with the URL `http://127.0.0.1:1590/bucket/ok.png` (ok), `…/ok.png?X-Amz-Signature=synthetic` (signed), `…/redirect.png` (redirect), `…/same-redirect.png` (same-redirect), `https://127.0.0.1:1590/bucket/ok.png` (scheme), `http://127.0.0.1:1589/bucket/ok.png` (port) and `http://localhost:1590/bucket/ok.png` (host).
   - `src/index.js` `bootstrap()`: when `process.env.MEX_LEGACY_BLOCKS === 'true'` and no custom block named `toc` exists, write one the way the 2.2 service did, because 2.3 refuses the name for new blocks: `strapi.db.query('plugin::magic-editor-x.custom-block').create({ data: { name: 'toc', label: 'Legacy contents box', blockType: 'simple', fields: [{ name: 'title', label: 'Title', type: 'text' }], displayFields: [], previewFields: [], tunes: [], styles: {}, inlineToolbar: true, enabled: true, sortOrder: 900 } })`. Start the host with `MEX_LEGACY_BLOCKS=true` for the integration suite (`tests/integration/reserved-names.test.mjs` fails with a hint otherwise). It replaces the built-in table of contents tool in that host's editor, so leave it off for browser checks of the built-in `toc` block. 2.4: the same switch also writes a Settings custom block named `math` (fields `[{ name: 'formula', label: 'Formula', type: 'text' }]`, `sortOrder: 901`) for `tests/integration/math-footnotes.test.mjs`; delete it (`DELETE /magic-editor-x/custom-blocks/:id`) before browser checks of the built-in math block, because its own tool replaces the built-in one.
   - 2.5 (`tests/integration/fixes-25.test.mjs`): `src/index.js` `register()`: when `process.env.MEX_PRE24_TITLES === 'true'`, add a Document Service middleware (`strapi.documents.use`, registered by the app after the plugin, so it runs after the plugin assigned the field keys) that, for `create` and `update` of `api::article.article` whose `data.title` starts with `[pre-2.4]`, deletes `fieldKey` from every editor value in `data` (objects with a `blocks` array), so such entries are stored the way 2.3 stored them. Start the host with `MEX_PRE24_TITLES=true` for the integration suite (the discard test fails with a hint otherwise). The mention e-mail language test of that file starts its own fake SMTP server on 127.0.0.1:`MEX_FIXES_SMTP_PORT` (default 2583) and runs when `MEX_MAIL_EXPECTED=on`: point the host's email provider port at it (`MEX_SMTP_PORT` in the acceptance host) and start it with mention e-mails on.
   - Content types for the tests: `api::article.article` (localised, Draft & Publish) with `title` (string), `slug` (uid of `title`), `body` (Magic Editor X), `summary` (Magic Editor X with the options `{ "preset": "basic", "requireAlt": true, "maxCharacters": 400, "linkTargets": "internal", "disableAi": true, "disableGrammar": true, "disableCollaboration": true, "publishGuard": true }`), `teaser` (Magic Editor X with `{ "preset": "minimal" }`), `legacy` (Blocks), `notes` (Rich text, Markdown), `migrated` (Magic Editor X) and a repeatable component `sections` with a Magic Editor X field `body`; `api::homepage.homepage` (single type) with `intro` (Magic Editor X); `api::category.category` (Draft & Publish) with `name` (string), `slug` (uid of `name`), `secretNote` (private string) and `body` (Magic Editor X); on the article also a `category` relation (many to one) and a dynamic zone `zone` with `blocks.text-section`, `blocks.quote-card` (`caption` string, `body` Magic Editor X) and `blocks.group` (`title` string, `items` repeatable `blocks.text-section`), plus a localised repeatable component `groups` of `blocks.group` (`tests/integration/field-identity.test.mjs` uses nested components and a dynamic zone with several component types). Add `@strapi/plugin-graphql` 5.61.x and set `links.urlPattern` to `'/{locale}/{collection}/{slug}'` in the plugin config.
   - 2.5 additions (the union host of the 2.5 acceptance, see `docs/acceptance/2026-11-16-v2.5-acceptance.md`):
     - content types `api::tag.tag` (field `name`, no editor field; `tests/integration/entry-panel.test.mjs`, or `MEX_ENTRY_PLAIN_UID`), `api::longform.longform` (20 editor fields and a dynamic zone, no i18n; browser checks of lazy start) and `api::glossary-term.glossary-term` (`slug`, `definition`, Draft & Publish), and the glossary annotation of `tests/fixtures/glossary.mjs` registered in `register()` (`tests/integration/inline-format.test.mjs`);
     - article `body` options `inlineColors: true`, `inlineScript: true`, `inlineAnnotations: "abbreviation, glossary"`, `summary` option `inlineScript: true`, and a plugin `palette` with the colours `accent`, `success`, `faint` and the highlights `note`, `info`;
     - `mcp: { enabled: true }` in the plugin config and `mcp: { enabled: true }` in `config/server` (`tests/integration/mcp.test.mjs`; a second run with the plugin option off and `MEX_MCP_EXPECT=off`);
   - 2.13 additions: article fields `htmlBody` (Text, localised) and `simpleBody` (Magic Editor X with `{ "preset": "simple" }`, localised), `@strapi/plugin-graphql`, and a seventh admin `migrator@example.test` whose role has only `access`, `migrate.run` and Content Manager read, create and update on articles in the locale `de` (`tests/integration/migration-wizard.test.mjs` checks that it migrates German entries only; `writer` must not have `migrate.run`). `tests/integration/blocks-output.test.mjs` writes the `?mex=blocks` output into `legacy` to check that the running Strapi accepts it.
   - 2.6 additions: components `blocks.cta` (display name "Call to action"; `title` string required max 80, `text` text max 400, `url` string required with the regex `^(/|https?://)`, `style` enumeration `primary|secondary|ghost` default `primary`, `highlight` boolean default false, `priority` integer 1-5) and `blocks.media-card` (`label` string, `image` single media), and article `body` option `allowedComponents: "blocks.cta,blocks.retired"` (`tests/integration/component-blocks.test.mjs`; `blocks.retired` does not exist on purpose).
     - a private upload provider for `tests/integration/private-media.test.mjs`: a local provider whose `isPrivate()` returns `true` and whose `getSignedUrl` adds an HMAC and an expiry to the URL, files served by a small server that refuses unsigned requests; start the app with it (`MEX_UPLOAD=private`) and pass `MEX_UPLOAD=private`, `MEX_DB` (SQLite file or PostgreSQL URL), `MEX_HOST_DIR` and the app's database environment to the test (it runs `npx magic-editor-x media-file-ids` in the app);
     - `MEX_ENTRY_LINK_PORT` must be one of the private origins of the scheduled link check (the suite uses 1578).
4. Generate every secret with `crypto.randomBytes` into `.env` (mode 600), including `MAGIC_EDITOR_X_ENCRYPTION_KEY`. Never print or commit them.
5. Start the app with outgoing network blocked: `NODE_OPTIONS="-r ./block-egress.cjs" npx strapi start` (a preload that only allows loopback connections).
6. Seed it through the admin API: register the first admin with `POST /admin/register-admin` (Super Admin, which also has `templates.manage`), create six admins (`editor@example.test` with the Editor role plus `access`, `collaborate`, `ai.use`, `grammar.use`, `comments.read`, `comments.write`, `suggestions.create` and `suggestions.review`; `author@example.test` with the Author role and no plugin actions; `reviewer@example.test` with a role that can only read articles (fields `title`, `body`, `sections`, locales `en` and `de`) and the homepage and has `access`, `collaborate`, `comments.read`, `comments.write` and `suggestions.create`; `reader@example.test` with a role that can only read articles and has `access`, `comments.read` and `suggestions.review`; `writer@example.test` with a role that can read and update articles (locales `en` and `de`) and has `access`, `ai.use` and `grammar.use` but no Media Library permission; `outsider@example.test` with a role that can only read the homepage and has `access`, `comments.read` and `comments.write`, so it is never mentionable on articles), add the locale `de`, and write the credentials to a `creds.json` with mode 600:

```json
{
  "admin": { "email": "...", "password": "..." },
  "users": {
    "editor": {},
    "author": {},
    "reviewer": {},
    "reader": {},
    "writer": {},
    "outsider": {},
    "migrator": {}
  }
}
```

Use synthetic data only (`*.example.test`, RFC 5737 addresses).

## Integration tests

```bash
MEX_HOST_URL=http://127.0.0.1:<port> MEX_CREDS=<app>/creds.json npm run test:integration
```

The suite fails, never skips, when the variables are missing. It covers anonymous and role-based access, sanitising on save, custom blocks, version history with Content Manager permissions, collaboration over Socket.IO (two editors converging, read-only viewers, single-use and forged tokens, foreign origins), upload checks, the SSRF guard, the AI proxy against a local fake provider and the Content API output.

Block comments of deleted entries must be gone afterwards; on the host database `select count(*) from magic_editor_comments c where not exists (select 1 from articles a where a.document_id = c.entry_id and a.locale = c.entry_locale)` returns 0. The same holds for block suggestions (`magic_editor_suggestions`, same `entry_id` / `entry_locale` columns), and every row of `magic_editor_comment_notifications` must still point at a comment (`comment_id` is the comment's `document_id`).

Run it on SQLite and on PostgreSQL: start the same app with `DATABASE_CLIENT=postgres DATABASE_URL=postgres://<user>@127.0.0.1:<port>/<database>` on a fresh database, seed it and run the suite again. The AI test uses the per-admin rate limit; wait a minute before running the suite twice against the same process.

## Performance benchmark

`npm run bench` (`scripts/bench.mjs`) builds synthetic documents of 500, 2000 and 5000 blocks from `tests/fixtures/editor-2x-all-blocks.json` (every block type, nested lists, tables, inline formatting, links) and measures the median of seven samples after a warm-up for normalise + sanitise, the three renderers, the version diff, find and replace, Yjs seed + apply, columns item moves in the Yjs mapping (2.6.2: a columns block every 10 blocks, items moved and column counts reduced), the quality lint and the preset check. Fast operations repeat inside a sample until it lasts 25 ms, so medians of small documents are stable. `--json` prints machine-readable results. CI runs it in the `bench` job.

Thresholds live in `scripts/bench-thresholds.json` and are chosen so that the job does not flake on shared CI runners but still catches real regressions:

- `budgetMs5000`: an absolute budget per operation at 5000 blocks, about ten times the median measured on a developer laptop (Apple M-series, Node 22) and at least 250 ms. A slower runner or a busy machine stays far below it; an accidental algorithmic change or a pathological slowdown does not.
- `maxScaling`: the bound for `time(5000 blocks) / time(500 blocks)`. Linear work gives about 10; a quadratic step gives about 100. The bound is 30 for linear operations, so noise of a factor 2 to 3 passes and O(n²) fails.
- `counters`: deterministic results (blocks kept by normalise + sanitise, find matches equal to replacements, blocks after the Yjs round trip, diff entries, lint issues, preset violations). A change here means the operation now does different work and the threshold file must be updated deliberately with the reason in the commit.

Documents with many editor fields (2.5, `documents` in the thresholds file): a write or response with 20 top-level editor fields plus 25, 100 and 250 items in a repeatable component and in a dynamic zone (20 blocks per field) goes through the editor field walk (`utils/editor-fields.js`), the save middleware's normalise + sanitise + preset check per field, field key assignment (`assignFieldKeys`) and the `?mex=html` output walk + render. The same rules apply with `budgetMs250` (budget at 250 items) and `maxScaling` bounding `time(250 items) / time(25 items)` (linear work is about 7). Counters are the number of fields visited (70, 220, 520), keys assigned (50, 200, 500) and, for the save path, `fields * 1000 + preset violations`.

Browser cost with many fields is not part of CI: measure an entry with 20+ fields with Playwright (time until the fields in view are ready, long tasks, JS heap, collaboration sessions and sockets) before and after a change that touches field start-up.

### Time in unit tests (2.12.1)

Unit tests assert behaviour, not wall-clock time: slicing is checked with a clock that advances per reading, streaming aborts by the error and the slices read, caches by their results. Wall-clock limits that remain are wrapped in `STRICT_TIMING` (`tests/helpers/perf-strict.mjs`) and run only with `MEX_PERF_STRICT=1`, which the CI job `bench` sets because it has its runner to itself. Run them locally with `MEX_PERF_STRICT=1 npm test`. New timing budgets belong in `npm run bench` or `npm run bench:browser`.

### Browser benchmark and touch checks (2.12.1)

`npm run bench:browser` (`scripts/bench-browser/`) measures one editor field in the real admin. It needs a built plugin (`npm run build`) and a Chromium for Playwright (`npx playwright install --only-shell chromium` once; for the WebKit touch checks also `npx playwright install webkit`):

```bash
npm run build
npm run bench:browser                                   # working copy, 1,000 / 2,000 / 5,000 blocks
npm pack --ignore-scripts --pack-destination /tmp/mex   # or measure the packed package
npm run bench:browser -- --suite all --tarball /tmp/mex/magic-editor-x-<version>.tgz --out results.json --screenshots shots/
npm run bench:browser -- --suite touch --browsers chromium,webkit          # touch checks in both engines
npm run bench:browser -- --suite touch --browsers chromium --devices "iPad (gen 7)"   # compare a device
```

- **Host.** `scripts/bench-browser/host.mjs` writes a throw-away Strapi app under `.tmp/` (one collection type with a Magic Editor X field, SQLite, random secrets in a mode-600 `.env`, `admin.autoOpen: false`, no telemetry, no update check, `strapi::body` `jsonLimit` 6 MB for the 5,000-block entry), installs the plugin from the working copy or the unpacked tarball, resolves Strapi and React from this repository's `node_modules` (one React, one styled-components), builds the admin, starts it on 127.0.0.1:1471 (`--port`) with every outbound connection blocked (`block-egress.cjs`), registers an admin with a random password kept in memory and deletes the folder at the end. `--base-url` and `--creds <creds.json>` measure a host you started yourself instead.
- **Content.** Synthetic text blocks (paragraphs with formatting and links, headings, nested lists, quotes, code, tables, warnings, delimiters; no media). Every entry is published and then edited in every 20th paragraph, and "Changes since last publish" is on, so the 2.12 marker layer and its idle-time classification are part of every number. The entry that gets new blocks has 40 fewer than the size so Enter and paste stay under the 5,000-block limit.
- **Measures** (`scenarios.mjs` explains each): load until the editor reports ready and painted (median of 3), key press to next paint (300 keys at 50 ms; p50, p95, long tasks while typing), Enter to the new block painted, 200 pasted HTML blocks until painted, More tools click to menu painted and item click to panel painted for Quality checks, Comments, Version history and Find and replace (median of 3, with the longest task from the menu click until 2 s later), Content Manager Save (click to request and to response), JS heap after forced garbage collection after load and after 1,000 key presses at 2,000 blocks, and live regions inside blocks.
- **Touch** (`touch.mjs`, `--suite touch`, `--browsers chromium,webkit`, `--devices`): Pixel 7 and iPhone 13 descriptors in Chromium, iPhone 13 and iPad (gen 7) in Playwright's WebKit (2.13; viewport, `isMobile`, `hasTouch`): tap to place the caret, "+" toolbox, block menu and Move up, block drag (hold "⋮⋮", drag, lift; scripted touch Pointer Events), inline toolbar and Bold, table cell editing and "Add row", More tools, the Quality panel as a bottom sheet, version history, full screen with a smaller visual viewport (on-screen keyboard), 44 px targets of the plugin's controls, no sideways scroll, and scrolling through 2,000 blocks. Limits: no real devices and no iOS Safari (WebKit runs on the runner's OS), the on-screen keyboard is simulated by replacing `window.visualViewport`, long-press selection is replaced by the Selection API, Playwright moves no finger in WebKit (its touchscreen only taps and mobile WebKit refuses the wheel), so the block drag dispatches Pointer Events and WebKit scrolls in scripted steps, and `chromium-headless-shell` ignores synthesized touch gestures, so CI scrolls with the wheel. CI: `browser-bench` (Chromium; a failed touch check fails the job) and `browser-touch-webkit` (WebKit, the touch suite only; informational until it is stable on `ubuntu-latest`, results in the job summary and the `bench-webkit` artifact).
- **Regressions** (`regressions.mjs`, `--suite regressions`): desktop 1440 x 900. In full screen, the AI dialog for the selected text, keyboard shortcuts, version history, import and export are painted above the frame, take focus, close with Escape without leaving full screen and return focus into the frame; More tools opens above the frame. After typing in a table cell, the text below the table does not move when the caret leaves it, and a fast triple click on a later paragraph selects that paragraph (three runs). `GET /magic-editor-x/config` is answered with `ai.enabled: true` so the AI dialog can open; nothing is sent to a provider.
- **Budgets** (`scripts/bench-browser-budgets.json`): at 2,000 blocks keystroke p95 at most 50 ms, no long task while typing, panel open at most 100 ms, load at most 3 s, heap growth after 1,000 keys at most 30 MB; looser budgets for 1,000 and 5,000 blocks. `--enforce` exits 1 on a failed budget marked `enforce` (no live regions inside blocks) and on a failed touch check. Timing budgets are reported only: the same commit measured on a GitHub runner is about 1.5 to 2 times slower than on an Apple M3 Pro and varies between runs (panel open at 2,000 blocks 85 to 160 ms in CI, 51 to 80 ms locally), so a fixed millisecond limit would fail at random. Compare the job summary of a pull request with the one of `main` instead; the JSON is kept as the `bench-browser` artifact.

When a change makes an operation legitimately slower, re-measure with `npm run bench -- --json` at least five times, update the numbers in the JSON and explain the change in the commit body.

## Several processes

`scripts/cluster-acceptance.mjs` starts several Strapi processes of an existing acceptance app on one PostgreSQL database behind a non-sticky round-robin balancer, then proves that two clients connected to different processes edit the same field and converge, that automatic versions are created exactly once and that acknowledged edits survive a process restart:

```bash
node scripts/cluster-acceptance.mjs --app <app folder> --pg postgres://<user>@127.0.0.1:<port>/<database> [--base 1480] [--component blocks.cta]
```

With `--component <uid>` (2.6) the collaboration proof also seeds a component block of that uid and the clients type into its `title` and `text` attributes; the field `body` must allow the uid.

Ports start at `--base`. Records of earlier runs are in `docs/acceptance/`.

## Commits

Conventional commits with the angular preset: `feat:`, `fix:`, `docs:`, `test:`, `chore(deps):`, `ci:`. A breaking change needs a `BREAKING CHANGE:` footer in the commit body; `!` alone does not trigger a major release. Describe migrations in the `## [Unreleased]` section of CHANGELOG.md.

Before you commit: `npm run lint`, `npm run format:check`, `npm test`, `npm run test:admin`, `npm run build`.

## Releases

Merges to `main` run `.github/workflows/release.yml`: the full quality gate, then semantic-release. It decides the version from the commits, adds `## [Unreleased]` to the release notes (see "Release notes"), updates CHANGELOG.md, tags `v<version>`, creates the GitHub release and publishes `magic-editor-x` to npm with provenance. npm trusted publishing (OIDC) is used when it is configured on npmjs.com; otherwise the `NPM_TOKEN` secret is the fallback. When staged publishing is enabled for the package, the owner approves the staged version on npmjs.com before it becomes public.

## Release notes

semantic-release publishes from `main`. `scripts/release-unreleased.mjs` builds the GitHub release and the new CHANGELOG entry from two sources: the commit list (Conventional Commits) and the hand-written `## [Unreleased]` section at the top of `CHANGELOG.md`. Write that section in the pull request that makes the change:

```markdown
## [Unreleased]

### Summary

One or two plain-language paragraphs: what changes for someone who uses the plugin.

### Action

What users must do after updating, or "Nothing is required."

### Added

### Changed

### Fixed

### Security
```

- `### Summary` and `### Action` are optional. When either is present, the GitHub release starts with "What's in this release" and "Do I need to do anything?", followed by "Full changelog": the commit list and the rest of the section. Without them, the release shows the commit list followed by the section.
- A Summary without an Action renders "Nothing is required.", or a pointer to the migration steps when the release is major or the section has `### Breaking changes` or `### Migration`. Write the Action yourself whenever users must do something.
- Empty headings are dropped and `Co-authored-by:` trailers are removed.
- The release removes `[Unreleased]` from `CHANGELOG.md` and writes the text once, into the new version entry: version heading first, then the summary and the action as `###` sections. Keep exactly one `## [Unreleased]`, above the newest release.
- The plugin order in `.releaserc.json` matters. The script calls `@semantic-release/release-notes-generator` itself, so that plugin is not listed, and it runs after `@semantic-release/changelog`. `tests/release-notes.test.mjs` checks this and runs a real semantic-release release against a local repository.
- Commits that change only release tooling use `ci:` or `chore(release):`, which do not trigger a release.

## Dependency updates and the auto-merge gate

Dependabot proposes updates weekly, after a cooldown (7 days, 14 for majors). `.github/workflows/dependency-auto-merge.yml` handles its pull requests with the rules in `.github/scripts/dependency-gate.mjs`. The script is the same in every Magic plugin repository; its unit tests run with `node --test .github/scripts/dependency-gate.test.mjs` and in CI.

- **Merged automatically** (squash merge by `github-actions`): an explicit patch or minor update, after the repository's own checks pass, the gate finds nothing below, and every other check on the PR head commit has finished green: every CI job and matrix entry (for example Node versions, peer floor, React 19 StrictMode) and CodeQL where present. The merge is bound to that exact commit (`--match-head-commit`).
- **Held for review** (label `needs-review` plus a comment with the reasons, never merged automatically) when:
  - a changed package's `engines.node` no longer covers a Node version this plugin supports, or its `peerDependencies` no longer match the installed tree or this plugin's peer floor;
  - the PR body or release notes mention a breaking change;
  - the published surface changes: the `npm pack` file list (content hashes ignored), `exports`, `peerDependencies`, `engines`, or the exports of the built entry files;
  - a runtime dependency on 0.x gets a minor bump;
  - dependency review reports a vulnerability of moderate or higher, or a license outside the allowlist (MIT, MIT-0, ISC, BSD, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense, Python-2.0, Zlib; MPL-2.0 and CC-BY for development dependencies only);
  - `npm audit signatures` reports a missing or invalid registry signature or provenance attestation;
  - the lockfile adds a package with an install script, more than 15 packages that are new to the tree, or a package that does not resolve from `registry.npmjs.org`;
  - a check fails, or the CI does not finish within 75 minutes.
- **Major updates** get the `major-update` label and a comment; a person reads the changelog and merges by hand.

The gate script runs from the default branch and reads lockfiles and reports as data; it never runs code from the pull request. Only the surface job installs (without lifecycle scripts) and builds the pull request, with a read-only token. Merges made with `GITHUB_TOKEN` do not start `release.yml`, so a dependency update ships with the next regular release.
