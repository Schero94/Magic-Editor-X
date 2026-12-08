// Golden outputs (2.21): the agentic layer is opt-in, so every existing output format of the
// golden set stays byte-identical to the 2.20.0 renderers (tests/helpers/golden-outputs.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { goldenOutputs, GOLDEN_FILE } from './helpers/golden-outputs.mjs';

test('every existing output format is byte-identical to the 2.20.0 golden file', () => {
  const expected = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8'));
  const actual = JSON.parse(JSON.stringify(goldenOutputs()));
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
  for (const key of Object.keys(expected)) assert.deepEqual(actual[key], expected[key], key);
});
