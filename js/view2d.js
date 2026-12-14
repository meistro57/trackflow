// filename: js/view2d.js
// SVG plan view: table, grid, background image, track pieces, trace, cursor.
// drawPlan() is a pure string renderer reused for the live view, SVG export and
// generator thumbnails. View2D wraps it with pan / zoom / pinch / trace / move /
// drag-to-reshape (grab the track, pull, and a dashed preview follows the cursor).
//
// The plan keeps a fixed "layout board" palette (pale board, asphalt track) so it
// reads the same in light and dark themes and in exports.

import { piecePolygon, offsetPt, shoulderRuns } from './geometry.js';
import { BORDER_W, KERB_W, KERB_STEP, BORDER_END, dims } from './parts.js';
import { len, getUnits, esc } from './util.js';

export const PAL = {
  board: '#e3e8df', boardEdge: '#7f8b7b', grid: '#cfd6ca', gridMajor: '#b5c0b0', label: '#4f5761',
  track: '#2d3137', banked: '#3d3646', edge: '#f2f3f4', slot: '#8f99a4', joint: '#5a616a',
  cu: '#e0592a', lc: '#4a8fd6', uphill: '#3fbf6f', downhill: '#f08a24', pit: '#6f7a83', pitFill: '#454b52', overlap: '#d83a3a', off: '#e0a64a',
  sel: '#2b9bf0', deck: '#4a5059', curb: '#d6342c', kerbWhite: '#f4f4f4', shoulder: '#8a9098', shoulderEdge: '#5f666e', trace: '#e0592a', arrow: 'rgba(255,255,255,.5)', outside: '#eef0f2',
};

const r1 = (v) => Math.round(v * 10) / 10;
const pathOf = (pts, X, Y, close = true) => pts.length ? 'M' + pts.map(([x, y]) => `${r1(X(x))} ${r1(Y(y))}`).join('L') + (close ? 'Z' : '') : '';

/**
 * Pure renderer. ctx = { W, H, view:{cx,cy,s}, model, project, lib, sel, opts }
 * opts: { grid, arrows, labels, cursor, thumb, outside }
 */
