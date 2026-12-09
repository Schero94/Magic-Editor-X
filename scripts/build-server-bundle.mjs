import { builtinModules } from 'node:module';
import { readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
// ESM-only dependencies are bundled so the CommonJS server entry never has to
// require() an ES module (Node 22 before 22.12 cannot).
const BUNDLED = new Set(['marked', 'htmlparser2']);
const externals = new Set(
  [
    ...builtinModules,
    ...builtinModules.map((name) => `node:${name}`),
    ...Object.keys(packageJson.dependencies || {}),
    ...Object.keys(packageJson.peerDependencies || {}),
  ].filter((name) => !BUNDLED.has(name))
);

const commonOptions = {
  entryPoints: ['server/src/index.js'],
  bundle: true,
  platform: 'node',
  target: ['node22'],
  sourcemap: false,
  minify: false,
  // 2.5: the MCP worker script is a file of its own next to the bundle (see below).
  external: [...externals, './mcp-worker.js'],
  logLevel: 'info',
};

await build({
  ...commonOptions,
  format: 'cjs',
  outfile: 'dist/server/index.js',
});

await build({
  ...commonOptions,
  format: 'esm',
  outfile: 'dist/server/index.mjs',
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
  },
});

// MCP tool worker (2.5): a CommonJS script next to the server bundle, started with
// worker_threads by both the CJS and the ESM bundle (`require.resolve('./mcp-worker.js')`).
await build({
  ...commonOptions,
  entryPoints: ['server/src/utils/mcp-worker.js'],
  format: 'cjs',
  outfile: 'dist/server/mcp-worker.js',
});

// Framework-free renderers (`magic-editor-x/render`): no Node built-ins, no dependencies.
const renderOptions = {
  entryPoints: ['shared/render/index.mjs'],
  bundle: true,
  platform: 'neutral',
  target: ['es2020'],
  sourcemap: false,
  minify: false,
  logLevel: 'info',
};

await build({ ...renderOptions, format: 'esm', outfile: 'dist/render/index.mjs' });
await build({ ...renderOptions, format: 'cjs', outfile: 'dist/render/index.js' });

// Custom block SDK (`magic-editor-x/blocks`): framework-free like the renderers.
const blocksOptions = { ...renderOptions, entryPoints: ['shared/blocks/index.mjs'] };
await build({ ...blocksOptions, format: 'esm', outfile: 'dist/blocks/index.mjs' });
await build({ ...blocksOptions, format: 'cjs', outfile: 'dist/blocks/index.js' });

// Magic Agentic Web (`magic-editor-x/agentic`, 2.21): framework-free like the renderers.
const agenticOptions = { ...renderOptions, entryPoints: ['shared/agentic/index.mjs'] };
await build({ ...agenticOptions, format: 'esm', outfile: 'dist/agentic/index.mjs' });
await build({ ...agenticOptions, format: 'cjs', outfile: 'dist/agentic/index.js' });

// WebMCP helper (`magic-editor-x/webmcp`, 2.28): browser only, one self-contained file.
const webmcpOptions = { ...renderOptions, entryPoints: ['shared/webmcp/index.mjs'] };
await build({ ...webmcpOptions, format: 'esm', outfile: 'dist/webmcp/index.mjs' });
await build({ ...webmcpOptions, format: 'cjs', outfile: 'dist/webmcp/index.js' });

// The React and Vue components load `magic-editor-x/webmcp` with a dynamic import only when the
// browser has WebMCP: it stays a separate import there, so it costs nothing for everyone else.
const webmcpExternal = {
  name: 'webmcp-external',
  setup(builder) {
    builder.onResolve({ filter: /^\.\.\/webmcp\/index\.mjs$/ }, () => ({
      path: 'magic-editor-x/webmcp',
      external: true,
    }));
  },
};

// Math helper (`magic-editor-x/math`, 2.4): Temml stays external (a dependency of the package),
// the shared policy limit is bundled.
const mathOptions = { ...renderOptions, entryPoints: ['shared/math/index.mjs'], external: ['temml'] };
await build({ ...mathOptions, format: 'esm', outfile: 'dist/math/index.mjs' });
await build({ ...mathOptions, format: 'cjs', outfile: 'dist/math/index.js' });

// Framework components (`magic-editor-x/react`, `magic-editor-x/vue`): the
// framework is the caller's (external), the renderer core is bundled in.
for (const [name, external] of [
  ['react', ['react']],
  ['vue', ['vue']],
]) {
  const frameworkOptions = {
    ...renderOptions,
    entryPoints: [`shared/frameworks/${name}.mjs`],
    external,
    plugins: [webmcpExternal],
  };
  await build({ ...frameworkOptions, format: 'esm', outfile: `dist/${name}/index.mjs` });
  await build({ ...frameworkOptions, format: 'cjs', outfile: `dist/${name}/index.js` });
  // strapi-plugin build split the dynamic import into chunks that these bundles do not use.
  for (const file of await readdir(new URL(`../dist/${name}/`, import.meta.url)))
    if (!file.startsWith('index.')) await rm(new URL(`../dist/${name}/${file}`, import.meta.url));
}

// TypeScript finds these next to the resolved file (`index.d.ts` for require, `index.d.mts` for import).
// Every relative import of the declarations points at its place in dist (2.28: all of them, not
// only the first; `import('./index.js')` of the agentic types and the second `./blocks.js` of the
// render types used to stay unresolved).
const typeTargets = {
  index: '../../types/index.js',
  render: '../render/index.js',
  blocks: '../blocks/index.js',
  agentic: '../agentic/index.js',
  webmcp: '../webmcp/index.js',
};
for (const name of ['render', 'react', 'vue', 'blocks', 'math', 'agentic', 'webmcp']) {
  const types = await readFile(new URL(`../types/${name}.d.ts`, import.meta.url), 'utf8');
  const shimmed = types.replace(
    /(from |import\()'\.\/(index|render|blocks|agentic|webmcp)\.js'/g,
    (_, lead, target) => `${lead}'${typeTargets[target]}'`
  );
  await writeFile(new URL(`../dist/${name}/index.d.ts`, import.meta.url), shimmed);
  await writeFile(new URL(`../dist/${name}/index.d.mts`, import.meta.url), shimmed);
}
