// filename: test/reshape.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, BASIC_SKUS, starterInventory } from '../js/parts.js';
import { resolveLayout, chain } from '../js/geometry.js';
import { generateLayout } from '../js/generate.js';
import { reshapeLayout, bendPreview } from '../js/reshape.js';

const parts = partIndex();
const table = { w: 3658, h: 2134 };

const cache = new Map();
function loop(seed, inv, unlimited) {
  const key = `${seed}:${unlimited}:${JSON.stringify(inv)}`;
  if (!cache.has(key)) cache.set(key, build(seed, inv, unlimited));
  const c = cache.get(key);
  return { start: { ...c.start }, pieces: c.pieces.map((p) => ({ ...p })) };
}
function build(seed, inv, unlimited) {
  const g = generateLayout({ parts, inventory: inv, unlimited, table, seed, skus: BASIC_SKUS, specials: { cu: true, lc: 1, pit: 0 }, attempts: 1500 });
  assert.ok(g.ok, 'generator made a loop');
  return { start: g.start, pieces: g.pieces };
}

/** A point on the outside of a mostly-straight stretch, and an outward pull. */
function grabOf(layout, k = 0.3) {
  const m = resolveLayout(layout, parts, {}, { unlimited: true });
  const pl = m.placed[Math.floor(m.placed.length * k)];
  const q = pl.pts[Math.floor(pl.pts.length / 2)];
  const cx = (m.bbox.minX + m.bbox.maxX) / 2, cy = (m.bbox.minY + m.bbox.maxY) / 2;
  const ox = q.x - cx, oy = q.y - cy, d = Math.hypot(ox, oy) || 1;
  return { grab: [q.x, q.y], out: [ox / d, oy / d], m };
}

test('pulling a loop outward keeps it closed and moves the grabbed spot', () => {
  for (const seed of [132, 7, 41]) {
    const lay = loop(seed, {}, true);
    const { grab, out } = grabOf(lay);
    const to = [grab[0] + out[0] * 300, grab[1] + out[1] * 300];
    const r = reshapeLayout(lay, parts, {}, { grab, to, unlimited: true, skus: BASIC_SKUS });
    assert.ok(r.ok, `seed ${seed}: ${r.msg}`);
    const m = resolveLayout({ start: r.start, pieces: r.pieces }, parts, {}, { unlimited: true });
    assert.ok(m.closure.closed, `seed ${seed}: gap ${m.closure.gap.toFixed(1)} ang ${m.closure.ang.toFixed(2)}`);
    // the track now passes near the drop point (within the fitter's piece granularity)
    let best = Infinity;
    for (const pl of m.placed) for (const q of pl.pts) best = Math.min(best, Math.hypot(q.x - to[0], q.y - to[1]));
    assert.ok(best < 200, `seed ${seed}: nearest ${best.toFixed(0)} mm from target`);
  }
});

test('start/finish piece stays put when it is outside the bent stretch', () => {
  const lay = loop(132, {}, true);
  const { grab, out } = grabOf(lay, 0.5);
  const r = reshapeLayout(lay, parts, {}, { grab, to: [grab[0] + out[0] * 250, grab[1] + out[1] * 250], unlimited: true, skus: BASIC_SKUS });
  assert.ok(r.ok, r.msg);
  assert.equal(r.pieces[0].sku, lay.pieces[0].sku);
  assert.ok(Math.hypot(r.start.x - lay.start.x, r.start.y - lay.start.y) < 1);
});

test('never uses more parts than the shelf holds', () => {
  const inv = starterInventory();
  Object.assign(inv, { '20509': 16, '20577': 8, '20571': 12, '20572': 6 });
  const lay = loop(132, inv, false);
  const { grab, out } = grabOf(lay);
  const r = reshapeLayout(lay, parts, inv, { grab, to: [grab[0] + out[0] * 300, grab[1] + out[1] * 300] });
  if (!r.ok) { assert.match(r.msg, /parts|pull/); return; }
  const m = resolveLayout({ start: r.start, pieces: r.pieces }, parts, inv);
  assert.equal(m.shortages.length, 0, JSON.stringify(m.shortages));
});

test('digital hardware in the bent stretch is put back', () => {
  const lay = loop(132, {}, true);
  const ci = lay.pieces.findIndex((p) => parts.get(p.sku).special === 'cu');
  assert.ok(ci >= 0);
  const c = chain(lay.start, lay.pieces, parts).placed[ci];
  const m = resolveLayout(lay, parts, {}, { unlimited: true });
  const cx = (m.bbox.minX + m.bbox.maxX) / 2, cy = (m.bbox.minY + m.bbox.maxY) / 2;
  const q = c.a, d = Math.hypot(q.x - cx, q.y - cy);
  const r = reshapeLayout(lay, parts, {}, { grab: [q.x, q.y], to: [q.x + (q.x - cx) / d * 250, q.y + (q.y - cy) / d * 250], unlimited: true, skus: BASIC_SKUS });
  assert.ok(r.ok, r.msg);
  const cu = r.pieces.filter((p) => parts.get(p.sku).special === 'cu').length;
  assert.ok(cu === 1 || r.notes.length, 'CU kept or the loss is reported');
});

test('tiny drags and misses are refused politely', () => {
  const lay = loop(132, {}, true);
  const { grab } = grabOf(lay);
  assert.equal(reshapeLayout(lay, parts, {}, { grab, to: [grab[0] + 5, grab[1]], unlimited: true }).ok, false);
  assert.equal(reshapeLayout(lay, parts, {}, { grab: [grab[0] + 5000, grab[1] + 5000], to: [0, 0], unlimited: true }).ok, false);
  assert.equal(reshapeLayout({ start: { x: 0, y: 0, h: 0 }, pieces: [] }, parts, {}, { grab: [0, 0], to: [500, 0] }).ok, false);
});

test('preview bends only near the grab point', () => {
  const lay = loop(132, {}, true);
  const { grab, m } = grabOf(lay);
  const pts = bendPreview(m.placed, grab, [grab[0] + 300, grab[1]], true);
  assert.ok(pts.length > 10);
  let near = Infinity;
  for (const [x, y] of pts) near = Math.min(near, Math.hypot(x - grab[0] - 300, y - grab[1]));
  assert.ok(near < 40, `preview passes the drop point (${near.toFixed(0)} mm)`);
});