export function drawPlan(ctx) {
  const { W, H, view, model, project, sel = null, opts = {} } = ctx;
  const { cx, cy, s } = view;
  const X = (x) => (x - cx) * s + W / 2, Y = (y) => H / 2 - (y - cy) * s;
  const out = [];
  const T = project.table;
  out.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="${opts.outside || 'transparent'}"/>`);

  // board + grid
  if (T && T.w > 0 && T.h > 0) {
    out.push(`<rect x="${r1(X(0))}" y="${r1(Y(T.h))}" width="${r1(T.w * s)}" height="${r1(T.h * s)}" fill="${PAL.board}" stroke="${PAL.boardEdge}" stroke-width="1.5" rx="2"/>`);
    if (opts.grid !== false && !opts.thumb) {
      const metric = getUnits() === 'metric';
      const minor = metric ? 100 : 152.4, major = metric ? 500 : 304.8;
      const step = minor * s >= 10 ? minor : major * s >= 8 ? major : 0;
      if (step) {
        const g = [];
        for (let x = step; x < T.w - 0.5; x += step) { const mj = Math.abs(x / major - Math.round(x / major)) < 1e-6; g.push(`<line x1="${r1(X(x))}" y1="${r1(Y(0))}" x2="${r1(X(x))}" y2="${r1(Y(T.h))}" stroke="${mj ? PAL.gridMajor : PAL.grid}" stroke-width="${mj ? 1 : .6}"/>`); }
        for (let y = step; y < T.h - 0.5; y += step) { const mj = Math.abs(y / major - Math.round(y / major)) < 1e-6; g.push(`<line x1="${r1(X(0))}" y1="${r1(Y(y))}" x2="${r1(X(T.w))}" y2="${r1(Y(y))}" stroke="${mj ? PAL.gridMajor : PAL.grid}" stroke-width="${mj ? 1 : .6}"/>`); }
        out.push(g.join(''));
      }
      out.push(`<text x="${r1(X(T.w / 2))}" y="${r1(Y(T.h) - 8)}" text-anchor="middle" class="pl-dim" fill="${PAL.label}">${esc(len(T.w))}</text>`);
      out.push(`<text x="${r1(X(0) - 8)}" y="${r1(Y(T.h / 2))}" text-anchor="middle" class="pl-dim" fill="${PAL.label}" transform="rotate(-90 ${r1(X(0) - 8)} ${r1(Y(T.h / 2))})">${esc(len(T.h))}</text>`);
    }
  }

  // background image (scaled, under the track)
  const bg = project.bg;
  if (bg && bg.data && bg.show && bg.h > 0 && !opts.thumb) {
    out.push(`<image href="${bg.data}" x="${r1(X(bg.x))}" y="${r1(Y(bg.y + bg.h))}" width="${r1(bg.w * s)}" height="${r1(bg.h * s)}" opacity="${bg.opacity}" preserveAspectRatio="none" pointer-events="none"/>`);
  }

  const placed = model?.placed || [];
  // one layout is one track system: take its geometry from the first piece
  const D = dims(placed[0]?.part), half = D.trackW / 2, LANE_OFF = D.laneOff;

  // pit lane side bands go first (beside the track)
  for (const pl of placed) {
    if (pl.part.special !== 'pit') continue;
    const side = pl.flip ? 1 : -1;
    // taper the ends so it reads as a lane that leaves and rejoins the track
    const n = pl.pts.length, tp = Math.max(1, Math.round(n * 0.22));
    const f = (k) => Math.min(1, Math.min(k, n - 1 - k) / tp);
    const inner = pl.pts.map((q) => offsetPt(q, side * (half - 2)));
    const outerT = pl.pts.map((q, k) => offsetPt(q, side * (half - 2 + 116 * f(k)))).reverse();
    out.push(`<path d="${pathOf(inner.concat(outerT), X, Y)}" fill="${PAL.pitFill}" stroke="${PAL.edge}" stroke-width="1" pointer-events="none"/>`);
    const slot = pl.pts.map((q, k) => offsetPt(q, side * (LANE_OFF + (half + 58 - LANE_OFF) * f(k))));
    out.push(`<path d="${pathOf(slot, X, Y, false)}" fill="none" stroke="${PAL.slot}" stroke-width="${Math.max(1, 5 * s)}" pointer-events="none"/>`);
  }

  // shoulders under everything: grey run-off, red/white kerb on the track edge,
  // tapered to nothing over an end piece at each end of a run
  if (!opts.thumb) {
    const closed = !!(model?.closure?.near) && placed.length > 1;
    for (const run of shoulderRuns(placed, closed)) {
      const sg = run.side, L = run.len;
      // full width over the bordered pieces, ramping to nothing across each end piece
      const wOf = (t) => (t < 0 ? BORDER_W * (1 + t / BORDER_END) : t > L ? BORDER_W * (1 - (t - L) / BORDER_END) : BORDER_W);
      const all = run.head.concat(run.pts, run.tail);
      const inner = all.map((q) => offsetPt(q, sg * (half - 1)));
      const outer = all.map((q) => offsetPt(q, sg * (half + Math.max(0, wOf(q.t))))).reverse();
      out.push(`<path d="${pathOf(inner.concat(outer), X, Y)}" fill="${PAL.shoulder}" stroke="${PAL.shoulderEdge}" stroke-width="1" stroke-linejoin="round" pointer-events="none"/>`);
      // kerb runs the length of the bordered pieces
      const kp = run.pts.map((q) => offsetPt(q, sg * (half + KERB_W / 2)));
      if (kp.length > 1) {
        const d = pathOf(kp, X, Y, run.loop);
        const kw = r1(Math.max(1.5, KERB_W * s)), blk = r1(Math.max(1.5, KERB_STEP * s));
        out.push(`<path d="${d}" fill="none" stroke="${PAL.kerbWhite}" stroke-width="${kw}" pointer-events="none"/>`);
        out.push(`<path d="${d}" fill="none" stroke="${PAL.curb}" stroke-width="${kw}" stroke-dasharray="${blk} ${blk}" pointer-events="none"/>`);
      }
    }
  }

  // track pieces, lowest deck first so bridges draw over the track below
  const order = placed.map((pl, k) => ({ pl, k, z: Math.max(pl.z0 || 0, pl.z1 || 0) })).sort((p, q) => p.z - q.z || p.k - q.k).map((o) => o.pl);
  const sw = Math.max(1, 5 * s);
  const bump = (f) => Math.pow(Math.sin(Math.PI * f), 2);
  for (const pl of order) {
    const over = model.overlaps?.has(pl.i), off = model.offTable?.has(pl.i);
    const up = Math.max(pl.z0 || 0, pl.z1 || 0) > 0.01;
    const sp = pl.part.special;
    const poly = piecePolygon(pl.pts, D.trackW);
    if (up && !opts.thumb) {
      const dz = 10 * Math.max(pl.z0, pl.z1);
      out.push(`<path d="${pathOf(poly, (x) => X(x) + dz, (y) => Y(y) + dz)}" fill="rgba(0,0,0,.28)" pointer-events="none"/>`);
    }
    const fill = over ? PAL.overlap : up ? PAL.deck : pl.part.banked ? PAL.banked : PAL.track;
    out.push(`<path data-i="${pl.i}" class="pc" d="${pathOf(poly, X, Y)}" fill="${fill}" stroke="${off ? PAL.off : PAL.edge}" stroke-width="${off ? 2.5 : 1}"${off ? ' stroke-dasharray="6 4"' : ''}/>`);
    if (sp === 'cu') {
      const a = pl.pts[0], b = pl.pts[pl.pts.length - 1];
      const inset = D.trackW * 0.03, deep = D.trackW * 0.26;
      const box = [offsetPt(a, half - inset), offsetPt(b, half - inset), offsetPt(b, half - deep), offsetPt(a, half - deep)];
      out.push(`<path d="${pathOf(box, X, Y)}" fill="${PAL.cu}" opacity=".85" pointer-events="none"/>`);
    }
    // lane slots: chicanes and hairpins pinch the lanes together
    const n = pl.pts.length - 1;
    const pinch = sp === 'chicane' ? 0.7 : sp === 'hairpin' ? 0.75 : 0;
    if (!opts.thumb) for (const o of [LANE_OFF, -LANE_OFF]) out.push(`<path d="${pathOf(pl.pts.map((q, k) => offsetPt(q, o * (1 - pinch * bump(k / n)))), X, Y, false)}" fill="none" stroke="${PAL.slot}" stroke-width="${sw}" pointer-events="none"/>`);
    else out.push(`<path d="${pathOf(pl.pts.map((q) => [q.x, q.y]), X, Y, false)}" fill="none" stroke="${PAL.slot}" stroke-width="1" pointer-events="none"/>`);
    if (sp === 'lc') {
      // crossover slot(s): from one lane to the other between 20% and 80% of the piece
      const ins = (pl.part.turn || 'L') === 'L' ? 1 : -1;
      const pairs = pl.part.lc === 'X' ? [[1, -1], [-1, 1]] : pl.part.lc === 'L' ? [[-1, 1]] : pl.part.lc === 'R' ? [[1, -1]] : pl.part.lc === 'IO' ? [[ins, -ins]] : [[-ins, ins]];
      const k0 = Math.round(n * 0.2), k1 = Math.max(k0 + 1, Math.round(n * 0.8));
      for (const [o1, o2] of pairs) {
        const pts = [];
        for (let k = k0; k <= k1; k++) { const f = (k - k0) / (k1 - k0), e = f * f * (3 - 2 * f); pts.push(offsetPt(pl.pts[k], LANE_OFF * (o1 + (o2 - o1) * e))); }
        out.push(`<path d="${pathOf(pts, X, Y, false)}" fill="none" stroke="${PAL.lc}" stroke-width="${Math.max(1.4, 9 * s)}" stroke-linecap="round" pointer-events="none"/>`);
      }
    }
    if (pl.part.ramp && !opts.thumb) {
      // chevrons point the way the cars drive: green climbing, orange descending
      const col = pl.dir === 'D' ? PAL.downhill : PAL.uphill;
      for (const f of [0.3, 0.7]) {
        const m = pl.pts[Math.round(n * f)], h = m.h, k = Math.max(5, 70 * s);
        const P = (ang, r) => `${r1(X(m.x) + Math.cos(-(h + ang)) * r)} ${r1(Y(m.y) + Math.sin(-(h + ang)) * r)}`;
        out.push(`<path d="M${P(2.4, k)}L${P(0, k * .7)}L${P(-2.4, k)}" fill="none" stroke="${col}" stroke-width="${Math.max(1.5, 10 * s)}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`);
      }
    }
    if (!opts.thumb) {
      const a = pl.pts[0], j1 = offsetPt(a, half), j2 = offsetPt(a, -half);
      out.push(`<line x1="${r1(X(j1[0]))}" y1="${r1(Y(j1[1]))}" x2="${r1(X(j2[0]))}" y2="${r1(Y(j2[1]))}" stroke="${PAL.joint}" stroke-width="1" pointer-events="none"/>`);
    }
    if (opts.arrows !== false && !opts.thumb && s > 0.05 && !pl.part.ramp) {
      const m = pl.pts[Math.floor(pl.pts.length / 2)];
      const k = Math.min(16, 40 * s);
      const tip = [X(m.x) + Math.cos(-m.h) * k * .6, Y(m.y) + Math.sin(-m.h) * k * .6];
      const l1 = [X(m.x) + Math.cos(-m.h + 2.5) * k * .5, Y(m.y) + Math.sin(-m.h + 2.5) * k * .5];
      const l2 = [X(m.x) + Math.cos(-m.h - 2.5) * k * .5, Y(m.y) + Math.sin(-m.h - 2.5) * k * .5];
      out.push(`<path d="M${r1(l1[0])} ${r1(l1[1])}L${r1(tip[0])} ${r1(tip[1])}L${r1(l2[0])} ${r1(l2[1])}" fill="none" stroke="${PAL.arrow}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`);
    }
    if (opts.labels && s > 0.22) {
      const m = pl.pts[Math.floor(pl.pts.length / 2)];
      out.push(`<text x="${r1(X(m.x))}" y="${r1(Y(m.y) + 4)}" text-anchor="middle" class="pl-sku" pointer-events="none">${esc(pl.sku)}</text>`);
    }
  }

  // start / finish line
  if (placed.length) {
    const a = placed[0].a, p1 = offsetPt(a, half), p2 = offsetPt(a, -half);
    out.push(`<line x1="${r1(X(p1[0]))}" y1="${r1(Y(p1[1]))}" x2="${r1(X(p2[0]))}" y2="${r1(Y(p2[1]))}" stroke="#fff" stroke-width="${Math.max(3, 14 * s)}" pointer-events="none"/>`);
    out.push(`<line x1="${r1(X(p1[0]))}" y1="${r1(Y(p1[1]))}" x2="${r1(X(p2[0]))}" y2="${r1(Y(p2[1]))}" stroke="#15181c" stroke-width="${Math.max(3, 14 * s)}" stroke-dasharray="${Math.max(2, 10 * s)}" pointer-events="none"/>`);
  }

  // selection + gap + cursor
  const selPl = sel != null ? placed.find((p) => p.i === sel) : null;
  if (selPl && !opts.thumb) out.push(`<path d="${pathOf(piecePolygon(selPl.pts, D.trackW), X, Y)}" fill="${PAL.sel}" fill-opacity=".18" stroke="${PAL.sel}" stroke-width="3" pointer-events="none"/>`);
  if (placed.length && model.closure && !model.closure.closed && !opts.thumb) {
    out.push(`<line x1="${r1(X(model.end.x))}" y1="${r1(Y(model.end.y))}" x2="${r1(X(model.start.x))}" y2="${r1(Y(model.start.y))}" stroke="${PAL.overlap}" stroke-width="2" stroke-dasharray="5 5" pointer-events="none"/>`);
  }
  if (opts.cursor && model) {
    const p = selPl ? selPl.b : model.end;
    const k = 13;
    const tip = [X(p.x) + Math.cos(-p.h) * k * 1.3, Y(p.y) + Math.sin(-p.h) * k * 1.3];
    const b1 = [X(p.x) + Math.cos(-p.h + Math.PI / 2) * k * .8, Y(p.y) + Math.sin(-p.h + Math.PI / 2) * k * .8];
    const b2 = [X(p.x) + Math.cos(-p.h - Math.PI / 2) * k * .8, Y(p.y) + Math.sin(-p.h - Math.PI / 2) * k * .8];
    out.push(`<path d="M${r1(b1[0])} ${r1(b1[1])}L${r1(tip[0])} ${r1(tip[1])}L${r1(b2[0])} ${r1(b2[1])}Z" fill="${PAL.cu}" stroke="#fff" stroke-width="1.5" pointer-events="none"/>`);
  }

  // trace
  const tr = project.trace;
  if (tr && tr.pts && tr.pts.length > 1 && !opts.thumb && opts.trace !== false) {
    out.push(`<path d="${pathOf(tr.pts, X, Y, tr.closed)}" fill="none" stroke="${PAL.trace}" stroke-width="3" stroke-dasharray="9 6" stroke-linecap="round" stroke-linejoin="round" opacity=".9" pointer-events="none"/>`);
    out.push(`<circle cx="${r1(X(tr.pts[0][0]))}" cy="${r1(Y(tr.pts[0][1]))}" r="5" fill="${PAL.trace}" pointer-events="none"/>`);
  }
  return out.join('');
}

