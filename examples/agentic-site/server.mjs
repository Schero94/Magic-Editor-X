/**
 * Starts the MAW reference front end on 127.0.0.1 (default port 4321).
 *
 * Run from the repository root after `npm run build`:
 *   node examples/agentic-site/server.mjs
 * or without a build, from the sources:
 *   node --conditions=source examples/agentic-site/server.mjs
 */
import http from 'node:http';
import { readFileSync } from 'node:fs';
import * as agentic from 'magic-editor-x/agentic';
import * as render from 'magic-editor-x/render';
import { createSite, toNodeListener } from './site.mjs';

const port = Number(process.env.PORT) || 4321;
const baseUrl = process.env.PUBLIC_URL || 'https://www.example.test';
const { entries, offers, sections } = JSON.parse(
  readFileSync(new URL('./fixtures/articles.json', import.meta.url), 'utf8')
);
// 2.28: the browser module `magic-editor-x/webmcp` is one self-contained file; the demo serves it
// as /assets/webmcp.mjs. A real site bundles it with its own front-end code instead.
const webmcp = { script: readFileSync(new URL(import.meta.resolve('magic-editor-x/webmcp')), 'utf8') };
// Click counts stay in memory here. A real site posts each event to Strapi:
// fetch(`${STRAPI}/api/magic-editor-x/agentic/events`, { method: 'POST', body: JSON.stringify(event), ... })
const clicks = new Map();
const onEvent = (event) => {
  const key = `${event.type}:${event.offer || event.campaign}`;
  clicks.set(key, (clicks.get(key) || 0) + 1);
};
const { handle } = createSite({ agentic, render, entries, offers, sections, webmcp, baseUrl, onEvent });

http.createServer(toNodeListener(handle)).listen(port, '127.0.0.1', () => {
  console.log(`MAW demo on http://127.0.0.1:${port}/ (public URL in the output: ${baseUrl})`);
});
