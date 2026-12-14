// filename: js/ops.js
// Whole-layout edits that are pure functions of (start, pieces): re-anchor the
// loop at a piece, reverse driving direction, mirror, and drop digital hardware
// (Control Unit, lane changes, pit lane) into runs of plain straights.

import { chain, wrap } from './geometry.js';
import { sysOf } from './parts.js';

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
 * Swap runs of plain straights for hardware: Control Unit / connecting section,
 * lane changes, pit lane. Each system says which straights count and how long
 * they are in swap units (`sys.units`): DIGITAL swaps standard straights one for
 * one; GO!!! counts a standard straight as three 1/3s, and pads any length the
 * swap frees with 1/3 straights (`sys.fill`) so geometry never changes.
 * want: { cu: bool, lc: number, pit: number }
 * have(sku) -> how many of that sku may still be used.
 * Returns { pieces, placed: {cu, lc, pit}, notes: [] }.
 */
export function applySpecials(pieces, parts, have, want = {}) {
  const sys = parts.sys || sysOf('digital');
  const U = sys.units;
  const out = pieces.map((p) => ({ ...p }));
  const placed = { cu: 0, lc: 0, pit: 0 };
  const notes = [];
  const usedNow = (sku) => out.filter((p) => p.sku === sku).length;
  const left = (sku) => have(sku) - usedNow(sku);
  const unitsOf = (sku) => Math.round((parts.get(sku)?.len || 0) / sys.unitLen);

  // runs of swappable straights: { i, n pieces, u units }, biggest first
  const runs = () => {
    const r = []; let i = 0;
    while (i < out.length) {
      if (!U[out[i].sku]) { i++; continue; }
      let j = i, u = 0; while (j < out.length && U[out[j].sku]) u += U[out[j++].sku];
      r.push({ i, n: j - i, u }); i = j;
    }
    return r.sort((a, b) => b.u - a.u);
  };
  // fillers that make up `units` from what is left on the shelf, plus pieces freed by the swap
  const fillers = (units, freed) => {
    const got = [];
    for (const f of sys.fill) {
      let can = left(f) + (freed[f] || 0);
      while (units >= U[f] && can > 0) { got.push(f); units -= U[f]; can--; }
    }
    return units === 0 ? got : null;
  };
  // swap `sku` (need units) into the first run that takes it; bias 1 centres a single piece like the CU always has
  const swapIn = (sku, need, bias = 0) => {
    for (const run of runs()) {
      if (run.u < need) continue;
      const target = run.i + Math.floor((run.n - need + bias) / 2);
      let best = null;
      for (let a = run.i; a < run.i + run.n; a++) {
        let b = a, u = 0;
        while (b < run.i + run.n && u < need) u += U[out[b++].sku];
        if (u < need) break;
        const freed = {};
        for (let k = a; k < b; k++) freed[out[k].sku] = (freed[out[k].sku] || 0) + 1;
        const pad = fillers(u - need, freed);
        if (!pad) continue;
        const key = [u - need, Math.abs(a - target)];
        if (!best || key[0] < best.key[0] || (key[0] === best.key[0] && key[1] < best.key[1])) best = { a, b, pad, key };
      }
      if (best) { out.splice(best.a, best.b - best.a, { sku, dir: null }, ...best.pad.map((f) => ({ sku: f, dir: null }))); return true; }
    }
    return false;
  };
  const stdName = parts.get(sys.std)?.name.toLowerCase() || 'standard straight';

  const pitWant = Math.min(2, want.pit | 0);
  for (let k = 0; k < pitWant; k++) {
    if (!sys.pit || !parts.has(sys.pit)) { notes.push(`${sys.short} has no pit lane.`); break; }
    if (left(sys.pit) <= 0) { notes.push('No pit lane in inventory.'); break; }
    if (!swapIn(sys.pit, unitsOf(sys.pit))) { notes.push('Pit lane needs 3 standard straights in a row.'); break; }
    placed.pit++;
  }

  // DIGITAL: a lane-change curve replaces a standard straight + an R1 60° curve (either order)
  const curveLC = () => {
    if (sys.lcCurve) {
      // GO!!!: the lane-change curve has the same footprint as a plain curve
      for (const p of out) {
        const sku = sys.lcCurve[p.sku];
        if (sku && parts.has(sku) && left(sku) > 0) { p.sku = sku; return true; }
      }
      return false;
    }
    if (sys.id !== 'digital') return false;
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
    const sku = sys.lc.find((s) => parts.has(s) && left(s) > 0);
    const need = sku ? unitsOf(sku) : 0;
    if (sku && swapIn(sku, need)) { placed.lc++; continue; }
    if (curveLC()) { placed.lc++; continue; }
    notes.push(!sku ? 'Out of lane-change sections.'
      : sys.id === 'digital' ? `Lane change needs ${need} standard straight(s) in a row, or a straight next to an R1 60° curve for a lane-change curve.`
      : `Lane change needs ${len2(need * sys.unitLen)} of straights in a row.`);
    break;
  }

  if (want.cu && !out.some((p) => parts.get(p.sku)?.special === 'cu')) {
    if (left(sys.cu) <= 0) notes.push(`No ${sys.cuName} in inventory.`);
    else if (swapIn(sys.cu, unitsOf(sys.cu), 1)) placed.cu++;
    else notes.push(sys.id === 'digital' ? 'Control Unit needs one standard straight to replace.' : `The ${sys.cuName} needs a 1/3 straight, or a ${stdName} and two spare 1/3s, to replace.`);
  }
  return { pieces: out, placed, notes };
}
const len2 = (mm) => `${Math.round(mm)} mm`;

/** Index of the Control Unit piece (or -1). */
export function cuIndex(pieces, parts) { return pieces.findIndex((p) => parts.get(p.sku)?.special === 'cu'); }
