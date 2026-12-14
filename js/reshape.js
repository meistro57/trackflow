// filename: js/reshape.js
// Drag-to-reshape. Pure — no DOM.
//
// Grab a point on the track and pull it somewhere else. The centerline near the
// grab point is bent toward the cursor with a smooth bump (full shift at the grab
// point, fading to zero a distance R either way along the track). Only the pieces
// under that bump are refitted, from the parts still on the shelf, and the refit
// must land exactly on the next untouched piece, so the rest of the layout stays
// put. If it cannot, the bump is widened and tried again.
//
// Closed loops are rotated so the grab point sits mid-chain (the window never
// wraps), then rotated back so the start/finish piece keeps its place.

import { chain, samplePiece, closureOf, applyPiece } from './geometry.js';
import { partLen, UNLIMITED, BASIC_SKUS } from './parts.js';
import { fitTrace } from './fit.js';
import { rotateChainTo, applySpecials } from './ops.js';

const STEP = 20;
/** Fitter cost per piece (mm³): roughly a 25 mm wobble along a standard straight. */
export const PIECE_PENALTY = 2.2e5;

/** Bump half-width (mm along the track) for a drag of `dist` mm, before widening. */
export const bendRadius = (dist) => Math.max(700, 500 + dist * 2.2);

/** Smooth bump: 1 at 0, 0 at |d| >= R, zero slope at both ends. */
const bump = (d, R) => (Math.abs(d) >= R ? 0 : 0.5 * (1 + Math.cos(Math.PI * d / R)));

/** Centerline samples of a chain with arc length: [{x, y, s, i}] (i = piece index). */
function centerline(placed) {
  const out = [];
  let s0 = 0;
  for (const pl of placed) {
    const L = pl.len;
    const pts = pl.pts || samplePiece(pl.a, pl.part, pl.dir, 30, pl.flip);
    pts.forEach((q, k) => { if (k || !out.length) out.push({ x: q.x, y: q.y, s: s0 + (L * k) / (pts.length - 1), i: pl.i }); });
    s0 += L;
  }
  return { pts: out, total: s0 };
}

function nearestOn(line, [x, y]) {
  let best = null, bd = Infinity;
  for (const p of line.pts) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
  return best ? { ...best, dist: Math.sqrt(bd) } : null;
}

/**
 * Preview polyline of the bent centerline, for drawing while the user drags.
 * placed: model.placed (with pts). Returns [[x, y], ...] or null.
 */
export function bendPreview(placed, grab, to, looped) {
  if (!placed?.length) return null;
  const line = centerline(placed);
  const g = nearestOn(line, grab);
  if (!g) return null;
  const dx = to[0] - grab[0], dy = to[1] - grab[1];
  const R = Math.min(bendRadius(Math.hypot(dx, dy)), looped ? line.total * 0.45 : Infinity);
  return line.pts.map((p) => {
    let d = p.s - g.s;
    if (looped) { const t = line.total; d = ((d % t) + t * 1.5) % t - t / 2; }
    const w = bump(d, R);
    return [p.x + dx * w, p.y + dy * w];
  });
}

const isPlain = (p) => p && !p.special && !p.ramp && p.kind !== 'border';

/**
 * Reshape a layout by dragging the track point nearest `grab` to `to`.
 * layout: { start, pieces }. inventory: sku -> owned.
 * opts: { unlimited, skus (fitter parts in unlimited mode), maxTries }
 * Returns { ok, start, pieces, replaced: {from, to}, notes: [], msg }.
 */
