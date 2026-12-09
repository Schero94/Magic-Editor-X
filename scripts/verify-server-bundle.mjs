import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runIsolated } from './run-isolated.mjs';

const require = createRequire(import.meta.url);

// Each server bundle format loads in its own process: Strapi loads only one,
// both keep yjs external, and a process that loads Yjs twice fails the check.
const serverEntry = fileURLToPath(new URL('./verify-server-entry.mjs', import.meta.url));
for (const format of ['cjs', 'esm']) runIsolated([serverEntry, format]);

console.log('Magic Editor X CJS and ESM server bundles load with all Strapi plugin exports');

const cjsRender = require('../dist/render/index.js');
const esmRender = await import('../dist/render/index.mjs');
const smoke = {
  blocks: [
    { id: 'a', type: 'header', data: { text: 'Hello <b>world</b>', level: 2 } },
    { id: 'b', type: 'paragraph', data: { text: '<img src=x onerror=alert(1)>Safe' } },
  ],
};
for (const [format, render] of [
  ['CJS', cjsRender],
  ['ESM', esmRender],
]) {
  for (const name of ['renderHtml', 'renderText', 'renderMarkdown']) {
    if (typeof render[name] !== 'function') throw new Error(`${format} render bundle must export ${name}`);
  }
  const html = render.renderHtml(smoke);
  if (html !== '<h2 class="mex-header">Hello <b>world</b></h2>\n<p class="mex-paragraph">Safe</p>')
    throw new Error(`${format} render bundle produced unexpected HTML`);
  if (
    render.renderText(smoke) !== 'Hello world\n\nSafe' ||
    render.renderMarkdown(smoke) !== '## Hello **world**\n\nSafe'
  )
    throw new Error(`${format} render bundle produced unexpected text or Markdown`);
}

console.log('Magic Editor X CJS and ESM render bundles load and render');

// 2.21 Magic Agentic Web (`magic-editor-x/agentic`): both formats build a valid MAW document.
const cjsAgentic = require('../dist/agentic/index.js');
const esmAgentic = await import('../dist/agentic/index.mjs');
for (const [format, agentic] of [
  ['CJS', cjsAgentic],
  ['ESM', esmAgentic],
]) {
  for (const name of ['renderAgentic', 'validateAgentic', 'negotiateRepresentation', 'buildManifest'])
    if (typeof agentic[name] !== 'function') throw new Error(`${format} agentic bundle must export ${name}`);
  const doc = agentic.renderAgentic(smoke, { document: { title: 'Smoke' } });
  if (doc.schemaVersion !== '1.0' || agentic.validateAgentic(doc).length)
    throw new Error(`${format} agentic bundle produced an invalid MAW document`);
}
console.log('Magic Editor X CJS and ESM agentic bundles load and build MAW 1.0');

// 2.28 WebMCP (`magic-editor-x/webmcp`): both formats build the article tools of a MAW document and
// resolve as unsupported without a browser; the React and Vue bundles keep it a separate import.
const cjsWebMcp = require('../dist/webmcp/index.js');
const esmWebMcp = await import('../dist/webmcp/index.mjs');
for (const [format, webmcp] of [
  ['CJS', cjsWebMcp],
  ['ESM', esmWebMcp],
]) {
  for (const name of ['registerWebMcpTools', 'registerSiteTools', 'webMcpArticleTools', 'webMcpAvailability'])
    if (typeof webmcp[name] !== 'function') throw new Error(`${format} webmcp bundle must export ${name}`);
  const doc = cjsAgentic.renderAgentic(smoke, { document: { title: 'Smoke' } });
  const tools = webmcp.webMcpArticleTools(doc);
  if (!tools || tools[0].name !== 'read-article')
    throw new Error(`${format} webmcp bundle built no article tools`);
  const result = await webmcp.registerWebMcpTools({ document: doc });
  if (result.status !== 'unsupported')
    throw new Error(`${format} webmcp bundle must be unsupported outside a browser`);
}
for (const name of ['react', 'vue']) {
  const extra = (await readdir(new URL(`../dist/${name}/`, import.meta.url))).filter(
    (file) => !file.startsWith('index.')
  );
  if (extra.length) throw new Error(`dist/${name} has files the bundle does not use: ${extra.join(', ')}`);
}
for (const file of ['react/index.mjs', 'react/index.js', 'vue/index.mjs', 'vue/index.js']) {
  const source = await readFile(new URL(`../dist/${file}`, import.meta.url), 'utf8');
  if (!source.includes('import("magic-editor-x/webmcp")') || source.includes('registerBatch'))
    throw new Error(`dist/${file} must load magic-editor-x/webmcp lazily, not bundle it`);
}
console.log('Magic Editor X CJS and ESM webmcp bundles load; React and Vue load them lazily');

