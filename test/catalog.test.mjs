// filename: test/catalog.test.mjs
// Compound parts, crossing ramps / deck clearance, shoulders, lane-change curves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, partLen } from '../js/parts.js';
import { applyPiece, chain, resolveLayout, findOverlaps, samplePiece } from '../js/geometry.js';
import { reverseChain, mirrorChain, applySpecials } from '../js/ops.js';

const parts = partIndex();
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const O = { x: 0, y: 0, h: 0 };

test('lane-change curve lands where a straight + R1 60° curve would', () => {
  for (const [sku, dir] of [['30362', 'L'], ['30363', 'L'], ['30364', 'R'], ['30365', 'R']]) {
    const a = applyPiece(O, parts.get(sku), null);
    const b = applyPiece(applyPiece(O, parts.get('20509'), null), parts.get('20571'), dir);
    near(a.x, b.x); near(a.y, b.y); near(a.h, b.h);
    // flipped = curve first, then straight
    const c = applyPiece(O, parts.get(sku), null, true);
    const d = applyPiece(applyPiece(O, parts.get('20571'), dir), parts.get('20509'), null);
    near(c.x, d.x); near(c.y, d.y);
  }
});

test('hairpin turns 180° and lands one R1 diameter over', () => {
  const p = parts.get('20613');
  const e = applyPiece(O, p, 'L');
  near(e.h, Math.PI); near(e.y, 600); near(e.x, 0, 1e-6);
  near(partLen(p), 2 * 258.75 + Math.PI * 300);
  const m = resolveLayout({ start: O, pieces: [{ sku: '20613', dir: 'L' }] }, parts, {}, { unlimited: true });
  near(m.turn, 180);
});

test('ramps climb half a deck each and the loop must come back down', () => {
  const up = chain(O, [{ sku: '20587', dir: 'U' }, { sku: '20587', dir: 'U' }, { sku: '20509' }], parts);
  assert.equal(up.endZ, 1);
  assert.equal(up.placed[2].z0, 1);
  const pieces = [];
  for (let h = 0; h < 2; h++) { pieces.push({ sku: '20587', dir: h ? 'D' : 'U' }); pieces.push({ sku: '20587', dir: h ? 'D' : 'U' }); for (let i = 0; i < 3; i++) pieces.push({ sku: '20571', dir: 'L' }); }
  const m = resolveLayout({ start: O, pieces }, parts, {}, { unlimited: true });
  assert.ok(m.closure.closed); assert.equal(m.endZ, 0);
  const bad = resolveLayout({ start: O, pieces: pieces.map((p) => p.sku === '20587' ? { ...p, dir: 'U' } : p) }, parts, {}, { unlimited: true });
  assert.ok(bad.issues.some((i) => i.title.startsWith('Loop ends at a different height')));
});

test('bridge parts pass over track below, except at a ramp foot', () => {
  const mk = (i, a, z, s0) => {
    const part = parts.get('20509');
    const pts = samplePiece(a, part, null, 30);
    return { i, part, a, pts, s0, len: 345, z0: z, z1: z };
  };
  const cross = (zTop) => findOverlaps([mk(0, { x: 0, y: 0, h: 0 }, zTop, 0), mk(1, { x: 172, y: -172, h: Math.PI / 2 }, 0, 5000)], false, 6000);
  assert.equal(cross(0).size, 2);
  assert.equal(cross(1).size, 0);
  assert.equal(cross(0.2).size, 2); // foot of a ramp, still on the table
  assert.equal(cross(0.5).size, 0); // bridge parts run over track below
  assert.equal(cross(0.7).size, 0);
});

test('reverse and mirror keep compound + ramp layouts closed and level', () => {
  const pieces = [
    { sku: '30363' }, { sku: '20571', dir: 'L' }, { sku: '20571', dir: 'L' },
    { sku: '20587', dir: 'U' }, { sku: '20587', dir: 'D' },
    { sku: '20571', dir: 'L' }, { sku: '20571', dir: 'L' }, { sku: '20571', dir: 'L' }, { sku: '20509' },
  ];
  const base = resolveLayout({ start: O, pieces }, parts, {}, { unlimited: true });
  assert.ok(base.closure.closed, `gap ${base.closure.gap}`);
  for (const r of [reverseChain(O, pieces, parts), mirrorChain(O, pieces, parts)]) {
    const m = resolveLayout({ start: r.start, pieces: r.pieces }, parts, {}, { unlimited: true });
    assert.ok(m.closure.closed, `gap ${m.closure.gap}`);
    assert.equal(m.endZ, 0); assert.equal(m.minZ, 0);
    near(m.length, base.length);
  }
  const rv = reverseChain(O, pieces, parts).pieces;
  assert.equal(rv[rv.length - 1].sku, '30364'); // left out→in driven backwards = right in→out
  assert.equal(mirrorChain(O, pieces, parts).pieces[0].sku, '30365');
});

