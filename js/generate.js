// filename: js/generate.js
// Random layout generator. Pure — no DOM.
//
// Symmetric mode builds one random "segment" whose pieces turn a net 360°/k, then
// repeats it k times. Repeating a segment that turns 360°/k always lands exactly
// back on the start (k = 2 gives the classic point-symmetric "dogbone/kidney"
// family, 3 and 4 give tri/quad shapes), so every candidate closes by
// construction. Candidates are rejected if they overlap themselves or leave the
// table, then scored for size, table use and variety.
//
// Freeform mode draws a random smooth blob inside the table and hands it to the
// trace fitter, keeping only results whose loop closes.

import { resolveLayout, centerStart, rad, turnOf } from './geometry.js';
import { applySpecials, rotateChainTo, reverseChain, cuIndex } from './ops.js';
import { fitTrace } from './fit.js';
import { BASIC_SKUS } from './parts.js';

/** Small seeded PRNG so a seed reproduces a layout. */
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rng, a) => a[Math.floor(rng() * a.length)];

function buildSegment(rng, pool, curves, straights, T, stdSku = '20509') {
  const left = { ...pool };
  const seq = [];
  let rem = T, groups = 0;
  const G = 1 + Math.floor(rng() * 4);
  const addStraights = () => {
    const n = Math.floor(rng() * (rng() < 0.5 ? 2 : 4)) + (rng() < 0.3 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const opts = straights.filter((s) => left[s.sku] > 0);
      if (!opts.length) return;
      const std = opts.find((s) => s.sku === stdSku);
      const s = std && rng() < 0.8 ? std : pick(rng, opts);
      seq.push({ sku: s.sku, dir: null }); left[s.sku]--;
    }
  };
  const avail = () => curves.filter((c) => left[c.sku] > 0);
  for (let guard = 0; guard < 30; guard++) {
    if (rem === 0 && groups >= G) break;
    if (rng() < 0.65) addStraights();
    const cs = avail(); if (!cs.length) break;
    const c = pick(rng, cs);
    let sign;
    if (rem < 0) sign = -1;
    else if (rem === 0) sign = rng() < 0.5 ? 1 : -1;
    else sign = rng() < 0.22 ? -1 : 1;
    const maxMag = sign > 0 ? (rem > 0 ? Math.min(rem, 180) : 90) : (rem < 0 ? Math.min(-rem, 180) : 90);
    const nMax = Math.min(left[c.sku], Math.floor(maxMag / c.ang));
    if (nMax < 1) continue;
    const n = 1 + Math.floor(rng() * nMax);
    for (let k = 0; k < n; k++) seq.push({ sku: c.sku, dir: sign > 0 ? 'L' : 'R' });
    left[c.sku] -= n; rem -= sign * n * c.ang; groups++;
  }
  for (let guard = 0; guard < 20 && rem !== 0; guard++) {
    const sign = rem > 0 ? 1 : -1;
    const cs = avail().filter((c) => c.ang <= Math.abs(rem) && Math.abs(rem) % c.ang === 0);
    if (!cs.length) return null;
    const c = pick(rng, cs);
    const n = Math.min(left[c.sku], Math.abs(rem) / c.ang);
    if (n < 1) return null;
    if (rng() < 0.5) addStraights();
    for (let k = 0; k < n; k++) seq.push({ sku: c.sku, dir: sign > 0 ? 'L' : 'R' });
    left[c.sku] -= n; rem -= sign * n * c.ang;
  }
  if (rem !== 0) return null;
  if (rng() < 0.5) addStraights();
  return seq;
}

/**
 * Generate one layout.
 * opts: { parts, inventory, unlimited, table, fold: 'auto'|2|3|4|'free', skus,
 *         specials: {cu, lc, pit}, seed, attempts, time (ms safety cap), minLength (mm),
 *         direction: 'cw' (default) | 'ccw' — which way round the cars drive }
 * Returns { ok, start, pieces, score, fold, notes, seed } or { ok:false, msg }.
 */