export function reshapeLayout(layout, parts, inventory = {}, opts = {}) {
  const pieces0 = layout.pieces || [];
  const start0 = layout.start || { x: 0, y: 0, h: 0 };
  if (!pieces0.length) return { ok: false, msg: 'Nothing to drag yet — add some track first.' };
  const dx = opts.to[0] - opts.grab[0], dy = opts.to[1] - opts.grab[1];
  const dist = Math.hypot(dx, dy);
  if (dist < 25) return { ok: false, msg: 'Drag further to reshape.', tiny: true };

  // where is the grab point, and is this a loop?
  const c0 = chain(start0, pieces0, parts);
  const looped = closureOf(start0, c0.end).near;
  const line0 = centerline(c0.placed);
  const g0 = nearestOn(line0, opts.grab);
  if (!g0 || g0.dist > 400) return { ok: false, msg: 'Grab the track itself to drag it.' };

  // closed loop: rotate so the grabbed piece is mid-chain
  const n0 = pieces0.length;
  let rot = 0, start = start0, pieces = pieces0;
  if (looped && n0 > 2) {
    rot = (c0.placed.findIndex((p) => p.i === g0.i) + Math.ceil(n0 / 2)) % n0;
    if (rot) ({ start, pieces } = rotateChainTo(start0, pieces0, parts, rot));
  }
  const { placed } = chain(start, pieces, parts);
  const line = centerline(placed);
  const g = nearestOn(line, opts.grab);
  const n = pieces.length;

  // inventory left over once the pieces outside the window are counted
  const own = (sku) => (opts.unlimited ? UNLIMITED : inventory[sku] ?? 0);
  const plainSkus = opts.unlimited
    ? (opts.skus?.length ? opts.skus : parts.sys?.basic || BASIC_SKUS).filter((s) => parts.has(s) && isPlain(parts.get(s)))
    : [...parts.values()].filter((p) => isPlain(p) && own(p.sku) > 0).map((p) => p.sku);
  if (!plainSkus.length) return { ok: false, msg: 'No straights or curves on the shelf to reshape with.' };

  const R0 = bendRadius(dist);
  const tries = [1, 1.6, 2.4].slice(0, opts.maxTries || 3);
  let lastWin = null;
  for (const k of tries) {
    let R = R0 * k;
    if (looped) R = Math.min(R, line.total * 0.45);
    // window: every piece the bump touches
    let i0 = n, i1 = -1;
    for (const p of line.pts) if (Math.abs(p.s - g.s) < R) { i0 = Math.min(i0, p.i); i1 = Math.max(i1, p.i); }
    if (i1 < 0) continue;
    const key = `${i0}:${i1}`;
    if (key === lastWin) continue;
    lastWin = key;
    const win = placed.slice(i0, i1 + 1);
    if (win.some((p) => p.part.ramp || Math.abs(p.z0) > 0.01 || Math.abs(p.z1) > 0.01)) {
      return { ok: false, msg: 'That stretch rides a bridge or crossing ramp — drag a flat part of the track.' };
    }
    const A = placed[i0].a;
    const freeEnd = !looped && i1 === n - 1;
    const B = freeEnd ? null : placed[i1].b;

    // bent trace over the window, from A to B
    const s0 = i0 ? line.pts.find((p) => p.i === i0).s : 0;
    const sEnd = s0 + win.reduce((a, p) => a + p.len, 0);
    const raw = [];
    for (const pl of win) {
      const pts = samplePiece(pl.a, pl.part, pl.dir, STEP, pl.flip);
      const base = s0 + win.slice(0, win.indexOf(pl)).reduce((a, p) => a + p.len, 0);
      pts.forEach((q, j) => {
        if (j === 0 && raw.length) return;
        const s = base + (pl.len * j) / (pts.length - 1);
        const w = freeEnd && s > g.s ? 1 : bump(s - g.s, R); // a free tail just follows the drag
        raw.push([q.x + dx * w, q.y + dy * w]);
      });
    }
    if (sEnd - s0 < 600) continue;

    // stock for the fitter: what's owned minus what stays outside the window
    const outside = {};
    pieces.forEach((pc, j) => { if (j < i0 || j > i1) outside[pc.sku] = (outside[pc.sku] || 0) + 1; });
    const left = {};
    for (const p of parts.values()) left[p.sku] = Math.max(0, own(p.sku) - (outside[p.sku] || 0));

    const f = fitTrace(raw, parts, left, { skus: plainSkus, closed: false, start: A, end: B || undefined, closeBudget: 300000, piecePenalty: opts.piecePenalty ?? PIECE_PENALTY });
    if (!f.ok) continue;
    let newWin = f.pieces;
    if (B) {
      let p = A;
      for (const pc of newWin) p = applyPiece(p, parts.get(pc.sku), pc.dir);
      if (!closureOf(B, p).closed) continue;
    }

    // put back digital hardware that sat in the window
    const notes = [];
    const lost = { cu: 0, lc: 0, pit: 0, other: 0 };
    for (const pl of win) {
      const sp = pl.part.special;
      if (sp === 'cu' || sp === 'lc' || sp === 'pit') lost[sp]++; else if (sp) lost.other++;
    }
    if (lost.cu || lost.lc || lost.pit) {
      const r = applySpecials(newWin, parts, (sku) => left[sku] ?? 0, { cu: lost.cu > 0, lc: lost.lc, pit: lost.pit });
      newWin = r.pieces;
      const back = r.placed;
      if (lost.cu && !back.cu) notes.push('The Control Unit straight came out — no straight to put it back on.');
      if (back.lc < lost.lc) notes.push(`${lost.lc - back.lc} lane change(s) came out of the reshaped stretch.`);
      if (back.pit < lost.pit) notes.push('The pit lane came out of the reshaped stretch.');
    }
    if (lost.other) notes.push(`${lost.other} special piece(s) (hairpin / chicane) were swapped for plain track.`);

    // stitch and rotate back so the start/finish piece keeps its place
    let out = pieces.slice(0, i0).concat(newWin, pieces.slice(i1 + 1));
    let outStart = start;
    if (rot) {
      const m0 = (n0 - rot) % n0; // original first piece, in the rotated chain
      const grow = newWin.length - (i1 - i0 + 1);
      if (m0 < i0) { out = out.slice(m0).concat(out.slice(0, m0)); outStart = start0; }
      else if (m0 > i1) { const m = m0 + grow; out = out.slice(m).concat(out.slice(0, m)); outStart = start0; }
      else { out = out.slice(i0).concat(out.slice(0, i0)); outStart = A; }
    }
    return { ok: true, start: { ...outStart }, pieces: out, replaced: { from: i1 - i0 + 1, to: newWin.length }, notes, rms: f.rms };
  }
  return { ok: false, msg: opts.unlimited
    ? 'No pieces fit that bend — try a shorter pull.'
    : 'Not enough spare parts to make that bend — try a shorter pull, or add curves and straights to the inventory.' };
}