const oval = () => {
  const o = [];
  for (let h = 0; h < 2; h++) { for (let i = 0; i < 3; i++) o.push({ sku: '20509' }); for (let i = 0; i < 3; i++) o.push({ sku: '20571', dir: 'L' }); }
  return o;
};

test('shoulder counts: curves only, then all the way round', () => {
  const c = resolveLayout({ start: O, pieces: oval(), borders: 'curves' }, parts, {}, { unlimited: true });
  assert.equal(c.counts['20561'], 6);
  assert.equal(c.counts['20598'], 4); // two curve runs, two ends each
  assert.equal(c.counts['20560'], undefined);
  const f = resolveLayout({ start: O, pieces: oval(), borders: 'full' }, parts, {}, { unlimited: true });
  assert.equal(f.counts['20560'], 12);
  assert.equal(f.counts['20551'], 6);
  assert.equal(f.counts['20598'] || 0, 0); // closed and bordered all round
  assert.ok(f.bbox.w > c.bbox.w - 1);
  const short = resolveLayout({ start: O, pieces: oval(), borders: 'curves' }, parts, { '20509': 6, '20571': 6 });
  assert.ok(short.issues.some((i) => i.title.startsWith('Shoulders short')));
  assert.ok(!short.issues.some((i) => i.title.startsWith('Short ') && i.title.includes('Outside')));
});

test('specials fall back to a lane-change curve when no straight run is long enough', () => {
  const pieces = [{ sku: '20509' }, { sku: '20571', dir: 'L' }, { sku: '20571', dir: 'L' }, { sku: '20571', dir: 'L' }];
  const have = (s) => ({ '30363': 1 })[s] ?? 0;
  const r = applySpecials(pieces, parts, have, { lc: 1 });
  assert.equal(r.placed.lc, 1);
  assert.equal(r.pieces[0].sku, '30363');
  const a = chain(O, pieces, parts), b = chain(O, r.pieces, parts);
  near(a.end.x, b.end.x); near(a.end.y, b.end.y);
});

test('figure-8 over a crossing hump: no collision, back to table level', () => {
  const pcs = [];
  for (const d of ['U', 'U', 'D', 'D']) pcs.push({ sku: '20587', dir: d });
  for (let i = 0; i < 9; i++) pcs.push({ sku: '20573', dir: 'L' });
  for (let i = 0; i < 4; i++) pcs.push({ sku: '20509' });
  for (let i = 0; i < 9; i++) pcs.push({ sku: '20573', dir: 'R' });
  const m = resolveLayout({ start: { x: 0, y: 0, h: Math.PI / 4 }, pieces: pcs }, parts, {}, { unlimited: true });
  assert.ok(m.closure.near, `gap ${m.closure.gap}`);
  assert.equal(m.overlaps.size, 0);
  assert.equal(m.endZ, 0);
  const flat = resolveLayout({ start: { x: 0, y: 0, h: Math.PI / 4 }, pieces: pcs.map((p) => p.sku === '20587' ? { sku: '20509' } : p) }, parts, {}, { unlimited: true });
  assert.ok(flat.overlaps.size > 0);
});

test('shoulder runs: one run per side, merged across start/finish, loop when all round', async () => {
  const { shoulderRuns } = await import('../js/geometry.js');
  const full = resolveLayout({ start: O, pieces: oval(), borders: 'full' }, parts, {}, { unlimited: true });
  const fr = shoulderRuns(full.placed, true);
  assert.equal(fr.length, 2);
  assert.ok(fr.every((r) => r.loop));
  assert.ok(Math.abs(fr[0].len - full.length) < 1);
  const cur = resolveLayout({ start: O, pieces: oval(), borders: 'curves' }, parts, {}, { unlimited: true });
  const cr = shoulderRuns(cur.placed, true);
  // an oval has two curve ends, each bordered on the outside only
  assert.equal(cr.length, 2);
  assert.ok(cr.every((r) => !r.loop && r.pts.length > 3 && r.pts.at(-1).t === r.len));
  // shoulder end pieces: two per run
  assert.equal(cur.counts['20598'], 4);
});
