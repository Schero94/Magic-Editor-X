/**
 * Release pipeline contract: semantic-release configuration, pinned workflows,
 * Dependabot cooldowns and the package file list. The local release notes
 * plugin is covered by tests/release-notes.test.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

test('semantic-release keeps the v<version> tags and generates the notes after the changelog plugin', () => {
  const config = JSON.parse(read('.releaserc.json'));
  assert.equal(config.tagFormat, 'v${version}');
  assert.deepEqual(config.branches, ['main']);
  const names = config.plugins.map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
  assert.deepEqual(names, [
    '@semantic-release/commit-analyzer',
    '@semantic-release/changelog',
    './scripts/release-unreleased.mjs',
    '@semantic-release/npm',
    '@semantic-release/github',
    '@semantic-release/git',
  ]);
  const github = config.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === '@semantic-release/github'
  )[1];
  assert.equal(github.successComment, false);
  assert.equal(github.failComment, false);
  assert.equal(github.releasedLabels, false);
});

test('CHANGELOG.md has at most one [Unreleased] section and it sits above every release', () => {
  const text = read('CHANGELOG.md');
  const headings = text.match(/^## \[Unreleased\]/gm) || [];
  assert.ok(headings.length <= 1);
  if (headings.length === 1) {
    assert.ok(text.indexOf('## [Unreleased]') < text.search(/^#{1,2} \[\d/m));
  }
});

const SHA_PIN = /uses:\s*[\w.-]+\/[\w.-]+(?:\/[\w.-]+)?@[0-9a-f]{40}\b/;

test('every workflow pins actions to a commit SHA and is read-only by default', () => {
  for (const file of ['release.yml', 'ci.yml', 'pages.yml', 'dependency-auto-merge.yml']) {
    const text = read(`.github/workflows/${file}`);
    const uses = text.split('\n').filter((line) => /^\s*-?\s*uses:/.test(line));
    assert.ok(uses.length > 0, `${file} uses actions`);
    for (const line of uses) assert.match(line, SHA_PIN, `${file}: ${line.trim()}`);
    assert.match(text, /^permissions:\n {2}contents: read/m, `${file} defaults to read-only`);
  }
});

test('the release job runs the full gate before publishing with OIDC, token fallback and provenance', () => {
  const text = read('.github/workflows/release.yml');
  for (const step of [
    'npm install --global npm@11',
    'npm ci --ignore-scripts',
    'npm run lint',
    'npm run format:check',
    'npm run build',
    'npm test',
    'npm run verify',
    'npm audit --omit=dev',
  ]) {
    assert.ok(text.includes(step), `release.yml runs ${step}`);
  }
  assert.match(text, /id-token: write/);
  assert.match(text, /NPM_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/);
  assert.match(text, /NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/);
  assert.match(text, /NPM_CONFIG_PROVENANCE: 'true'/);
  assert.ok(text.indexOf('npm audit --omit=dev') < text.indexOf('npx --no-install semantic-release'));
});

test('CI covers every LTS Node major engines.node allows and checks the lockfile with npm 10 and 11', () => {
  const text = read('.github/workflows/ci.yml');
  const { engines } = JSON.parse(read('package.json'));
  const [, low, high] = engines.node.match(/^>=(\d+)\.\d+\.\d+ <=(\d+)\.x\.x$/);
  const majors = [];
  for (let major = Number(low); major <= Number(high); major += 1)
    if (major % 2 === 0) majors.push(`'${major}'`);
  assert.ok(text.includes(`node: [${majors.join(', ')}]`), `ci.yml matrix is [${majors.join(', ')}]`);
  for (const step of [
    'npm run lint',
    'npm run format:check',
    'npm run build',
    'npm test',
    'npm run verify',
    'npm pack --dry-run',
    'npm audit --omit=dev',
    'npm@10 ci --dry-run',
    'npm@11 ci --dry-run',
  ]) {
    assert.ok(text.includes(step), `ci.yml runs ${step}`);
  }
});

test('CI builds and tests the lowest declared Strapi and Design System peers', () => {
  const text = read('.github/workflows/ci.yml');
  const peers = JSON.parse(read('package.json')).peerDependencies;
  const strapi = text.match(/FLOOR_STRAPI: '([\d.]+)'/)?.[1];
  const designSystem = text.match(/FLOOR_DESIGN_SYSTEM: '([\d.]+)'/)?.[1];
  assert.equal(peers['@strapi/strapi'], `^${strapi}`);
  assert.equal(peers['@strapi/utils'], `^${strapi}`);
  assert.equal(peers['@strapi/design-system'], `^${designSystem}`);
  assert.equal(peers['@strapi/icons'], `^${designSystem}`);
  const job = text.slice(text.indexOf('  peer-floor:'));
  for (const step of ['npm install --no-save', 'npm run build', 'npm test'])
    assert.ok(job.includes(step), step);
});

test('Dependabot waits before proposing releases and never proposes versions the Strapi admin cannot run', () => {
  const text = read('.github/dependabot.yml');
  const [npmPart, actionsPart] = text.split('package-ecosystem: github-actions');
  assert.match(npmPart, /package-ecosystem: npm/);
  assert.match(npmPart, /default-days: 7/);
  assert.match(npmPart, /semver-major-days: 14/);
  assert.match(npmPart, /semver-minor-days: 7/);
  assert.match(npmPart, /semver-patch-days: 7/);
  assert.match(actionsPart, /cooldown:\n {6}default-days: 7\n(?! {6}semver)/);
  for (const name of [
    'react',
    'react-dom',
    'react-intl',
    'react-router-dom',
    'styled-components',
    '@strapi/*',
    '@strapi/design-system',
    '@strapi/icons',
  ]) {
    assert.ok(text.includes(`dependency-name: '${name}'`), `ignores ${name}`);
  }
});

test('the package ships only build output, the data contract and the top-level docs', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.files, [
    'dist',
    'schema',
    'types',
    'bin',
    'strapi-admin.js',
    'strapi-server.js',
    'README.md',
    'LICENSE',
    'CHANGELOG.md',
  ]);
  for (const entry of pkg.files) assert.doesNotMatch(entry, /docs|tests|pics|scripts/);
  assert.equal(pkg.name, 'magic-editor-x');
  // The CLI is self-contained (Node built-ins and the project's own @strapi/strapi).
  assert.deepEqual(pkg.bin, { 'magic-editor-x': 'bin/magic-editor-x.mjs' });
  assert.doesNotMatch(read('bin/magic-editor-x.mjs'), /from '\.\.?\//);
  assert.equal(pkg.homepage, 'https://schero94.github.io/Magic-Editor-X/');
  // strapi-plugin build requires `source` and `default`; types sit next to the bundles (dist/render/index.d.ts, .d.mts).
  assert.deepEqual(pkg.exports['./render'], {
    source: './shared/render/index.mjs',
    import: './dist/render/index.mjs',
    require: './dist/render/index.js',
    default: './dist/render/index.js',
  });
  // Framework components: the framework is the caller's (optional peer for Vue, admin peer for React).
  for (const [name, source] of [
    ['react', './shared/frameworks/react.mjs'],
    ['vue', './shared/frameworks/vue.mjs'],
  ]) {
    assert.deepEqual(pkg.exports[`./${name}`], {
      source,
      import: `./dist/${name}/index.mjs`,
      require: `./dist/${name}/index.js`,
      default: `./dist/${name}/index.js`,
    });
    assert.ok(read(`types/${name}.d.ts`).includes('MagicEditorXContent'), name);
  }
  assert.equal(pkg.peerDependencies.vue, '^3.5.0');
  assert.deepEqual(pkg.peerDependenciesMeta.vue, { optional: true });
  assert.equal(pkg.peerDependencies.react, '^18.0.0 || ^19.0.0');
  assert.ok(pkg.devDependencies.vue, 'vue is a devDependency for the tests');
  assert.equal(pkg.dependencies.vue, undefined);
  // The core renderer and the server never import a framework.
  assert.doesNotMatch(read('scripts/build-server-bundle.mjs'), /renderOptions = \{[^}]*external/);
  assert.equal(pkg.exports['./schema'], './schema/magic-editor-x.schema.json');
  assert.equal(pkg.exports['./types'], './types/index.d.ts');
  // 2.28 WebMCP: a browser module of its own; the polyfill and the types are for the tests only.
  assert.deepEqual(pkg.exports['./webmcp'], {
    source: './shared/webmcp/index.mjs',
    import: './dist/webmcp/index.mjs',
    require: './dist/webmcp/index.js',
    default: './dist/webmcp/index.js',
  });
  assert.ok(read('types/webmcp.d.ts').includes('registerWebMcpTools'));
  for (const name of ['@w3c/webmcp-polyfill', 'webmcp-types']) {
    assert.ok(pkg.devDependencies[name], `${name} is a devDependency`);
    assert.equal((pkg.dependencies || {})[name], undefined, `${name} is never shipped`);
    assert.equal((pkg.peerDependencies || {})[name], undefined);
  }
});
