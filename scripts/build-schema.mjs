/**
 * Writes the published JSON Schemas from their sources:
 * - `schema/magic-editor-x.schema.json` (a stored field value) from `shared/schema.mjs`;
 * - `schema/maw-1.0.schema.json` (Magic Agentic Web 1.0, 2.21) from `shared/agentic/schema.mjs`.
 * Run `npm run schema` after changing the block policies or the agentic layer; the unit tests
 * fail when a committed file is out of date.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { buildEditorSchema } from '../shared/schema.mjs';
import { buildAgenticSchema } from '../shared/agentic/schema.mjs';

await mkdir(new URL('../schema/', import.meta.url), { recursive: true });
const files = [
  ['magic-editor-x.schema.json', buildEditorSchema()],
  ['maw-1.0.schema.json', buildAgenticSchema()],
];
for (const [name, schema] of files) {
  await writeFile(new URL(`../schema/${name}`, import.meta.url), `${JSON.stringify(schema, null, 2)}\n`);
  console.log(`schema/${name} written`);
}
