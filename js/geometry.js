// filename: js/geometry.js
// Pose math and layout resolution. Pure — no DOM — so Node tests import it directly.
//
// World coordinates are millimetres, x right, y up (the SVG view flips y).
// A pose is { x, y, h } with h the heading in radians, counter-clockwise from +x.
// A layout is a chain of pieces { sku, dir: 'L'|'R', flip } laid end-to-end from
// project.start. Curves turn left (CCW) for dir 'L' and right for dir 'R'.

import { TRACK_W, BORDER_W, BORDER_END, BORDER_MAP, partLen, segLen, dirMode, dims, sysOf } from './parts.js';

export const TAU = Math.PI * 2;
export const rad = (d) => d * Math.PI / 180;
export const deg = (r) => r * 180 / Math.PI;
/** wrap an angle to (-PI, PI] */
export function wrap(a) { a = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a === -Math.PI ? Math.PI : a; }

/**
 * Segments of a placed part in driving order, each with its turn direction.
 * Plain parts are one segment; compound parts list several. flip reverses a
 * compound's segment order (curve-then-straight instead of straight-then-curve).
 */
export function segsOf(part, dir, flip) {
  const d = part.turn || (dir === 'R' ? 'R' : 'L');
  let segs;
  if (part.segs) segs = part.segs.map((g) => ({ ...g, dir: g.kind === 'curve' ? d : null }));
  else if (part.kind === 'curve') segs = [{ kind: 'curve', r: part.r, ang: part.ang, dir: d }];
  else segs = [{ kind: 'straight', len: part.len || 0, dir: null }];
  return flip && part.segs ? segs.reverse() : segs;
}

function segPose(p, g, t) {
  if (g.kind !== 'curve') return { x: p.x + t * Math.cos(p.h), y: p.y + t * Math.sin(p.h), h: p.h };
  const s = g.dir === 'R' ? -1 : 1, r = g.r;
  const cx = p.x - s * r * Math.sin(p.h), cy = p.y + s * r * Math.cos(p.h);
  const nh = p.h + s * (t / r);
  return { x: cx + s * r * Math.sin(nh), y: cy - s * r * Math.cos(nh), h: nh };
}

/** Pose after travelling distance t (0..len) along a piece that starts at pose p. */
export function poseAlong(p, part, dir, t, flip = false) {
  let pose = p;
  const segs = segsOf(part, dir, flip);
  for (let k = 0; k < segs.length; k++) {
    const L = segLen(segs[k]);
    if (t <= L || k === segs.length - 1) return segPose(pose, segs[k], Math.min(t, L));
    pose = segPose(pose, segs[k], L); t -= L;
  }
  return pose;
}

/** Signed turn of a placed piece in radians (0 for straights). */
export function turnOf(part, dir, flip) {
  return segsOf(part, dir, flip).reduce((a, g) => a + (g.kind === 'curve' ? (g.dir === 'R' ? -1 : 1) * rad(g.ang) : 0), 0);
}

/** Pose at the end of a piece. */
export function applyPiece(p, part, dir, flip = false) { return poseAlong(p, part, dir, partLen(part), flip); }

