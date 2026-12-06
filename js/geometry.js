// filename: js/geometry.js
// Pose math and layout resolution. Pure — no DOM — so Node tests import it directly.
//
// World coordinates are millimetres, x right, y up (the SVG view flips y).
// A pose is { x, y, h } with h the heading in radians, counter-clockwise from +x.
// A layout is a chain of pieces { sku, dir: 'L'|'R', flip } laid end-to-end from
// project.start. Curves turn left (CCW) for dir 'L' and right for dir 'R'.

import { TRACK_W, LANE_OFF, partLen } from './parts.js';

export const TAU = Math.PI * 2;
export const rad = (d) => d * Math.PI / 180;
export const deg = (r) => r * 180 / Math.PI;
/** wrap an angle to (-PI, PI] */
export function wrap(a) { a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a === -Math.PI ? Math.PI : a; }

/** Signed turn of a placed piece in radians (0 for straights). */
export function turnOf(part, dir) {
  if (part.kind !== 'curve') return 0;
  return (dir === 'R' ? -1 : 1) * rad(part.ang);
}

/** Pose after travelling distance t (0..len) along a piece that starts at pose p. */
export function poseAlong(p, part, dir, t) {
  if (part.kind !== 'curve') return { x: p.x + t * Math.cos(p.h), y: p.y + t * Math.sin(p.h), h: p.h };
  const s = dir === 'R' ? -1 : 1, r = part.r;
  const cx = p.x - s * r * Math.sin(p.h), cy = p.y + s * r * Math.cos(p.h);
  const nh = p.h + s * (t / r);
  return { x: cx + s * r * Math.sin(nh), y: cy - s * r * Math.cos(nh), h: nh };
}

/** Pose at the end of a piece. */
export function applyPiece(p, part, dir) { return poseAlong(p, part, dir, partLen(part)); }

/** Centerline samples (inclusive of both ends) roughly every `step` mm. */
export function samplePiece(p, part, dir, step = 30) {
  const L = partLen(part);
  const n = Math.max(1, Math.ceil(L / step));
  const out = [];
  for (let k = 0; k <= n; k++) out.push(poseAlong(p, part, dir, (L * k) / n));
  return out;
}

/** Offset a pose sideways (positive = to the left of travel). */
export const offsetPt = (q, d) => [q.x - d * Math.sin(q.h), q.y + d * Math.cos(q.h)];

/** Outline polygon of the track band for one piece. */
export function piecePolygon(samples, width = TRACK_W) {
  const half = width / 2;
  const left = samples.map((q) => offsetPt(q, half));
  const right = samples.map((q) => offsetPt(q, -half)).reverse();
  return left.concat(right);
}

/** Chain the pieces of a layout from a start pose. Returns placements without checks. */
export function chain(start, pieces, parts) {
  let pose = { ...start };
  const placed = [];
  pieces.forEach((pc, i) => {
    const part = parts.get(pc.sku);
    if (!part) return;
    const a = pose, b = applyPiece(pose, part, pc.dir);
    placed.push({ i, sku: pc.sku, part, dir: part.kind === 'curve' ? (pc.dir === 'R' ? 'R' : 'L') : null, flip: !!pc.flip, a, b, len: partLen(part) });
    pose = b;
  });
  return { placed, end: pose };
}

/** Closure of a chain: gap between the open end and the start pose. */
export function closureOf(start, end) {
  const gap = Math.hypot(end.x - start.x, end.y - start.y);
  const ang = Math.abs(deg(wrap(end.h - start.h)));
  return { gap, ang, closed: gap <= 10 && ang <= 2, near: gap <= 30 && ang <= 4 };
}

/**
 * Full layout resolution: placements, closure, lane lengths, bbox, inventory use,
 * overlaps and table fit. `inventory` maps sku -> owned count (Infinity allowed).
 */
