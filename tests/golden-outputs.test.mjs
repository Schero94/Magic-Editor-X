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

test('2.30: a stored AI provenance record changes no output without the provenance option', () => {
  const expected = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8'));
  const provenance = { origin: 'ai-generated', editoriallyReviewed: true, reviewedAt: '2026-12-09' };
  // The legacy fixture is a JSON string inside a JSON file: the record goes into the inner object.
  const withRecord = (value) => {
    if (typeof value !== 'string') return { ...value, provenance };
    const inner = JSON.parse(value);
    return typeof inner === 'string'
      ? JSON.stringify(JSON.stringify({ ...JSON.parse(inner), provenance }))
      : JSON.stringify({ ...inner, provenance });
  };
  const actual = JSON.parse(JSON.stringify(goldenOutputs(withRecord)));
  for (const key of Object.keys(expected)) {
    // `json` is the stored value itself, so it shows the record.
    if (key.endsWith('/resolved/json')) {
      if (actual[key] && typeof actual[key] === 'object')
        assert.deepEqual(actual[key].provenance, provenance, key);
      continue;
    }
    assert.deepEqual(actual[key], expected[key], key);
  }
});
