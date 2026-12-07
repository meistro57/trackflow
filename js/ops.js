// filename: js/ops.js
// Whole-layout edits that are pure functions of (start, pieces): re-anchor the
// loop at a piece, reverse driving direction, mirror, and drop digital hardware
// (Control Unit, lane changes, pit lane) into runs of standard straights.

import { chain, wrap } from './geometry.js';

/** Make piece `idx` the first piece; the start pose moves to that piece's entry. */
export function rotateChainTo(start, pieces, parts, idx) {
  if (idx <= 0 || idx >= pieces.length) return { start, pieces };
  const { placed } = chain(start, pieces, parts);
  return { start: { ...placed[idx].a }, pieces: pieces.slice(idx).concat(pieces.slice(0, idx)) };
}

// Fixed-hand lane-change curves swap sku when the track is driven backwards or mirrored.
const LCC_REVERSE = { '30362': '30365', '30365': '30362', '30363': '30364', '30364': '30363' };
const LCC_MIRROR = { '30362': '30364', '30364': '30362', '30363': '30365', '30365': '30363' };
const swapLR = (d) => (d === 'L' ? 'R' : d === 'R' ? 'L' : d);

/** Drive the loop the other way round: same track on the table, opposite direction. */
export function reverseChain(start, pieces, parts) {
  if (!pieces.length) return { start, pieces };
  const { end } = chain(start, pieces, parts);
  const rev = pieces.slice().reverse().map((p) => {
    const part = parts.get(p.sku) || {};
    const q = { ...p, sku: LCC_REVERSE[p.sku] || p.sku };
    if (part.ramp) q.dir = p.dir === 'D' ? 'U' : 'D';
    else q.dir = swapLR(p.dir);
    if (part.segs) { if (p.flip) delete q.flip; else q.flip = true; }
    return q;
  });
  return { start: { x: end.x, y: end.y, h: wrap(end.h + Math.PI) }, pieces: rev };
}

/** Mirror image: every left turn becomes a right turn; pit lanes swap sides. */
export function mirrorChain(start, pieces, parts) {
  return {
    start,
    pieces: pieces.map((p) => {
      const part = parts?.get(p.sku) || {};
      const q = { ...p, sku: LCC_MIRROR[p.sku] || p.sku };
      if (!part.ramp) q.dir = swapLR(p.dir);
      if (part.special === 'pit') { if (p.flip) delete q.flip; else q.flip = true; }
      return q;
    }),
  };
}

const STD_SKU = '20509';

/**
 * Swap runs of standard straights for digital hardware.
 * want: { cu: bool, lc: number, pit: number }
 * have(sku) -> how many of that sku may still be used.
 * Returns { pieces, placed: {cu, lc, pit}, notes: [] }.
 */
export function applySpecials(pieces, parts, have, want = {}) {
  const out = pieces.map((p) => ({ ...p }));
  const placed = { cu: 0, lc: 0, pit: 0 };
  const notes = [];
  const usedNow = (sku) => out.filter((p) => p.sku === sku).length;
  const left = (sku) => have(sku) - usedNow(sku);

  // find runs of standard straights (index ranges); a run may wrap around for closed loops
  const runs = () => {
    const r = []; let i = 0;
    while (i < out.length) {
      if (out[i].sku !== STD_SKU) { i++; continue; }
      let j = i; while (j < out.length && out[j].sku === STD_SKU) j++;
      r.push({ i, n: j - i }); i = j;
    }
    return r.sort((a, b) => b.n - a.n);
  };
  const replace = (at, n, sku, extra = {}) => { out.splice(at, n, { sku, dir: null, ...extra }); };

  const pitWant = Math.min(2, want.pit | 0);
  for (let k = 0; k < pitWant; k++) {
    if (left('30356') <= 0) { notes.push('No pit lane in inventory.'); break; }
    const run = runs().find((r) => r.n >= 3);
    if (!run) { notes.push('Pit lane needs 3 standard straights in a row.'); break; }
    replace(run.i + Math.floor((run.n - 3) / 2), 3, '30356'); placed.pit++;
  }

  const lcOrder = ['30347', '30345', '30343', '20517'];
  // a lane-change curve replaces a standard straight + an R1 60° curve (either order)
  const curveLC = () => {
    for (let i = 0; i + 1 < out.length; i++) {
      const a = out[i], b = out[i + 1];
      const pair = a.sku === STD_SKU && b.sku === '20571' ? { d: b.dir, flip: false } : a.sku === '20571' && b.sku === STD_SKU ? { d: a.dir, flip: true } : null;
      if (!pair) continue;
      const opts = pair.d === 'R' ? (pair.flip ? ['30364', '30365'] : ['30365', '30364']) : (pair.flip ? ['30362', '30363'] : ['30363', '30362']);
      const sku = opts.find((s) => parts.has(s) && left(s) > 0);
      if (!sku) continue;
      out.splice(i, 2, pair.flip ? { sku, dir: null, flip: true } : { sku, dir: null });
      return true;
    }
    return false;
  };
  for (let k = 0; k < (want.lc | 0); k++) {
    const sku = lcOrder.find((s) => parts.has(s) && left(s) > 0);
    const need = sku ? Math.round(parts.get(sku).len / 345) : 0;
    const run = sku ? runs().find((r) => r.n >= need) : null;
    if (run) { replace(run.i + Math.floor((run.n - need) / 2), need, sku); placed.lc++; continue; }
    if (curveLC()) { placed.lc++; continue; }
    notes.push(sku ? `Lane change needs ${need} standard straight(s) in a row, or a straight next to an R1 60° curve for a lane-change curve.` : 'Out of lane-change sections.');
    break;
  }

  if (want.cu && !out.some((p) => parts.get(p.sku)?.special === 'cu')) {
    if (left('30352') <= 0) notes.push('No Control Unit straight in inventory.');
    else {
      const run = runs()[0];
      if (!run) notes.push('Control Unit needs one standard straight to replace.');
      else { replace(run.i + Math.floor(run.n / 2), 1, '30352'); placed.cu++; }
    }
  }
  return { pieces: out, placed, notes };
}

/** Index of the Control Unit piece (or -1). */
export function cuIndex(pieces, parts) { return pieces.findIndex((p) => parts.get(p.sku)?.special === 'cu'); }
