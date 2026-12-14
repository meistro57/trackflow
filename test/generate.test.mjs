// filename: test/generate.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, starterInventory } from '../js/parts.js';
import { resolveLayout } from '../js/geometry.js';
import { generateLayout } from '../js/generate.js';

const parts = partIndex();
const table = { w: 3658, h: 2134 };
const bigShelf = { ...starterInventory(), '20509': 16, '20577': 12, '20572': 12, '20573': 6, '20578': 12, '30343': 1, '30345': 1, '30356': 1 };

test('symmetric layouts close, fit the table, stay inside inventory', () => {
  for (const fold of [2, 3, 4, 'auto']) {
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = generateLayout({ parts, inventory: bigShelf, table, fold, seed, attempts: 500, specials: { cu: true, lc: 1, pit: 0 } });
      assert.ok(g.ok, `${fold}/${seed}: ${g.msg}`);
      const m = resolveLayout({ start: g.start, pieces: g.pieces, table }, parts, bigShelf);
      assert.ok(m.closure.closed, `${fold}/${seed} gap ${m.closure.gap}`);
      assert.equal(m.overlaps.size, 0, `${fold}/${seed} overlaps`);
      assert.equal(m.offTable.size, 0, `${fold}/${seed} off table`);
      assert.deepEqual(m.shortages, [], `${fold}/${seed} shortages`);
      assert.equal(parts.get(g.pieces[0].sku).special, 'cu', 'loop starts at the Control Unit');
      for (const a of g.alts) {
        const ma = resolveLayout({ start: a.start, pieces: a.pieces, table }, parts, bigShelf);
        assert.ok(ma.closure.closed && !ma.overlaps.size && !ma.offTable.size && !ma.shortages.length);
      }
    }
  }
});

test('starter set generates a closed loop with CU and a lane change', () => {
  const g = generateLayout({ parts, inventory: starterInventory(), table, seed: 132, fold: 2, specials: { cu: true, lc: 1, pit: 0 } });
  assert.ok(g.ok);
  const sp = g.pieces.map((p) => parts.get(p.sku).special);
  assert.ok(sp.includes('cu')); assert.ok(sp.includes('lc'));
});

test('same seed, same layout', () => {
  const o = { parts, inventory: bigShelf, table, seed: 77, fold: 'auto', attempts: 600, specials: { cu: true, lc: 1 } };
  const a = generateLayout(o), b = generateLayout(o);
  assert.ok(a.ok);
  assert.deepEqual(a.pieces, b.pieces);
  assert.deepEqual(a.start, b.start);
});

test('no curves means a clear refusal', () => {
  const g = generateLayout({ parts, inventory: { '20509': 20 }, table, seed: 1, skus: ['20509'] });
  assert.equal(g.ok, false);
});

test('freeform closes or explains', () => {
  const g = generateLayout({ parts, inventory: {}, unlimited: true, table, seed: 5, fold: 'free' });
  if (g.ok) {
    const m = resolveLayout({ start: g.start, pieces: g.pieces, table }, parts, {}, { unlimited: true });
    assert.ok(m.closure.closed && !m.overlaps.size);
  } else assert.ok(g.msg);
});

test('loops drive clockwise by default, counter-clockwise on request', async () => {
  const { loopTurn } = await import('../js/generate.js');
  for (const fold of [2, 3, 'free']) {
    const base = { parts, inventory: {}, unlimited: true, table: { w: 3658, h: 2134 }, seed: 21, fold, specials: { cu: true, lc: 1, pit: 0 }, attempts: 600 };
    const cw = generateLayout(base);
    assert.ok(cw.ok, cw.msg);
    assert.ok(Math.abs(loopTurn(cw.pieces, parts) + 360) < 1e-6, `fold ${fold}: cw turn ${loopTurn(cw.pieces, parts)}`);
    for (const a of cw.alts || []) assert.ok(loopTurn(a.pieces, parts) < 0, 'alternatives are clockwise too');
    const m = resolveLayout({ start: cw.start, pieces: cw.pieces, table: base.table }, parts, {}, { unlimited: true });
    assert.ok(m.closure.closed && !m.overlaps.size && !m.offTable.size, 'still closed, clean and on the table');
    if (cw.pieces.some((x) => parts.get(x.sku).special === 'cu')) assert.equal(parts.get(cw.pieces[0].sku).special, 'cu', 'still starts at the Control Unit');
    const ccw = generateLayout({ ...base, direction: 'ccw' });
    assert.ok(Math.abs(loopTurn(ccw.pieces, parts) - 360) < 1e-6, `fold ${fold}: ccw`);
  }
});
