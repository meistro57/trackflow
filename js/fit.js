// filename: js/fit.js
// Trace-to-track fitter. Pure — no DOM.
//
// Input: a hand-drawn polyline (mm). Output: a chain of real Carrera pieces that
// follows it as closely as the inventory allows.
//
// Method: a beam search binned by progress along the trace. Every state is a
// partial chain (pose, how far along the trace it has got, pieces used). Each
// state tries every allowed piece; the new end is projected back onto the trace
// and the squared deviation along the piece is added to its cost. States are
// grouped into progress bins and only the best few per bin survive, so states are
// always compared against others that have covered the same stretch of trace.
// For a closed trace the finish is scored on how well it meets the start, then a
// short depth-first "closer" swaps the last few pieces to pull the gap shut.

import { applyPiece, poseAlong, wrap, closureOf, turnOf } from './geometry.js';
import { partLen, dirMode } from './parts.js';

const STEP = 20; // resample spacing, mm

/** Resample + lightly smooth a raw trace. Returns arrays ready for the fitter. */
export function prepareTrace(raw, closed) {
  let pts = raw.filter((p, i) => i === 0 || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 0.5);
  if (pts.length < 2) return null;
  if (closed) pts = pts.concat([pts[0]]);
  // resample at STEP
  const out = [pts[0].slice()];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const seg = Math.hypot(bx - ax, by - ay);
    let t = STEP - carry;
    while (t <= seg) { out.push([ax + (bx - ax) * t / seg, ay + (by - ay) * t / seg]); t += STEP; }
    carry = seg - (t - STEP);
  }
  if (out.length < 3) return null;
  // smooth (moving average, wraps when closed)
  const n = out.length, W = 4;
  const sm = out.map((_, i) => {
    let sx = 0, sy = 0, c = 0;
    for (let k = -W; k <= W; k++) {
      let j = i + k;
      if (closed) j = ((j % n) + n) % n; else if (j < 0 || j >= n) continue;
      sx += out[j][0]; sy += out[j][1]; c++;
    }
    return [sx / c, sy / c];
  });
  if (!closed) { sm[0] = out[0]; sm[n - 1] = out[n - 1]; }
  const tan = sm.map((_, i) => {
    const a = sm[Math.max(0, i - 2)], b = sm[Math.min(n - 1, i + 2)];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  return { pts: sm, tan, n, total: (n - 1) * STEP, closed: !!closed };
}

/** Build the candidate moves (one per sku per turn direction) with local sample offsets. */
function buildMoves(parts, skus, avail) {
  const moves = [];
  skus.forEach((sku) => {
    const part = parts.get(sku);
    if (!part || !(avail[sku] > 0)) return;
    const mode = dirMode(part);
    if (mode === 'ramp' || part.kind === 'border') return;
    const dirs = mode === 'turn' ? ['L', 'R'] : [null];
    for (const dir of dirs) {
      const len = partLen(part);
      const k = Math.max(2, Math.ceil(len / 70));
      const samples = [];
      for (let j = 1; j <= k; j++) samples.push({ ...poseAlong({ x: 0, y: 0, h: 0 }, part, dir, (len * j) / k), along: (len * j) / k });
      moves.push({ sku, dir, part, len, samples, w: len / k });
    }
  });
  return moves;
}

const toWorld = (p, q) => {
  const c = Math.cos(p.h), s = Math.sin(p.h);
  return { x: p.x + q.x * c - q.y * s, y: p.y + q.x * s + q.y * c, h: p.h + q.h };
};

/** Nearest trace sample index in [lo, hi]. */
function nearest(T, x, y, lo, hi) {
  let best = lo, bd = Infinity;
  for (let i = Math.max(0, lo); i <= Math.min(T.n - 1, hi); i++) {
    const dx = T.pts[i][0] - x, dy = T.pts[i][1] - y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return { i: best, d2: bd };
}

/**
 * Fit pieces to a trace.
 * opts: { skus, closed, unlimited, perBin, maxDev, closeBudget, start, end, piecePenalty }
 *   start: pin the first piece's entry pose (default: trace start + its tangent)
 *   end:   for an open trace, a pose the chain must finish on (drag-reshape uses
 *          this to land exactly on the next untouched piece)
 * Returns { pieces, start, rms, maxDev, closure, ok, msg }. closure is measured
 * against `end` when given, else against `start`.
 */
export function fitTrace(raw, parts, inventory, opts = {}) {
  const T = prepareTrace(raw, opts.closed);
  if (!T) return { ok: false, msg: 'Trace is too short.' };
  if (T.total < 600) return { ok: false, msg: 'Trace is shorter than two straights — draw bigger or zoom out.' };
  const skus = opts.skus || [...parts.keys()];
  const avail = {};
  for (const s of skus) avail[s] = opts.unlimited ? 999 : (inventory[s] ?? 0);
  const moves = buildMoves(parts, skus, avail);
  if (!moves.length) return { ok: false, msg: 'No usable parts in inventory for the fitter.' };
  const skuIdx = new Map(skus.map((s, i) => [s, i]));
  const perBin = opts.perBin || 6;
  const maxDev = opts.maxDev || 260;
  const BIN = 2; // trace samples per bin
  const nb = Math.ceil(T.n / BIN) + 2;
  const bins = Array.from({ length: nb }, () => []);
  const start = opts.start ? { x: opts.start.x, y: opts.start.y, h: opts.start.h } : { x: T.pts[0][0], y: T.pts[0][1], h: avgTan(T, 0, 6) };
  const target = !T.closed && opts.end ? opts.end : null;
  bins[0].push({ pose: start, si: 0, cost: 0, used: new Int16Array(skus.length), parent: null, move: null });
  const finals = [];
  const tailIdx = T.n - 1 - Math.ceil(120 / STEP);
  const wH = 900; // heading penalty weight (mm² per rad²)
  const perPiece = opts.piecePenalty || 0; // > 0 favours fewer, longer pieces

  for (let b = 0; b < nb; b++) {
    let states = bins[b];
    if (!states.length) continue;
    states.sort((p, q) => p.cost - q.cost);
    const keep = [];
    for (const s of states) {
      if (keep.length >= perBin) break;
      if (keep.some((k) => Math.abs(k.pose.x - s.pose.x) < 12 && Math.abs(k.pose.y - s.pose.y) < 12 && Math.abs(wrap(k.pose.h - s.pose.h)) < 0.05)) continue;
      keep.push(s);
    }
    bins[b] = null;
    for (const st of keep) {
      for (const mv of moves) {
        const si = skuIdx.get(mv.sku);
        if (st.used[si] >= avail[mv.sku]) continue;
        let cur = st.si, cost = st.cost, bad = false, endI = cur, endD2 = 0;
        for (const smp of mv.samples) {
          const w = toWorld(st.pose, smp);
          const hi = cur + Math.ceil((mv.w * 1.7 + 160) / STEP);
          const nn = nearest(T, w.x, w.y, cur, hi);
          if (nn.d2 > maxDev * maxDev) { bad = true; break; }
          cost += nn.d2 * mv.w;
          cur = nn.i; endI = nn.i; endD2 = nn.d2;
        }
        if (bad) continue;
        const minAdv = Math.max(BIN, Math.floor((mv.len * 0.35) / STEP));
        if (endI < st.si + minAdv) continue;
        const end = applyPiece(st.pose, mv.part, mv.dir);
        const dh = wrap(end.h - T.tan[endI]);
        cost += wH * dh * dh * mv.len + perPiece;
        const used = st.used.slice(); used[si]++;
        const ns = { pose: end, si: endI, cost, used, parent: st, move: mv, endD2 };
        if (endI >= tailIdx) finals.push(ns);
        else bins[Math.floor(endI / BIN)].push(ns);
      }
    }
  }
  if (!finals.length) return { ok: false, msg: 'Could not follow the trace with the parts available. Try loosening tight bends (R1 is the tightest Carrera radius — about 23 5/8" across) or add curve stock.' };

  const fin = (s) => {
    if (T.closed || target) { const c = closureOf(target || start, s.pose); return s.cost + 4e5 * (c.gap * c.gap + Math.pow(c.ang * 9, 2)); }
    const dx = s.pose.x - T.pts[T.n - 1][0], dy = s.pose.y - T.pts[T.n - 1][1];
    return s.cost + 2e3 * (dx * dx + dy * dy);
  };
  finals.sort((a, b) => fin(a) - fin(b));
  const seqOf = (s) => { const out = []; while (s && s.move) { out.push({ sku: s.move.sku, dir: s.move.dir }); s = s.parent; } return out.reverse(); };
  let best = seqOf(finals[0]);

  if (T.closed || target) {
    const tries = finals.slice(0, 8).map(seqOf);
    const closed = closeLoop(tries, start, parts, moves, avail, opts.closeBudget || 400000, target || start);
    if (closed) best = closed;
  }

  // deviation stats against the trace
  let pose = start, sum = 0, cnt = 0, mx = 0;
  for (const pc of best) {
    const part = parts.get(pc.sku);
    const L = partLen(part), k = Math.max(2, Math.ceil(L / 40));
    for (let j = 1; j <= k; j++) {
      const q = poseAlong(pose, part, pc.dir, (L * j) / k);
      const nn = nearest(T, q.x, q.y, 0, T.n - 1); const d = Math.sqrt(nn.d2);
      sum += d * d; cnt++; if (d > mx) mx = d;
    }
    pose = applyPiece(pose, part, pc.dir);
  }
  const closure = closureOf(target || start, pose);
  return { ok: true, pieces: best, start, rms: Math.sqrt(sum / Math.max(1, cnt)), maxDev: mx, closure, closed: T.closed, traceLen: T.total };
}

function avgTan(T, i, k) {
  const a = T.pts[i], b = T.pts[Math.min(T.n - 1, i + k)];
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

/**
 * Try to shut a nearly-closed loop: drop the last 0..6 pieces of each candidate
 * and depth-first search up to 5 replacement pieces whose end lands on the
 * target pose (the start pose by default). Returns the best piece list found
 * (smallest gap with heading matched), or null if nothing beats the untouched
 * candidates.
 */
export function closeLoop(candidates, start, parts, moves, avail, budget = 400000, target = start) {
  let bestSeq = null, bestGap = Infinity;
  const consider = (seq, end) => {
    const c = closureOf(target, end);
    if (c.ang > 1.5) return;
    if (c.gap < bestGap) { bestGap = c.gap; bestSeq = seq.slice(); }
  };
  const maxLen = Math.max(...moves.map((m) => m.len));
  const maxTurn = Math.max(...moves.map((m) => Math.abs(turnOf(m.part, m.dir))));
  let nodes = 0;
  for (const cand of candidates) {
    for (let drop = 0; drop <= Math.min(6, cand.length - 3); drop++) {
      const base = cand.slice(0, cand.length - drop);
      const used = {};
      let pose = start;
      for (const pc of base) { used[pc.sku] = (used[pc.sku] || 0) + 1; pose = applyPiece(pose, parts.get(pc.sku), pc.dir); }
      consider(base, pose);
      const seq = base.slice();
      const dfs = (p, depth) => {
        if (nodes++ > budget || bestGap < 2) return;
        const gap = Math.hypot(p.x - target.x, p.y - target.y);
        const dh = Math.abs(wrap(target.h - p.h));
        if (depth === 0) return;
        if (gap > depth * maxLen + 20 || dh > depth * maxTurn + 0.02) return;
        for (const mv of moves) {
          if ((used[mv.sku] || 0) >= avail[mv.sku]) continue;
          const e = applyPiece(p, mv.part, mv.dir);
          used[mv.sku] = (used[mv.sku] || 0) + 1; seq.push({ sku: mv.sku, dir: mv.dir });
          consider(seq, e);
          dfs(e, depth - 1);
          seq.pop(); used[mv.sku]--;
        }
      };
      dfs(pose, 5);
      if (nodes > budget) break;
    }
    if (nodes > budget || bestGap < 2) break;
  }
  return bestSeq;
}
