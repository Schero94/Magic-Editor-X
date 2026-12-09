/**
 * Throw-away Strapi host for the paywall leak tests (`npm run test:paywall-host`, 2.20).
 *
 * Boots the installed @strapi/strapi programmatically (no admin build) with the built plugin,
 * users-permissions and GraphQL, SQLite inside a folder under `.tmp/` of this repository, random
 * secrets, `admin.autoOpen: false`, and listens on 127.0.0.1 with a free port. Synthetic content
 * only. The plugin's paywall settings: role `premium` and full-access API tokens are entitled,
 * continue link `/articles/{slug}`, and an `isEntitled` hook that opens entries marked `free`
 * and fails on purpose for the request header `x-mex-test-hook: throw`.
 *
 * `MEX_PLUGIN_DIR` points the host at another copy of the plugin (default: this repository; run
 * `npm run build` first).
 */
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PLUGIN_DIR = process.env.MEX_PLUGIN_DIR ? path.resolve(process.env.MEX_PLUGIN_DIR) : ROOT;

const secret = () => randomBytes(24).toString('base64url');
const EDITOR = 'plugin::magic-editor-x.richtext';
const editor = (options) => ({ type: 'json', customField: EDITOR, ...(options ? { options } : {}) });
const localized = { i18n: { localized: true } };

/**
 * Writes the app (2.24: `agentic` overrides the plugin's agentic config; 2.25: `api` its `api`
 * config): `api::article.article` (Draft & Publish, i18n) with paywalled editor fields at
 * the top level, in a repeatable component and in a dynamic zone, one field with the word
 * fallback, one without a paywall, `api::shelf.shelf` with a relation to articles, and a
 * `favorite` article relation on users-permissions users. With `memo` (2.25) also
 * `api::memo.memo`: an internal type (no Draft & Publish) with a slug and an editor field.
 * @param {{ agentic?: object, api?: object, memo?: boolean }} [options] - Options.
 * @returns {string} App directory.
 * @sideeffect Writes `.tmp/paywall-host-<id>/` in this repository.
 */