/** View that fits a bbox into W x H with padding. */
export function fitViewTo(b, W, H, pad = 40) {
  const w = Math.max(200, b.maxX - b.minX), h = Math.max(200, b.maxY - b.minY);
  const s = Math.min((W - pad * 2) / w, (H - pad * 2) / h);
  return { cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, s: Math.max(0.01, s) };
}

/** Bounds of table ∪ track ∪ trace. */
export function sceneBounds(project, model) {
  let minX = 0, minY = 0, maxX = project.table?.w || 2000, maxY = project.table?.h || 1500;
  const b = model?.bbox;
  if (b) { minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY); maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY); }
  for (const [x, y] of project.trace?.pts || []) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  return { minX, minY, maxX, maxY };
}

/** Standalone SVG for export / thumbnails. */
export function planSVG(project, model, { W = 1400, H = 900, thumb = false, title = '' } = {}) {
  const view = fitViewTo(thumb ? (model?.bbox || sceneBounds(project, model)) : sceneBounds(project, model), W, H, thumb ? 6 : 60);
  const body = drawPlan({ W, H, view, model, project, opts: { thumb, grid: !thumb, arrows: !thumb, trace: false, outside: thumb ? 'transparent' : '#ffffff' } });
  const t = title ? `<text x="24" y="${H - 22}" font-family="Barlow, sans-serif" font-size="18" font-weight="700" fill="#15181c">${esc(title)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><style>.pl-dim{font:600 13px Barlow,sans-serif}.pl-sku{font:600 10px Barlow,sans-serif;fill:#fff}</style>${body}${t}</svg>`;
}

