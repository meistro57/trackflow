// filename: test/geometry.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, starterInventory, TRACK_W } from '../js/parts.js';
import { applyPiece, resolveLayout, chain, closureOf, shelfUse } from '../js/geometry.js';
import { reverseChain, mirrorChain, rotateChainTo, applySpecials } from '../js/ops.js';

const parts = partIndex();
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('standard straight moves 345 mm along the heading', () => {
  const p = applyPiece({ x: 0, y: 0, h: Math.PI / 2 }, parts.get('20509'), null);
  near(p.x, 0); near(p.y, 345);
});

test('R1 60° left curve ends where the circle says', () => {
  const p = applyPiece({ x: 0, y: 0, h: 0 }, parts.get('20571'), 'L');
  near(p.x, 300 * Math.sin(Math.PI / 3)); near(p.y, 300 - 300 * Math.cos(Math.PI / 3)); near(p.h, Math.PI / 3);
  const q = applyPiece({ x: 0, y: 0, h: 0 }, parts.get('20571'), 'R');
  near(q.y, -(300 - 300 * Math.cos(Math.PI / 3))); near(q.h, -Math.PI / 3);
});

test('every curve family closes a full circle', () => {
  for (const sku of ['20577', '20571', '20572', '20573', '20578', '20574', '20579']) {
    const p = parts.get(sku), n = 360 / p.ang;
    const pieces = Array.from({ length: n }, () => ({ sku, dir: 'L' }));
    const { end } = chain({ x: 0, y: 0, h: 0 }, pieces, parts);
    const c = closureOf({ x: 0, y: 0, h: 0 }, end);
    assert.ok(c.gap < 1e-6 && c.ang < 1e-6, sku);
  }
});

const oval = () => {
  const o = [];
  for (let h = 0; h < 2; h++) { for (let i = 0; i < 3; i++) o.push({ sku: '20509', dir: null }); for (let i = 0; i < 3; i++) o.push({ sku: '20571', dir: 'L' }); }
  return o;
};

test('oval: lane lengths, closure, inventory', () => {
  const m = resolveLayout({ start: { x: 800, y: 600, h: 0 }, pieces: oval(), table: { w: 3658, h: 2134 } }, parts, starterInventory());
  assert.ok(m.closure.closed);
  near(m.lanes.left, 6 * 345 + 2 * Math.PI * 250, 1e-6);
  near(m.lanes.right, 6 * 345 + 2 * Math.PI * 350, 1e-6);
  assert.equal(m.overlaps.size, 0);
  assert.equal(m.offTable.size, 0);
  assert.equal(m.shortages.length, 0);
  assert.ok(m.issues.some((i) => i.title === 'No Control Unit straight'));
});

test('track that runs over itself is flagged as overlapping', () => {
  // 3 straights east, 270° of R1 left, then 3 straights south — crosses the first run
  const pieces = [];
  for (let i = 0; i < 3; i++) pieces.push({ sku: '20509', dir: null });
  for (let i = 0; i < 9; i++) pieces.push({ sku: '20577', dir: 'L' });
  for (let i = 0; i < 3; i++) pieces.push({ sku: '20509', dir: null });
  const m = resolveLayout({ start: { x: 0, y: 0, h: 0 }, pieces }, parts, {}, { unlimited: true });
  assert.ok(m.overlaps.has(1) || m.overlaps.has(2));
  assert.ok(m.overlaps.has(13) || m.overlaps.has(12));
});

test('off-table pieces are found', () => {
  const m = resolveLayout({ start: { x: 50, y: 50, h: 0 }, pieces: oval(), table: { w: 1000, h: 1000 } }, parts, {}, { unlimited: true });
  assert.ok(m.offTable.size > 0);
  assert.ok(TRACK_W > 0);
});

test('reverse, mirror and re-anchor keep a loop closed and the same length', () => {
  const s = { x: 800, y: 600, h: 0.3 };
  const base = resolveLayout({ start: s, pieces: oval() }, parts, {}, { unlimited: true });
  for (const r of [reverseChain(s, oval(), parts), mirrorChain(s, oval(), parts), rotateChainTo(s, oval(), parts, 4)]) {
    const m = resolveLayout({ start: r.start, pieces: r.pieces }, parts, {}, { unlimited: true });
    assert.ok(m.closure.closed);
    near(m.length, base.length, 1e-6);
  }
  // reverse covers the same ground: start of reversed = end of original
  const rv = reverseChain(s, oval(), parts);
  const { placed } = chain(rv.start, rv.pieces, parts);
  near(placed[placed.length - 1].b.x, s.x, 1e-6); near(placed[placed.length - 1].b.y, s.y, 1e-6);
});

test('digital specials swap into straight runs without moving the track', () => {
  const pieces = oval();
  const have = (sku) => ({ '30352': 1, '30347': 1 })[sku] ?? 0;
  const r = applySpecials(pieces, parts, have, { cu: true, lc: 1, pit: 0 });
  assert.equal(r.placed.cu, 1); assert.equal(r.placed.lc, 1);
  const a = resolveLayout({ start: { x: 0, y: 0, h: 0 }, pieces }, parts, {}, { unlimited: true });
  const b = resolveLayout({ start: { x: 0, y: 0, h: 0 }, pieces: r.pieces }, parts, {}, { unlimited: true });
  near(a.length, b.length, 1e-9); assert.ok(b.closure.closed);
  assert.ok(r.pieces.length < pieces.length);
});

test('shelfUse: share of owned track parts placed, capped, shoulders ignored', () => {
  const inv = { '20509': 10, '20571': 10, '20560': 12, '30352': 0 };
  const u = shelfUse({ '20509': 4, '20571': 12, '20560': 8, '30352': 1 }, inv, parts);
  assert.equal(u.owned, 20);
  assert.equal(u.used, 14);
  assert.equal(u.short, 3);
  assert.equal(Math.round(u.pct), 70);
  assert.equal(shelfUse({}, {}, parts).pct, 0);
});