// The declarations next to the bundles resolve every relative import inside dist.
for (const name of ['render', 'react', 'vue', 'blocks', 'math', 'agentic', 'webmcp'])
  for (const file of ['index.d.ts', 'index.d.mts']) {
    const types = await readFile(new URL(`../dist/${name}/${file}`, import.meta.url), 'utf8');
    const left = types.match(/(?:from |import\()'\.\/[a-z]+\.js'/);
    if (left) throw new Error(`dist/${name}/${file} has an unresolved import: ${left[0]}`);
  }
console.log('Magic Editor X type declarations in dist resolve their imports');

// Custom block SDK (`magic-editor-x/blocks`): both formats define a block that
// the render bundle (a separate bundle) accepts through the `blocks` option.
const cjsBlocks = require('../dist/blocks/index.js');
const esmBlocks = await import('../dist/blocks/index.mjs');
for (const [format, blocks] of [
  ['CJS', cjsBlocks],
  ['ESM', esmBlocks],
]) {
  for (const name of ['defineBlock', 'blockJsonSchema', 'BlockDefinitionError'])
    if (typeof blocks[name] !== 'function') throw new Error(`${format} blocks bundle must export ${name}`);
  const card = blocks.defineBlock({
    name: 'verifyCard',
    schema: { title: { type: 'text', max: 20 }, link: { type: 'url' } },
    render: (block, { h }) =>
      h('aside', { class: 'card' }, h('a', { href: block.data.link }, block.data.title)),
  });
  const value = {
    blocks: [
      { id: 'v', type: 'verifyCard', data: { title: '<b>Hi</b>', link: 'javascript:alert(1)', x: 1 } },
    ],
  };
  const html = cjsRender.renderHtml(value, { blocks: [card] });
  if (html !== '<aside class="card"><a>&lt;b&gt;Hi&lt;/b&gt;</a></aside>')
    throw new Error(`${format} blocks bundle definition rendered unexpected HTML: ${html}`);
  if (blocks.blockJsonSchema(card).additionalProperties !== false)
    throw new Error(`${format} blocks bundle produced an unexpected JSON Schema`);
}
for (const file of ['../dist/blocks/index.mjs', '../dist/blocks/index.js']) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  if (/\b(require\(|from |import\()["'](node:|react|react-dom|vue|zod)/.test(source))
    throw new Error(`${file} must not import Node built-ins, a framework or zod`);
}

console.log('Magic Editor X CJS and ESM blocks bundles load and define blocks the renderers accept');

// Math helper (`magic-editor-x/math`, 2.4): both formats render MathML that the
// render bundle accepts through its allow-list; hostile TeX renders nothing unsafe.
const cjsMath = require('../dist/math/index.js');
const esmMath = await import('../dist/math/index.mjs');
for (const [format, math] of [
  ['CJS', cjsMath],
  ['ESM', esmMath],
]) {
  for (const name of ['renderMath', 'checkMath'])
    if (typeof math[name] !== 'function') throw new Error(`${format} math bundle must export ${name}`);
  const value = {
    blocks: [
      { id: 'm', type: 'math', data: { tex: '\\frac{a}{b}' } },
      { id: 'p', type: 'paragraph', data: { text: 'x <span data-mex-math>\\includegraphics{x.png}</span>' } },
    ],
  };
  const html = cjsRender.renderHtml(value, { math: math.renderMath });
  if (!html.includes('<mfrac><mi>a</mi><mi>b</mi></mfrac>') || /<img|style=/.test(html))
    throw new Error(`${format} math bundle rendered unexpected HTML: ${html}`);
  if (!html.includes('\\(\\includegraphics{x.png}\\)'))
    throw new Error(`${format} math bundle did not fall back for untrusted TeX`);
  if (math.checkMath('\\frac{').ok !== false) throw new Error(`${format} math bundle accepted invalid TeX`);
}
for (const file of ['../dist/math/index.mjs', '../dist/math/index.js']) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  if (/\b(require\(|from |import\()["'](node:|react|react-dom|vue|zod)/.test(source))
    throw new Error(`${file} must not import Node built-ins, a framework or zod`);
}

console.log('Magic Editor X CJS and ESM math bundles render TeX through the render bundle');

// Framework components: both formats load with the caller's framework and
// render the same HTML as renderHtml (Vue fragment markers removed).
const frameworkSmoke = {
  blocks: [
    ...smoke.blocks,
    { id: 'c', type: 'code', data: { code: 'a\nb' } },
    { id: 'd', type: 'raw', data: { html: '<i>raw</i><script>alert(1)</script>' } },
  ],
};
const frameworkOptions = {
  code: { lineNumbers: true, copyButton: true },
  rawHtml: 'allow',
  sanitizeRaw: (html) => cjsRender.inlineToHtml(html),
};
const expectedHtml = cjsRender.renderHtml(frameworkSmoke, frameworkOptions);
if (/<script/i.test(expectedHtml) || !expectedHtml.includes('mex-code-copy'))
  throw new Error('render bundle produced unexpected framework smoke HTML');

const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const cjsReact = require('../dist/react/index.js');
const esmReact = await import('../dist/react/index.mjs');
for (const [format, mod] of [
  ['CJS', cjsReact],
  ['ESM', esmReact],
]) {
  if (typeof mod.MagicEditorXContent !== 'function' || mod.default !== mod.MagicEditorXContent)
    throw new Error(`${format} react bundle must export MagicEditorXContent`);
  const html = renderToStaticMarkup(
    React.createElement(mod.MagicEditorXContent, { value: frameworkSmoke, options: frameworkOptions })
  );
  if (html !== expectedHtml) throw new Error(`${format} react bundle rendered different HTML`);
}

const { createSSRApp, h } = require('vue');
const { renderToString } = require('vue/server-renderer');
const cjsVue = require('../dist/vue/index.js');
const esmVue = await import('../dist/vue/index.mjs');
for (const [format, mod] of [
  ['CJS', cjsVue],
  ['ESM', esmVue],
]) {
  if (!mod.MagicEditorXContent || mod.default !== mod.MagicEditorXContent)
    throw new Error(`${format} vue bundle must export MagicEditorXContent`);
  const html = await renderToString(
    createSSRApp({
      render: () => h(mod.MagicEditorXContent, { value: frameworkSmoke, options: frameworkOptions }),
    })
  );
  if (html.replace(/<!--[[\]]-->/g, '') !== cjsRender.renderHtml(frameworkSmoke, frameworkOptions))
    throw new Error(`${format} vue bundle rendered different HTML`);
}

for (const file of ['../dist/render/index.mjs', '../dist/render/index.js']) {
  const source = await readFile(new URL(file, import.meta.url), 'utf8');
  if (/\b(require\(|from )["'](react|react-dom|vue)["']/.test(source))
    throw new Error(`${file} must not import a framework`);
}

console.log('Magic Editor X CJS and ESM React and Vue bundles load and render like renderHtml');

// MCP tool worker (2.5): the bundled worker converts in its own thread.
{
  const { Worker } = await import('node:worker_threads');
  const worker = new Worker(new URL('../dist/server/mcp-worker.js', import.meta.url));
  const reply = await new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.postMessage({ id: 1, key: 'fromMarkdown', args: { markdown: '## Hi' }, rawHtml: 'sanitize' });
  });
  await worker.terminate();
  if (reply.failed || reply.result.structuredContent.value.blocks[0].type !== 'header')
    throw new Error('MCP worker bundle did not convert Markdown');
  console.log('Magic Editor X MCP worker bundle converts in a worker thread');
}
