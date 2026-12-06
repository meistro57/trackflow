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

/** Drive the loop the other way round: same track on the table, opposite direction. */
export function reverseChain(start, pieces, parts) {
  if (!pieces.length) return { start, pieces };
  const { end } = chain(start, pieces, parts);
  const rev = pieces.slice().reverse().map((p) => ({ ...p, dir: p.dir === 'L' ? 'R' : p.dir === 'R' ? 'L' : p.dir }));
  return { start: { x: end.x, y: end.y, h: wrap(end.h + Math.PI) }, pieces: rev };
}

/** Mirror image: every left turn becomes a right turn. */
export function mirrorChain(start, pieces) {
  return { start, pieces: pieces.map((p) => ({ ...p, dir: p.dir === 'L' ? 'R' : p.dir === 'R' ? 'L' : p.dir, flip: !p.flip })) };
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
  for (let k = 0; k < (want.lc | 0); k++) {
    const sku = lcOrder.find((s) => parts.has(s) && left(s) > 0);
    if (!sku) { notes.push('Out of lane-change sections.'); break; }
    const need = Math.round(parts.get(sku).len / 345);
    const run = runs().find((r) => r.n >= need);
    if (!run) { notes.push(`Lane change needs ${need} standard straight(s) in a row.`); break; }
    replace(run.i + Math.floor((run.n - need) / 2), need, sku); placed.lc++;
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