const writeApp = ({ agentic, api, memo = false } = {}) => {
  const dir = path.join(ROOT, '.tmp', `paywall-host-${randomBytes(4).toString('hex')}`);
  const file = (relative, content) => {
    mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
    writeFileSync(path.join(dir, relative), typeof content === 'string' ? content : JSON.stringify(content));
  };
  file('public/uploads/.gitkeep', '');
  file('package.json', {
    name: 'mex-paywall-host',
    private: true,
    version: '0.0.0',
    dependencies: { '@strapi/plugin-users-permissions': '*', '@strapi/plugin-graphql': '*' },
  });
  file(
    'config/database.js',
    `module.exports = () => ({ connection: { client: 'sqlite', connection: { filename: ${JSON.stringify(
      path.join(dir, 'data.db')
    )} }, useNullAsDefault: true } });`
  );
  file(
    'config/server.js',
    `module.exports = () => ({ host: '127.0.0.1', port: 0, app: { keys: [${JSON.stringify(secret())}, ${JSON.stringify(
      secret()
    )}] }, logger: { updates: { enabled: false } } });`
  );
  file(
    'config/admin.js',
    `module.exports = () => ({ autoOpen: false, auth: { secret: ${JSON.stringify(secret())} }, apiToken: { salt: ${JSON.stringify(
      secret()
    )} }, transfer: { token: { salt: ${JSON.stringify(secret())} } }, secrets: { encryptionKey: ${JSON.stringify(secret())} } });`
  );
  file(
    'config/plugins.js',
    `module.exports = () => ({
  'users-permissions': { enabled: true, config: { jwtSecret: ${JSON.stringify(secret())} } },
  graphql: { enabled: true, config: { landingPage: false, playgroundAlways: false } },
  'magic-editor-x': {
    enabled: true,
    resolve: ${JSON.stringify(PLUGIN_DIR)},
    config: {
      collaboration: { enabled: false },${api ? `\n      api: ${JSON.stringify(api)},` : ''}
      agentic: ${JSON.stringify({ enabled: true, publicUrl: 'https://www.example.test', ...(agentic || {}) })},
      paywall: {
        roles: ['premium'],
        apiTokens: ['full-access'],
        continueUrl: '/articles/{slug}',
        offers: [
          {
            id: 'monthly-pass',
            title: 'Monthly pass',
            billingModel: 'subscription',
            billingInterval: { unit: 'month', count: 1 },
            price: { amount: '4.99', currency: 'EUR' },
            url: '/subscribe?plan=monthly',
          },
        ],
        isEntitled: ({ ctx, entry, entitled }) => {
          if (ctx && ctx.get && ctx.get('x-mex-test-hook') === 'throw') throw new Error('synthetic hook failure');
          if (entry && entry.attributes && entry.attributes.free === true) return true;
          return entitled;
        },
      },
    },
  },
});`
  );
  file('src/index.js', 'module.exports = { register() {}, bootstrap() {} };');
  // Users get a relation to an article (Strapi's documented plugin extension), so /api/users/me can
  // populate a paywalled entry.
  file(
    'src/extensions/users-permissions/strapi-server.js',
    `module.exports = (plugin) => {
  plugin.contentTypes.user.schema.attributes.favorite = { type: 'relation', relation: 'manyToOne', target: 'api::article.article' };
  return plugin;
};`
  );
  file('src/components/blocks/section.json', {
    collectionName: 'components_blocks_sections',
    info: { displayName: 'Section' },
    attributes: { heading: { type: 'string' }, text: editor({ paywall: 'break' }) },
  });
  file('src/components/blocks/note.json', {
    collectionName: 'components_blocks_notes',
    info: { displayName: 'Note' },
    attributes: { label: { type: 'string' }, body: editor({ paywall: 'break' }) },
  });
  file('src/api/article/content-types/article/schema.json', {
    kind: 'collectionType',
    collectionName: 'articles',
    info: { singularName: 'article', pluralName: 'articles', displayName: 'Article' },
    options: { draftAndPublish: true },
    pluginOptions: localized,
    attributes: {
      title: { type: 'string', pluginOptions: localized },
      slug: { type: 'uid', targetField: 'title' },
      free: { type: 'boolean', default: false },
      body: { ...editor({ paywall: 'break', paywallOffer: 'monthly-pass' }), pluginOptions: localized },
      summary: { ...editor({ paywall: 'words', paywallPreview: 5 }), pluginOptions: localized },
      notes: { ...editor(), pluginOptions: localized },
      sections: {
        type: 'component',
        component: 'blocks.section',
        repeatable: true,
        pluginOptions: localized,
      },
      zone: { type: 'dynamiczone', components: ['blocks.note'], pluginOptions: localized },
    },
  });
  file('src/api/shelf/content-types/shelf/schema.json', {
    kind: 'collectionType',
    collectionName: 'shelves',
    info: { singularName: 'shelf', pluralName: 'shelves', displayName: 'Shelf' },
    options: { draftAndPublish: false },
    attributes: {
      name: { type: 'string' },
      articles: { type: 'relation', relation: 'oneToMany', target: 'api::article.article' },
    },
  });
  if (memo)
    file('src/api/memo/content-types/memo/schema.json', {
      kind: 'collectionType',
      collectionName: 'memos',
      info: { singularName: 'memo', pluralName: 'memos', displayName: 'Memo' },
      options: { draftAndPublish: false },
      attributes: {
        title: { type: 'string' },
        slug: { type: 'uid', targetField: 'title' },
        body: editor(),
      },
    });
  for (const api of ['article', 'shelf', ...(memo ? ['memo'] : [])])
    for (const name of ['controllers', 'routes', 'services'])
      file(
        `src/api/${api}/${name}/${api}.js`,
        `module.exports = require('@strapi/strapi').factories.createCore${
          { controllers: 'Controller', routes: 'Router', services: 'Service' }[name]
        }('api::${api}.${api}');`
      );
  return dir;
};

/**
 * Boots and starts the host.
 * @param {{ agentic?: object, api?: object, memo?: boolean }} [options] - 2.24: `agentic` config
 *   merged over the default (`{ enabled: true, publicUrl: 'https://www.example.test' }`); 2.25:
 *   `api` config and the internal `api::memo.memo` type.
 * @returns {Promise<{ app: object, baseUrl: string, destroy: () => Promise<void> }>} Running host.
 * @throws {Error} When the plugin is not built or Strapi fails to start.
 * @sideeffect Writes and later deletes `.tmp/paywall-host-<id>/`; listens on 127.0.0.1.
 */
export const startHost = async ({ agentic, api, memo } = {}) => {
  if (!existsSync(path.join(PLUGIN_DIR, 'dist/server/index.js')))
    throw new Error(`the plugin in ${PLUGIN_DIR} is not built (npm run build)`);
  const appDir = writeApp({ agentic, api, memo });
  const { createStrapi } = require('@strapi/strapi');
  let app;
  try {
    app = await createStrapi({ appDir, distDir: appDir, autoReload: false, serveAdminPanel: false }).load();
    await app.listen();
  } catch (error) {
    rmSync(appDir, { recursive: true, force: true });
    throw error;
  }
  const { port } = app.server.httpServer.address();
  return {
    app,
    baseUrl: `http://127.0.0.1:${port}`,
    destroy: async () => {
      await app.destroy();
      rmSync(appDir, { recursive: true, force: true });
    },
  };
};

/**
 * Small JSON client.
 * @param {string} baseUrl - Host URL.
 * @returns {(method: string, url: string, options?: { token?: string, body?: unknown, headers?: object }) => Promise<{ status: number, body: any, text: string, headers: Headers }>} Caller.
 */
export const apiClient =
  (baseUrl) =>
  async (method, url, { token, body, headers = {} } = {}) => {
    const response = await fetch(baseUrl + url, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // not JSON
    }
    return { status: response.status, body: parsed, text, headers: response.headers };
  };
