// filename: test/units.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ftIn, len, parseLen, setUnits } from '../js/util.js';

test('feet-inch formatting to 1/16', () => {
  assert.equal(ftIn(150.5), `12'-6 1/2"`);
  assert.equal(ftIn(13.5826), `1'-1 9/16"`);
});

test('len() shows mm as ft-in or metric', () => {
  setUnits('imperial');
  assert.equal(len(345), '1\'-1 9/16"');
  assert.equal(len(115), '4 1/2"');
  assert.equal(len(3657.6), `12'-0"`);
  setUnits('metric');
  assert.equal(len(345), '34.5 cm');
  assert.equal(len(3658), '3.66 m');
  setUnits('imperial');
});

test('parseLen accepts shop forms and metric units', () => {
  const mm = (inch) => inch * 25.4;
  const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
  close(parseLen(`12'`, 'imperial'), mm(144));
  close(parseLen(`12'-6"`, 'imperial'), mm(150));
  close(parseLen('12-6', 'imperial'), mm(150));
  close(parseLen('6 1/2', 'imperial'), mm(6.5));
  close(parseLen('120 cm', 'imperial'), 1200);
  close(parseLen('3.6 m', 'imperial'), 3600);
  close(parseLen('360', 'metric'), 3600);
  assert.ok(Number.isNaN(parseLen('abc', 'imperial')));
});