export function resolveLayout(project, parts, inventory = {}, { unlimited = false } = {}) {
  const start = project.start || { x: 0, y: 0, h: 0 };
  const { placed, end } = chain(start, project.pieces || [], parts);
  const closure = placed.length ? closureOf(start, end) : { gap: 0, ang: 0, closed: false, near: false };

  // samples + lanes + bbox
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let laneL = 0, laneR = 0, total = 0, turn = 0;
  const half = TRACK_W / 2;
  for (const pl of placed) {
    pl.pts = samplePiece(pl.a, pl.part, pl.dir, 30);
    pl.s0 = total; total += pl.len;
    if (pl.part.kind === 'curve') {
      const s = pl.dir === 'R' ? -1 : 1, th = rad(pl.part.ang);
      laneL += th * (pl.part.r - s * LANE_OFF); laneR += th * (pl.part.r + s * LANE_OFF);
      turn += s * pl.part.ang;
    } else { laneL += pl.len; laneR += pl.len; }
    for (const q of pl.pts) for (const d of [half, -half]) {
      const [x, y] = offsetPt(q, d);
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const bbox = placed.length ? { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY } : null;

  // inventory use
  const counts = {};
  for (const pl of placed) counts[pl.sku] = (counts[pl.sku] || 0) + 1;
  const shortages = [];
  if (!unlimited) for (const [sku, n] of Object.entries(counts)) {
    const have = inventory[sku] ?? 0;
    if (n > have) shortages.push({ sku, need: n, have, short: n - have });
  }

  const overlaps = findOverlaps(placed, closure.closed, total);
  const offTable = offTableSet(placed, project.table);

  const out = { placed, end, start, closure, lanes: { left: laneL, right: laneR, avg: (laneL + laneR) / 2 }, length: total, turn, bbox, counts, shortages, overlaps, offTable };
  out.issues = layoutIssues(out, project, parts);
  return out;
}

/** Pieces whose track bands collide with a non-neighbouring part of the layout. */
export function findOverlaps(placed, closed, total) {
  const hits = new Set();
  const cell = TRACK_W;
  const grid = new Map();
  const pts = [];
  for (const pl of placed) {
    pl.pts.forEach((q, k) => {
      const s = pl.s0 + (pl.len * k) / (pl.pts.length - 1);
      pts.push({ x: q.x, y: q.y, s, i: pl.i });
    });
  }
  for (const p of pts) {
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(p);
  }
  const lim = TRACK_W - 4, lim2 = lim * lim, along = TRACK_W * 1.6;
  for (const p of pts) {
    const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = grid.get(`${gx + dx},${gy + dy}`); if (!a) continue;
      for (const o of a) {
        if (o.i === p.i) continue;
        let ds = Math.abs(o.s - p.s); if (closed) ds = Math.min(ds, total - ds);
        if (ds < along) continue;
        const ddx = o.x - p.x, ddy = o.y - p.y;
        if (ddx * ddx + ddy * ddy < lim2) { hits.add(p.i); hits.add(o.i); }
      }
    }
  }
  return hits;
}

/** Pieces whose band leaves the table rectangle [0,w]x[0,h]. */
export function offTableSet(placed, table) {
  const out = new Set();
  if (!table || !(table.w > 0) || !(table.h > 0)) return out;
  const half = TRACK_W / 2;
  for (const pl of placed) {
    for (const q of pl.pts) {
      let bad = false;
      for (const d of [half, -half]) { const [x, y] = offsetPt(q, d); if (x < -1 || y < -1 || x > table.w + 1 || y > table.h + 1) bad = true; }
      if (bad) { out.add(pl.i); break; }
    }
  }
  return out;
}

/** Human checks: closure, overlaps, table fit, inventory, digital hardware. */
export function layoutIssues(m, project, parts) {
  const L = [];
  if (!m.placed.length) { L.push({ level: 'info', title: 'Empty layout', detail: 'Add parts from the library, trace a shape, or generate one.' }); return L; }
  if (m.closure.closed) L.push({ level: 'ok', title: 'Loop closes', detail: `Gap ${Math.round(m.closure.gap)} mm, ${m.closure.ang.toFixed(1)}° — inside joint play.` });
  else if (m.closure.near) L.push({ level: 'warn', title: 'Loop nearly closes', detail: `Gap ${Math.round(m.closure.gap)} mm at ${m.closure.ang.toFixed(1)}°. Joints can usually flex this much, but check it on the table.` });
  else L.push({ level: 'fail', title: 'Loop is open', detail: `End is ${Math.round(m.closure.gap)} mm from the start, heading off by ${m.closure.ang.toFixed(0)}°.` });
  if (m.overlaps.size) L.push({ level: 'fail', title: 'Track overlaps itself', detail: `${m.overlaps.size} piece(s) collide — shown in red. Carrera needs a crossing or bridge for that.` });
  if (m.offTable.size) L.push({ level: 'warn', title: 'Hangs off the table', detail: `${m.offTable.size} piece(s) run past the table edge.` });
  for (const s of m.shortages) {
    const p = parts.get(s.sku);
    L.push({ level: 'fail', title: `Short ${s.short} × ${p ? p.name : s.sku}`, detail: `Layout uses ${s.need}, inventory has ${s.have}.` });
  }
  const skus = m.placed.map((p) => p.part);
  const cu = skus.filter((p) => p.special === 'cu').length;
  if (!cu) L.push({ level: 'warn', title: 'No Control Unit straight', detail: 'DIGITAL 132 needs one 30352 Control Unit section in the loop.' });
  else if (cu > 1) L.push({ level: 'warn', title: `${cu} Control Unit straights`, detail: 'Only one Control Unit drives a track.' });
  const lc = skus.filter((p) => p.special === 'lc').length;
  if (!lc) L.push({ level: 'info', title: 'No lane changes', detail: 'Digital racing gets interesting with at least one lane change.' });
  const pit = skus.filter((p) => p.special === 'pit').length;
  if (pit > 2) L.push({ level: 'warn', title: `${pit} pit lanes`, detail: 'The Control Unit supports at most two pit lanes.' });
  return L;
}

/** Rotate + translate a pose about a pivot. */
export function transformPose(p, pivot, dAng, dx = 0, dy = 0) {
  const c = Math.cos(dAng), s = Math.sin(dAng);
  const x = p.x - pivot.x, y = p.y - pivot.y;
  return { x: pivot.x + x * c - y * s + dx, y: pivot.y + x * s + y * c + dy, h: wrap(p.h + dAng) };
}

/** Start pose that centres a chain's bbox on a table, keeping its rotation. */
export function centerStart(start, pieces, parts, table) {
  const { placed } = chain(start, pieces, parts);
  if (!placed.length || !table) return start;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const pl of placed) for (const q of samplePiece(pl.a, pl.part, pl.dir, 60)) for (const d of [TRACK_W / 2, -TRACK_W / 2]) {
    const [x, y] = offsetPt(q, d); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { x: start.x + table.w / 2 - (minX + maxX) / 2, y: start.y + table.h / 2 - (minY + maxY) / 2, h: start.h };
}