/** Centerline samples (inclusive of both ends) roughly every `step` mm. */
export function samplePiece(p, part, dir, step = 30, flip = false) {
  const L = partLen(part);
  const n = Math.max(1, Math.ceil(L / step));
  const out = [];
  for (let k = 0; k <= n; k++) out.push(poseAlong(p, part, dir, (L * k) / n, flip));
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

/** Normalised placement direction for a part: 'L'/'R' for turns, 'U'/'D' for ramps, else null. */
export function placeDir(part, dir) {
  const m = dirMode(part);
  if (m === 'turn') return dir === 'R' ? 'R' : 'L';
  if (m === 'ramp') return dir === 'D' ? 'D' : 'U';
  return null;
}

/** Height change of a ramp piece, in decks (two ramps climb one full deck). */
export const RAMP_RISE = 0.5;

/** Chain the pieces of a layout from a start pose. Returns placements without checks. */
export function chain(start, pieces, parts) {
  let pose = { ...start }, z = 0;
  const placed = [];
  pieces.forEach((pc, i) => {
    const part = parts.get(pc.sku);
    if (!part || part.kind === 'border') return;
    const dir = placeDir(part, pc.dir), flip = !!pc.flip;
    const a = pose, b = applyPiece(pose, part, dir, flip);
    const z0 = z, z1 = part.ramp ? z + (dir === 'D' ? -RAMP_RISE : RAMP_RISE) : z;
    placed.push({ i, sku: pc.sku, part, dir, flip, a, b, z0, z1, len: partLen(part) });
    pose = b; z = z1;
  });
  return { placed, end: pose, endZ: z };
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
  const { placed, end, endZ } = chain(start, project.pieces || [], parts);
  const closure = placed.length ? closureOf(start, end) : { gap: 0, ang: 0, closed: false, near: false };
  const looped = closure.closed || closure.near;
  const borders = borderPlan(placed, (parts.sys || sysOf(project.system)).borders === false ? 'off' : project.borders || 'off', looped);

  // samples + lanes + bbox
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let laneL = 0, laneR = 0, total = 0, turn = 0;
  for (const pl of placed) {
    const { trackW, laneOff } = dims(pl.part), half = trackW / 2;
    pl.pts = samplePiece(pl.a, pl.part, pl.dir, 30, pl.flip);
    pl.s0 = total; total += pl.len;
    for (const g of segsOf(pl.part, pl.dir, pl.flip)) {
      if (g.kind === 'curve') {
        const s = g.dir === 'R' ? -1 : 1, th = rad(g.ang);
        laneL += th * (g.r - s * laneOff); laneR += th * (g.r + s * laneOff);
        turn += s * g.ang;
      } else { laneL += g.len; laneR += g.len; }
    }
    const wl = half + (pl.bL ? BORDER_W : 0), wr = half + (pl.bR ? BORDER_W : 0);
    for (const q of pl.pts) for (const d of [wl, -wr]) {
      const [x, y] = offsetPt(q, d);
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const bbox = placed.length ? { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY } : null;

  // inventory use (track + counted shoulders)
  const counts = {};
  for (const pl of placed) counts[pl.sku] = (counts[pl.sku] || 0) + 1;
  for (const [sku, n] of Object.entries(borders.counts)) counts[sku] = (counts[sku] || 0) + n;
  const shortages = [];
  if (!unlimited) for (const [sku, n] of Object.entries(counts)) {
    const have = inventory[sku] ?? 0;
    if (n > have) shortages.push({ sku, need: n, have, short: n - have, border: parts.get(sku)?.kind === 'border' });
  }

  const overlaps = findOverlaps(placed, looped, total);
  const offTable = offTableSet(placed, project.table);
  const minZ = placed.reduce((m, p) => Math.min(m, p.z0, p.z1), 0);
  const elevated = placed.filter((p) => !p.part.ramp && p.z0 > 0.01).length;

  const out = { placed, end, endZ, start, closure, lanes: { left: laneL, right: laneR, avg: (laneL + laneR) / 2 }, length: total, turn, bbox, counts, shortages, overlaps, offTable, borders, minZ, elevated };
  out.issues = layoutIssues(out, project, parts);
  return out;
}

/**
 * Which sides of which pieces get shoulders, and how many of each shoulder sku.
 * mode 'curves': outside shoulders on plain curves. mode 'full': both sides of
 * straights and curves. Every run of bordered pieces gets two end pieces
 * (none if a closed loop is bordered all the way round).
 */
export function borderPlan(placed, mode, closed) {
  const counts = {};
  const add = (sku, n = 1) => { if (sku) counts[sku] = (counts[sku] || 0) + n; };
  for (const pl of placed) { pl.bL = false; pl.bR = false; }
  if (mode !== 'curves' && mode !== 'full') return { mode: 'off', counts };
  for (const pl of placed) {
    const m = BORDER_MAP[pl.sku]; if (!m) continue;
    if (pl.part.kind === 'curve') {
      const outsideIsRight = pl.dir !== 'R';
      if (m.out) { add(m.out); if (outsideIsRight) pl.bR = true; else pl.bL = true; }
      if (mode === 'full' && m.in) { add(m.in); if (outsideIsRight) pl.bL = true; else pl.bR = true; }
    } else if (mode === 'full' && m.side) { add(m.side, 2); pl.bL = true; pl.bR = true; }
  }
  // end pieces: one per side-run end
  let ends = 0;
  for (const side of ['bL', 'bR']) {
    const on = placed.map((p) => p[side]);
    if (!on.some(Boolean)) continue;
    if (closed && on.every(Boolean)) continue;
    for (let k = 0; k < on.length; k++) {
      const prev = k > 0 ? on[k - 1] : (closed ? on[on.length - 1] : false);
      if (on[k] && !prev) ends += 2;
    }
  }
  add('20598', ends);
  // end pieces are handed: every run takes one of each, so they split evenly
  return { mode, counts, ends, endHands: { left: ends / 2, right: ends / 2 } };
}

/**
 * Continuous shoulder runs for drawing: one entry per run of bordered pieces on
 * one side. side 1 = left of travel, -1 = right. pts carry t (mm from the run
 * start). loop: the run goes all the way round a closed layout (no end pieces).
 * Each open run end gets an end piece that clips on beside the neighbouring
 * track: `head` / `tail` are its centerline samples, with t running from
 * -BORDER_END up to 0 before the run and from len to len + BORDER_END after it.
 * Call after borderPlan() has set bL / bR and the pieces have pts.
 */
export function shoulderRuns(placed, closed) {
  const runs = [];
  for (const [key, side] of [['bL', 1], ['bR', -1]]) {
    const on = placed.map((p) => !!p[key]);
    if (!on.some(Boolean)) continue;
    const n = on.length;
    const loop = closed && on.every(Boolean);
    let groups = [];
    for (let k = 0; k < n; k++) {
      if (!on[k]) continue;
      if (k > 0 && on[k - 1]) groups[groups.length - 1].push(k); else groups.push([k]);
    }
    // a run that crosses the start/finish joint of a closed loop is one run
    if (closed && !loop && groups.length > 1 && on[0] && on[n - 1]) groups = [groups.pop().concat(groups.shift()), ...groups];
    for (const g of groups) {
      const pts = [];
      let t = 0;
      for (const k of g) {
        const pl = placed[k];
        pl.pts.forEach((q, j) => {
          if (j === 0 && pts.length) return;
          pts.push({ x: q.x, y: q.y, h: q.h, t: t + (pl.len * j) / (pl.pts.length - 1) });
        });
        t += pl.len;
      }
      // end pieces ride alongside the neighbouring pieces
      const along = (from, dirn) => {
        const out = [];
        let k = from, got = 0;
        while (got < BORDER_END - 0.5) {
          if (k < 0 || k >= n) { if (!closed) break; k = (k + n) % n; }
          if (g.includes(k)) break;
          const pl = placed[k], L = pl.len, take = Math.min(L, BORDER_END - got);
          const steps = Math.max(2, Math.ceil(take / 15));
          for (let j = 1; j <= steps; j++) {
            const d = (take * j) / steps;
            const q = poseAlong(pl.a, pl.part, pl.dir, dirn > 0 ? d : L - d, pl.flip);
            out.push({ x: q.x, y: q.y, h: q.h, t: dirn > 0 ? t + got + d : -(got + d) });
          }
          got += take; k += dirn;
        }
        return out;
      };
      const head = loop ? [] : along(g[0] - 1, -1).reverse();
      const tail = loop ? [] : along(g[g.length - 1] + 1, 1);
      runs.push({ side, pts, len: t, loop, pieces: g, head, tail });
    }
  }
  return runs;
}

/** Pieces whose track bands collide with a non-neighbouring part of the layout. A bridge clears when decks differ enough. */
export function findOverlaps(placed, closed, total) {
  const hits = new Set();
  // one layout is one track system, so the widest band sets the scale
  const W = placed.reduce((m, pl) => Math.max(m, dims(pl.part).trackW), 0) || TRACK_W;
  const cell = W;
  const grid = new Map();
  const pts = [];
  for (const pl of placed) {
    pl.pts.forEach((q, k) => {
      const f = k / (pl.pts.length - 1);
      pts.push({ x: q.x, y: q.y, s: pl.s0 + pl.len * f, z: pl.z0 + (pl.z1 - pl.z0) * f, i: pl.i });
    });
  }
  for (const p of pts) {
    const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
    let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(p);
  }
  const lim = W - 4, lim2 = lim * lim, along = W * 1.6;
  for (const p of pts) {
    const gx = Math.floor(p.x / cell), gy = Math.floor(p.y / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = grid.get(`${gx + dx},${gy + dy}`); if (!a) continue;
      for (const o of a) {
        if (o.i === p.i) continue;
        let ds = Math.abs(o.s - p.s); if (closed) ds = Math.min(ds, total - ds);
        if (ds < along) continue;
        if (Math.abs(o.z - p.z) >= CLEARANCE) continue;
        const ddx = o.x - p.x, ddy = o.y - p.y;
        if (ddx * ddx + ddy * ddy < lim2) { hits.add(p.i); hits.add(o.i); }
      }
    }
  }
  return hits;
}

/**
 * Deck difference (in decks) at which one track passes over another. Bridge
 * parts (crossing ramps and any track riding a deck between them) may run over
 * track below anywhere except the foot of a ramp, where it still sits on the
 * table: the first half of a ramp's length (a quarter deck) collides.
 */
export const CLEARANCE = 0.25;

/** Pieces whose band (and shoulders) leave the table rectangle [0,w]x[0,h]. */
export function offTableSet(placed, table) {
  const out = new Set();
  if (!table || !(table.w > 0) || !(table.h > 0)) return out;
  for (const pl of placed) {
    const half = dims(pl.part).trackW / 2;
    const wl = half + (pl.bL ? BORDER_W : 0), wr = half + (pl.bR ? BORDER_W : 0);
    for (const q of pl.pts) {
      let bad = false;
      for (const d of [wl, -wr]) { const [x, y] = offsetPt(q, d); if (x < -1 || y < -1 || x > table.w + 1 || y > table.h + 1) bad = true; }
      if (bad) { out.add(pl.i); break; }
    }
  }
  return out;
}

/** Human checks: closure, overlaps, table fit, inventory, digital hardware, bridges. */
export function layoutIssues(m, project, parts) {
  const L = [];
  const sys = parts.sys || sysOf(project.system);
  const foreign = (project.pieces || []).filter((pc) => !parts.has(pc.sku));
  if (foreign.length) L.push({ level: 'fail', title: `${foreign.length} piece(s) aren't ${sys.short} parts`, detail: `${[...new Set(foreign.map((pc) => pc.sku))].slice(0, 6).join(', ')} — left out of the plan. A layout uses one track system; remove them or switch systems.` });
  if (!m.placed.length) { L.push({ level: 'info', title: 'Empty layout', detail: 'Add parts from the library, trace a shape, or generate one.' }); return L; }
  if (m.closure.closed) L.push({ level: 'ok', title: 'Loop closes', detail: `Gap ${Math.round(m.closure.gap)} mm, ${m.closure.ang.toFixed(1)}° — inside joint play.` });
  else if (m.closure.near) L.push({ level: 'warn', title: 'Loop nearly closes', detail: `Gap ${Math.round(m.closure.gap)} mm at ${m.closure.ang.toFixed(1)}°. Joints can usually flex this much, but check it on the table.` });
  else L.push({ level: 'fail', title: 'Loop is open', detail: `End is ${Math.round(m.closure.gap)} mm from the start, heading off by ${m.closure.ang.toFixed(0)}°.` });
  if (Math.abs(m.endZ) > 0.01) L.push({ level: 'fail', title: 'Loop ends at a different height', detail: `The track finishes ${m.endZ > 0 ? 'up' : 'down'} ${Math.abs(m.endZ)} deck(s). Every crossing ramp up needs a ramp down.` });
  if (m.minZ < -0.01) L.push({ level: 'fail', title: 'Ramp dips below the table', detail: 'A crossing ramp goes down from table level. Flip it to climb instead.' });
  if (m.overlaps.size) L.push({ level: 'fail', title: 'Track overlaps itself', detail: `${m.overlaps.size} piece(s) collide — shown in red. ${sys.id === 'go' ? 'GO!!! flyovers and crossings aren\'t in the planner yet, so reroute this stretch.' : 'Use crossing ramps (20587) to lift one track over the other.'}` });
  if (m.elevated) L.push({ level: 'info', title: `${m.elevated} piece(s) up on supports`, detail: 'Track between ramps rides a deck up. Supports are not counted in the parts list.' });
  if (m.offTable.size) L.push({ level: 'warn', title: 'Hangs off the table', detail: `${m.offTable.size} piece(s) run past the table edge.` });
  const trackShort = m.shortages.filter((s) => !s.border), borderShort = m.shortages.filter((s) => s.border);
  for (const s of trackShort) {
    const p = parts.get(s.sku);
    L.push({ level: 'fail', title: `Short ${s.short} × ${p ? p.name : s.sku}`, detail: `Layout uses ${s.need}, inventory has ${s.have}.` });
  }
  if (borderShort.length) L.push({ level: 'warn', title: `Shoulders short (${borderShort.reduce((a, s) => a + s.short, 0)} pieces)`, detail: 'See the To buy tab. Shoulders are looks and car catchers, not needed to run.' });
  const skus = m.placed.map((p) => p.part);
  const cu = skus.filter((p) => p.special === 'cu').length;
  if (sys.id === 'go') {
    if (!cu) L.push({ level: 'warn', title: 'No connecting section', detail: 'GO!!! needs one 61666 connecting section in the loop — the transformer and controllers plug in there.' });
    else if (cu > 1) L.push({ level: 'warn', title: `${cu} connecting sections`, detail: 'One connecting section powers the track.' });
    return L;
  }
  if (!cu) L.push({ level: 'warn', title: 'No Control Unit straight', detail: 'DIGITAL 132 needs one 30352 Control Unit section in the loop.' });
  else if (cu > 1) L.push({ level: 'warn', title: `${cu} Control Unit straights`, detail: 'Only one Control Unit drives a track.' });
  const lc = skus.filter((p) => p.special === 'lc').length;
  if (!lc) L.push({ level: 'info', title: 'No lane changes', detail: 'Digital racing gets interesting with at least one lane change.' });
  const pit = skus.filter((p) => p.special === 'pit').length;
  if (pit > 2) L.push({ level: 'warn', title: `${pit} pit lanes`, detail: 'The Control Unit supports at most two pit lanes.' });
  return L;
}

/**
 * How much of the shelf a layout uses: track pieces placed (capped at what is
 * owned, so shortages don't push it past 100%) over track pieces owned.
 * Shoulders are left out — they are counted, not laid. Returns { used, owned, pct, short }.
 */
export function shelfUse(counts, inventory, parts) {
  let used = 0, owned = 0, short = 0;
  for (const [sku, have] of Object.entries(inventory || {})) {
    const p = parts.get(sku);
    if (!p || p.kind === 'border' || !(have > 0)) continue;
    owned += have;
    used += Math.min(have, counts[sku] || 0);
  }
  for (const [sku, n] of Object.entries(counts || {})) {
    const p = parts.get(sku);
    if (p && p.kind !== 'border') short += Math.max(0, n - (inventory?.[sku] ?? 0));
  }
  return { used, owned, short, pct: owned ? (100 * used) / owned : 0 };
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
  for (const pl of placed) for (const q of samplePiece(pl.a, pl.part, pl.dir, 60, pl.flip)) for (const d of [dims(pl.part).trackW / 2, -dims(pl.part).trackW / 2]) {
    const [x, y] = offsetPt(q, d); minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  return { x: start.x + table.w / 2 - (minX + maxX) / 2, y: start.y + table.h / 2 - (minY + maxY) / 2, h: start.h };
}
