/**
 * Throw-away Strapi host for the MCP content tool tests (`npm run test:mcp-host`).
 *
 * Boots the installed @strapi/strapi programmatically (no admin build) with the built plugin,
 * SQLite inside a folder under `.tmp/` of this repository (so Strapi and the plugin's
 * dependencies resolve from this repository's node_modules), random secrets, `admin.autoOpen:
 * false`, Strapi's MCP server on and the plugin option `mcp.enabled: true`, and listens on
 * 127.0.0.1 with a free port. Synthetic content only.
 *
 * `MEX_PLUGIN_DIR` points the host at another copy of the plugin (for example an unpacked
 * `npm pack` tarball under `.tmp/`); the default is this repository (run `npm run build` first).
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

/**
 * Writes the app: `api::article.article` (Draft & Publish) with top-level editor fields, a single
 * component, a repeatable component with a nested repeatable component and a dynamic zone whose
 * two components both have an editor field named `body` with different presets.
 * @returns {string} App directory.
 * @sideeffect Writes `.tmp/mcp-host-<id>/` in this repository.
 */
const writeApp = () => {
  const dir = path.join(ROOT, '.tmp', `mcp-host-${randomBytes(4).toString('hex')}`);
  const file = (relative, content) => {
    mkdirSync(path.dirname(path.join(dir, relative)), { recursive: true });
    writeFileSync(path.join(dir, relative), typeof content === 'string' ? content : JSON.stringify(content));
  };
  file('public/uploads/.gitkeep', '');
  file('package.json', { name: 'mex-mcp-host', private: true, version: '0.0.0' });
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
    )}] }, logger: { updates: { enabled: false } }, mcp: { enabled: true } });`
  );
  file(
    'config/admin.js',
    `module.exports = () => ({ autoOpen: false, auth: { secret: ${JSON.stringify(secret())} }, apiToken: { salt: ${JSON.stringify(
      secret()
    )} }, transfer: { token: { salt: ${JSON.stringify(secret())} } }, secrets: { encryptionKey: ${JSON.stringify(secret())} } });`
  );
  file(
    'config/plugins.js',
    `module.exports = () => ({ 'magic-editor-x': { enabled: true, resolve: ${JSON.stringify(
      PLUGIN_DIR
    )}, config: { mcp: { enabled: true, writesPerMinute: 1000 }, collaboration: { enabled: false } } } });`
  );
  file('src/index.js', 'module.exports = { register() {}, bootstrap() {} };');
  file('src/components/blocks/note.json', {
    collectionName: 'components_blocks_notes',
    info: { displayName: 'Note' },
    attributes: { label: { type: 'string' }, body: editor({ preset: 'basic' }) },
  });
  file('src/components/blocks/item.json', {
    collectionName: 'components_blocks_items',
    info: { displayName: 'Item' },
    attributes: { label: { type: 'string' }, text: editor() },
  });
  file('src/components/blocks/section.json', {
    collectionName: 'components_blocks_sections',
    info: { displayName: 'Section' },
    attributes: {
      heading: { type: 'string' },
      text: editor(),
      items: { type: 'component', component: 'blocks.item', repeatable: true },
    },
  });
  file('src/components/blocks/quote.json', {
    collectionName: 'components_blocks_quotes',
    info: { displayName: 'Quote' },
    attributes: { caption: { type: 'string' }, body: editor({ preset: 'minimal' }) },
  });
  file('src/api/article/content-types/article/schema.json', {
    kind: 'collectionType',
    collectionName: 'articles',
    info: { singularName: 'article', pluralName: 'articles', displayName: 'Article' },
    options: { draftAndPublish: true },
    attributes: {
      title: { type: 'string' },
      body: editor(),
      summary: editor({ preset: 'minimal' }),
      box: { type: 'component', component: 'blocks.note', repeatable: false },
      sections: { type: 'component', component: 'blocks.section', repeatable: true },
      zone: { type: 'dynamiczone', components: ['blocks.note', 'blocks.quote'] },
    },
  });
  for (const name of ['controllers', 'routes', 'services'])
    file(
      `src/api/article/${name}/article.js`,
      `module.exports = require('@strapi/strapi').factories.createCore${
        { controllers: 'Controller', routes: 'Router', services: 'Service' }[name]
      }('api::article.article');`
    );
  return dir;
};

/**
 * Boots and starts the host.
 * @returns {Promise<{ app: object, baseUrl: string, destroy: () => Promise<void> }>} Running host.
 * @throws {Error} When the plugin is not built or Strapi fails to start.
 * @sideeffect Writes and later deletes `.tmp/mcp-host-<id>/`; listens on 127.0.0.1.
 */
export const startHost = async () => {
  if (!existsSync(path.join(PLUGIN_DIR, 'dist/server/index.js')))
    throw new Error(`the plugin in ${PLUGIN_DIR} is not built (npm run build)`);
  const appDir = writeApp();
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
 * Small JSON client for the admin API.
 * @param {string} baseUrl - Host URL.
 * @returns {(method: string, url: string, options?: { token?: string, body?: unknown }) => Promise<{ status: number, body: any }>} Caller.
 */
export const apiClient =
  (baseUrl) =>
  async (method, url, { token, body } = {}) => {
    const response = await fetch(baseUrl + url, {
      method,
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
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
    return { status: response.status, body: parsed };
  };

/**
 * Registers the first admin (Super Admin) with a random password kept in memory.
 * @param {Function} api - Admin API caller.
 * @returns {Promise<string>} Admin session token.
 * @throws {Error} When the registration fails.
 */
export const registerAdmin = async (api) => {
  const response = await api('POST', '/admin/register-admin', {
    body: {
      firstname: 'Mcp',
      lastname: 'Owner',
      email: 'mcp-owner@example.test',
      password: `Mx1!${randomBytes(12).toString('base64url')}`,
    },
  });
  if (response.status !== 200 && response.status !== 201)
    throw new Error(`register-admin answered ${response.status}`);
  return response.body.data.token;
};
