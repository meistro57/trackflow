// filename: test/version.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../js/version.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('version.js, package.json and CHANGELOG.md agree', () => {
  assert.equal(JSON.parse(read('package.json')).version, VERSION);
  const top = read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m);
  assert.ok(top, 'CHANGELOG has a ## [x.y.z] entry');
  assert.equal(top[1], VERSION);
});
