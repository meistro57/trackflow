// filename: test/fit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, BASIC_SKUS } from '../js/parts.js';
import { resolveLayout } from '../js/geometry.js';
import { fitTrace } from '../js/fit.js';
import { generateLayout, mulberry32 } from '../js/generate.js';

const parts = partIndex();

function centerline(start, pieces, jitter, seed) {
  const rng = mulberry32(seed);
  const m = resolveLayout({ start, pieces }, parts, {}, { unlimited: true });
  const raw = [];
  for (const pl of m.placed) for (const q of pl.pts.slice(0, -1)) raw.push([q.x + (rng() - 0.5) * jitter, q.y + (rng() - 0.5) * jitter]);
  return raw;
}

test('fits a noisy trace of a real layout and closes the loop', () => {
  for (const seed of [3, 11, 27]) {
    const g = generateLayout({ parts, inventory: {}, unlimited: true, table: { w: 3658, h: 2134 }, seed, specials: {}, attempts: 800 });
    assert.ok(g.ok);
    const raw = centerline(g.start, g.pieces, 25, seed);
    const f = fitTrace(raw, parts, {}, { skus: BASIC_SKUS, closed: true, unlimited: true });
    assert.ok(f.ok, f.msg);
    assert.ok(f.rms < 60, `rms ${f.rms}`);
    assert.ok(f.closure.near, `gap ${f.closure.gap}`);
  }
});

test('open trace: fitted chain ends near the trace end', () => {
  const raw = [];
  for (let i = 0; i <= 100; i++) { const t = i / 100; raw.push([t * 2400, Math.sin(t * Math.PI) * 500]); }
  const f = fitTrace(raw, parts, {}, { skus: BASIC_SKUS, closed: false, unlimited: true });
  assert.ok(f.ok, f.msg);
  const m = resolveLayout({ start: f.start, pieces: f.pieces }, parts, {}, { unlimited: true });
  assert.ok(Math.hypot(m.end.x - 2400, m.end.y) < 250, `end ${m.end.x},${m.end.y}`);
});

test('respects inventory limits', () => {
  const raw = [];
  for (let i = 0; i <= 160; i++) { const t = (i / 160) * Math.PI * 2; raw.push([1500 + Math.cos(t) * 1100, 900 + Math.sin(t) * 600]); }
  const inv = { '20509': 6, '20571': 6, '20577': 4, '20611': 2, '20612': 2 };
  const f = fitTrace(raw.slice(0, -1), parts, inv, { skus: BASIC_SKUS, closed: true });
  if (f.ok) {
    const counts = {};
    for (const p of f.pieces) counts[p.sku] = (counts[p.sku] || 0) + 1;
    for (const [k, n] of Object.entries(counts)) assert.ok(n <= (inv[k] || 0), `${k} ${n}`);
  }
});

test('too-short trace is refused politely', () => {
  const f = fitTrace([[0, 0], [100, 0], [200, 10]], parts, {}, { unlimited: true });
  assert.equal(f.ok, false);
  assert.ok(f.msg.length > 5);
});