export class View2D {
  constructor(el, h) {
    this.el = el; this.h = h;
    this.view = { cx: 1800, cy: 1000, s: 0.2 };
    this.mode = 'select';
    this.data = null;
    this.ptrs = new Map();
    el.innerHTML = '<svg class="plan-svg" role="img" aria-label="Track plan"></svg>';
    this.svg = el.firstChild;
    this.svg.addEventListener('pointerdown', (e) => this.down(e));
    this.svg.addEventListener('pointermove', (e) => this.move(e));
    this.svg.addEventListener('pointerup', (e) => this.up(e));
    this.svg.addEventListener('pointercancel', (e) => this.up(e, true));
    this.svg.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.svg.addEventListener('dblclick', (e) => { const t = e.target.closest?.('[data-i]'); if (t && this.mode === 'select') this.h.flip(+t.dataset.i); });
    this.svg.addEventListener('contextmenu', (e) => e.preventDefault());
    new ResizeObserver(() => this.render()).observe(el);
    this.raf = 0;
  }
  setMode(m) { this.mode = m; this.svg.dataset.mode = m; }
  set(data) { this.data = data; this.render(); }
  size() { return { W: this.el.clientWidth || 800, H: this.el.clientHeight || 600 }; }
  toWorld(px, py) { const { W, H } = this.size(); const { cx, cy, s } = this.view; return [(px - W / 2) / s + cx, (H / 2 - py) / s + cy]; }
  local(e) { const r = this.svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  fit() { if (!this.data) return; const { W, H } = this.size(); this.view = fitViewTo(sceneBounds(this.data.project, this.data.model), W, H, 50); this.render(); }
  zoom(f) { this.view.s = Math.min(6, Math.max(0.01, this.view.s * f)); this.render(); }
  render() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      if (!this.data) return;
      const { W, H } = this.size();
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      this.svg.innerHTML = drawPlan({ W, H, view: this.view, ...this.data, opts: { ...this.data.opts, cursor: true } })
        + (this.live ? `<path id="liveTrace" fill="none" stroke="${PAL.trace}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d=""/>` : '')
        + (this.bend ? `<g id="bendGhost" pointer-events="none"><path fill="none" stroke="${PAL.sel}" stroke-width="4" stroke-dasharray="10 6" stroke-linecap="round" stroke-linejoin="round" opacity=".9" d=""/><line stroke="${PAL.sel}" stroke-width="1.5" stroke-dasharray="3 4"/><circle r="5" fill="#fff" stroke="${PAL.sel}" stroke-width="2"/><circle r="7" fill="${PAL.sel}" stroke="#fff" stroke-width="2"/></g>` : '');
      if (this.live) this.drawLive();
      if (this.bend) this.drawBend();
    });
  }
  drawLive() {
    const el = this.svg.querySelector('#liveTrace'); if (!el || !this.live) return;
    const { W, H } = this.size(); const { cx, cy, s } = this.view;
    el.setAttribute('d', 'M' + this.live.map(([x, y]) => `${r1((x - cx) * s + W / 2)} ${r1(H / 2 - (y - cy) * s)}`).join('L'));
  }
  drawBend() {
    const g = this.svg.querySelector('#bendGhost'); if (!g || !this.bend) return;
    const { W, H } = this.size(); const { cx, cy, s } = this.view;
    const X = (x) => r1((x - cx) * s + W / 2), Y = (y) => r1(H / 2 - (y - cy) * s);
    const [path, line, c0, c1] = g.children;
    const pts = this.bend.moved ? this.h.bendPreview?.(this.bend.grab, this.bend.to) : null;
    path.setAttribute('d', pts?.length ? 'M' + pts.map(([x, y]) => `${X(x)} ${Y(y)}`).join('L') : '');
    const [ax, ay] = this.bend.grab, [bx, by] = this.bend.to;
    line.setAttribute('x1', X(ax)); line.setAttribute('y1', Y(ay)); line.setAttribute('x2', X(bx)); line.setAttribute('y2', Y(by));
    c0.setAttribute('cx', X(ax)); c0.setAttribute('cy', Y(ay));
    c1.setAttribute('cx', X(bx)); c1.setAttribute('cy', Y(by));
  }
  down(e) {
    this.svg.setPointerCapture(e.pointerId);
    const [px, py] = this.local(e);
    this.ptrs.set(e.pointerId, { x: px, y: py });
    if (this.ptrs.size === 2) {
      this.live = null; this.drag = null; if (this.bend) { this.bend = null; this.render(); }
      const [a, b] = [...this.ptrs.values()];
      this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: this.view.s, w: this.toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) };
      return;
    }
    const panBtn = e.button === 1 || e.button === 2;
    if (this.mode === 'trace' && !panBtn) {
      this.live = [this.toWorld(px, py)];
      this.render();
      return;
    }
    const t = e.target.closest?.('[data-i]');
    if (this.mode === 'drag' && !panBtn && t) {
      const w = this.toWorld(px, py);
      this.bend = { grab: w, to: w, x: px, y: py, moved: false };
      this.render();
      return;
    }
    this.drag = { x: px, y: py, cx: this.view.cx, cy: this.view.cy, i: t ? +t.dataset.i : null, moved: false, pan: panBtn || this.mode !== 'move', last: [px, py] };
  }
  move(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    const [px, py] = this.local(e);
    this.ptrs.set(e.pointerId, { x: px, y: py });
    if (this.pinch && this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const s = Math.min(6, Math.max(0.01, this.pinch.s0 * d / Math.max(1, this.pinch.d0)));
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const { W, H } = this.size();
      this.view = { s, cx: this.pinch.w[0] - (mx - W / 2) / s, cy: this.pinch.w[1] - (H / 2 - my) / s };
      this.render(); return;
    }
    if (this.bend) {
      if (Math.hypot(px - this.bend.x, py - this.bend.y) > 4) this.bend.moved = true;
      this.bend.to = this.toWorld(px, py);
      cancelAnimationFrame(this.braf);
      this.braf = requestAnimationFrame(() => this.drawBend());
      return;
    }
    if (this.live) {
      const w = this.toWorld(px, py), l = this.live[this.live.length - 1];
      if (Math.hypot(w[0] - l[0], w[1] - l[1]) * this.view.s > 5) { this.live.push(w); this.drawLive(); }
      return;
    }
    const d = this.drag; if (!d) return;
    if (Math.hypot(px - d.x, py - d.y) > 4) d.moved = true;
    if (!d.moved) return;
    if (d.pan) { this.view.cx = d.cx - (px - d.x) / this.view.s; this.view.cy = d.cy + (py - d.y) / this.view.s; this.render(); }
    else { this.h.moveBy((px - d.last[0]) / this.view.s, -(py - d.last[1]) / this.view.s); d.last = [px, py]; }
  }
  up(e, cancel) {
    this.ptrs.delete(e.pointerId);
    if (this.pinch) { if (this.ptrs.size < 2) this.pinch = null; this.drag = null; return; }
    if (this.live) {
      const pts = this.live; this.live = null;
      if (!cancel && pts.length > 3) this.h.trace(pts); else this.render();
      return;
    }
    if (this.bend) {
      const b = this.bend; this.bend = null;
      if (!cancel && b.moved) this.h.reshape(b.grab, b.to); else this.render();
      return;
    }
    const d = this.drag; this.drag = null;
    if (!d || cancel) return;
    if (!d.moved) this.h.select(d.i);
    else if (!d.pan) this.h.moveEnd();
  }
  wheel(e) {
    e.preventDefault();
    const [px, py] = this.local(e);
    const w = this.toWorld(px, py);
    const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
    const s = Math.min(6, Math.max(0.01, this.view.s * f));
    const { W, H } = this.size();
    this.view = { s, cx: w[0] - (px - W / 2) / s, cy: w[1] - (H / 2 - py) / s };
    this.render();
  }
}