export function generateLayout(opts) {
  const { parts, inventory = {}, unlimited = false, table } = opts;
  const seed = opts.seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = mulberry32(seed);
  const skus = (opts.skus || parts.sys?.basic || BASIC_SKUS).filter((s) => parts.has(s));
  const have = (sku) => (unlimited ? 999 : (inventory[sku] ?? 0));
  const specials = opts.specials || { cu: true, lc: 1, pit: 0 };
  // a fixed attempt count (not a time budget) keeps a seed reproducible;
  // the wall-clock cap is only a safety net for very slow machines
  const attempts = opts.attempts ?? 2500;
  const time = opts.time ?? 4000;
  const minLength = opts.minLength ?? 2500;
  const direction = opts.direction === 'ccw' ? 'ccw' : 'cw';
  const t0 = Date.now();

  if (opts.fold === 'free') return freeform({ ...opts, skus, have, rng, seed, specials, minLength, direction });

  const curves = skus.map((s) => parts.get(s)).filter((p) => p.kind === 'curve');
  const straights = skus.map((s) => parts.get(s)).filter((p) => p.kind === 'straight' && !p.special);
  if (!curves.length) return { ok: false, msg: 'No curves allowed or in inventory — a loop needs at least 360° of curves.' };
  const folds = opts.fold && opts.fold !== 'auto' ? [+opts.fold] : [2, 2, 2, 3, 4];

  let best = null, tries = 0;
  const pool6 = new Map(); // signature -> candidate, for the alternatives strip
  while (tries < attempts && Date.now() - t0 < time) {
    tries++;
    const k = pick(rng, folds);
    const pool = {};
    for (const p of curves.concat(straights)) pool[p.sku] = Math.floor(have(p.sku) / k);
    const seg = buildSegment(rng, pool, curves, straights, 360 / k, parts.sys?.std);
    if (!seg || !seg.length) continue;
    const pieces = [];
    for (let i = 0; i < k; i++) for (const p of seg) pieces.push({ ...p });
    const cand = place(pieces, parts, table, rng, inventory, unlimited);
    if (!cand) continue;
    if (cand.m.length < minLength) continue;
    const sp = applySpecials(pieces, parts, have, specials);
    const missing = (specials.cu ? 1 - sp.placed.cu : 0) + Math.max(0, (specials.lc | 0) - sp.placed.lc) + Math.max(0, (specials.pit | 0) - sp.placed.pit);
    const area = table ? (cand.m.bbox.w * cand.m.bbox.h) / (table.w * table.h) : 0.5;
    const variety = new Set(pieces.map((p) => p.sku)).size;
    const score = cand.m.length / 2500 + 3 * area + 0.4 * variety - 3 * missing + rng() * 1.5;
    const c = { score, start: cand.start, pieces: sp.pieces, notes: sp.notes, fold: k, length: cand.m.length };
    const sig = k + ':' + seg.map((p) => p.sku + (p.dir || '')).join(',');
    if (!pool6.has(sig) || pool6.get(sig).score < score) pool6.set(sig, c);
    if (!best || score > best.score) best = c;
  }
  if (!best) return { ok: false, msg: 'No layout fit. Try a bigger table, more parts, or a different symmetry.', tries };
  const alts = [...pool6.values()].sort((a, b) => b.score - a.score).slice(0, 6).map((c) => ({ ...c, ...finish(c.start, c.pieces, parts, table, direction) }));
  const fin = finish(best.start, best.pieces, parts, table, direction);
  return { ok: true, ...best, ...fin, direction, alts, seed, tries };
}

/** Try a few rotations; return the first that sits on the table without overlaps. */
function place(pieces, parts, table, rng, inventory, unlimited) {
  const base = rng() * Math.PI * 2;
  const angles = [0, Math.PI / 2, rad(45), base];
  for (const a of angles) {
    const start = table ? centerStart({ x: 0, y: 0, h: a }, pieces, parts, table) : { x: 0, y: 0, h: a };
    const m = resolveLayout({ start, pieces, table }, parts, inventory, { unlimited: true });
    if (!m.closure.closed) return null;
    if (m.overlaps.size) return null;
    if (table && m.offTable.size) continue;
    return { start, m };
  }
  return null;
}

/** Net turn of a chain in degrees: +360 counter-clockwise, -360 clockwise. */
export function loopTurn(pieces, parts) {
  return pieces.reduce((a, p) => { const part = parts.get(p.sku); return part ? a + turnOf(part, p.dir, p.flip) * 180 / Math.PI : a; }, 0);
}

/**
 * Drive the loop the asked-for way round (same track on the table, reversed if
 * needed), start it at the Control Unit and centre it on the table.
 */
function finish(start, pieces, parts, table, direction = 'cw') {
  let r = { start, pieces };
  const t = loopTurn(pieces, parts);
  if ((direction === 'cw' && t > 0) || (direction === 'ccw' && t < 0)) r = reverseChain(r.start, r.pieces, parts);
  const ci = cuIndex(r.pieces, parts);
  if (ci > 0) r = rotateChainTo(r.start, r.pieces, parts, ci);
  if (table) r.start = centerStart(r.start, r.pieces, parts, table);
  return r;
}

/** Freeform: random smooth blob traced by the fitter. */
function freeform(o) {
  const { parts, inventory, unlimited, table, rng, seed, specials, minLength, direction } = o;
  const W = table?.w || 3600, H = table?.h || 2000;
  let best = null, tries = 0;
  while (tries < 12 || (!best && tries < 24)) {
    tries++;
    const harm = [2, 3, 4].map((h) => ({ h, a: (rng() - 0.3) * 0.22, p: rng() * Math.PI * 2 }));
    const raw = [];
    const N = 160;
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      let r = 1;
      for (const k of harm) r += k.a * Math.cos(k.h * t + k.p);
      raw.push([W / 2 + Math.cos(t) * r * (W / 2 - 330), H / 2 + Math.sin(t) * r * (H / 2 - 330)]);
    }
    const fit = fitTrace(raw, parts, inventory, { skus: o.skus, closed: true, unlimited, closeBudget: 150000 });
    if (!fit.ok || !fit.closure.closed) continue;
    const m = resolveLayout({ start: fit.start, pieces: fit.pieces, table }, parts, inventory, { unlimited: true });
    if (m.overlaps.size || m.offTable.size || m.length < minLength) continue;
    const sp = applySpecials(fit.pieces, parts, o.have, specials);
    const score = m.length / 1000 - fit.rms / 50 + rng() * 0.5;
    if (!best || score > best.score) best = { score, start: fit.start, pieces: sp.pieces, notes: sp.notes, fold: 'free', length: m.length };
  }
  if (!best) return { ok: false, msg: 'Freeform could not close a loop with these parts. Symmetric mode always closes — try that, or add 1/3 and 1/4 straights so the fitter has fine adjustments.', tries };
  const fin = finish(best.start, best.pieces, parts, table, direction);
  return { ok: true, ...best, ...fin, direction, seed, tries };
}
