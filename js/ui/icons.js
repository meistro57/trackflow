// filename: js/ui/icons.js
// Line icons (same stroke style as RailFlow/StairFlow) and part thumbnails.

import { samplePiece, piecePolygon, offsetPt } from '../geometry.js';
import { dims } from '../parts.js';

const P = {
  file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/>',
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-2 9H5z"/>',
  save: '<path d="M5 3h11l3 3v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  down: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  up: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  pen: '<path d="M4 20c3-1 4-6 8-7s5 3 8 1"/><path d="m14 4 6 6-3 3-6-6z"/>',
  dice: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r="1.2"/><circle cx="15" cy="15" r="1.2"/><circle cx="15" cy="9" r="1.2"/><circle cx="9" cy="15" r="1.2"/>',
  rotl: '<path d="M4 4v5h5"/><path d="M5 9a8 8 0 1 1 1.6 7.4"/>',
  rotr: '<path d="M20 4v5h-5"/><path d="M19 9a8 8 0 1 0-1.6 7.4"/>',
  mirror: '<path d="M12 3v18"/><path d="M8 7 3 12l5 5zM16 7l5 5-5 5z"/>',
  reverse: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  move: '<path d="M12 3v18M3 12h18M12 3 9 6M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  cursor: '<path d="m5 3 14 8-6 2-2 6z"/>',
  center: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  box: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  cart: '<path d="M3 4h2l2 12h11l2-8H6.5"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>',
};

export const icon = (n, cls = 'i') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;

/** Little top-down drawing of one part (always drawn turning left). */
export function partThumb(part, dir = 'L') {
  if (part.kind === 'border') {
    const stripes = Array.from({ length: 8 }, (_, k) => `<rect x="${8 + k * 10}" y="24" width="10" height="12" fill="${k % 2 ? '#f4f4f4' : '#d6342c'}"/>`).join('');
    return `<svg viewBox="0 0 96 60" class="pthumb" aria-hidden="true">${stripes}</svg>`;
  }
  const D = dims(part), TRACK_W = D.trackW, LANE_OFF = D.laneOff, k = TRACK_W / 198;
  const pts = samplePiece({ x: 0, y: 0, h: 0 }, part, dir, 25 * k);
  const poly = piecePolygon(pts, TRACK_W);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of poly) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  // keep a common scale so a 1/4 straight looks short next to a full straight
  const span = Math.max(maxX - minX, maxY - minY, 700 * k);
  const W = 96, H = 60, s = Math.min((W - 8) / span, (H - 8) / Math.max(maxY - minY, TRACK_W)) ;
  const ox = (W - (maxX - minX) * s) / 2 - minX * s, oy = (H + (maxY - minY) * s) / 2 + minY * s;
  const P2 = (a) => a.map(([x, y]) => `${(x * s + ox).toFixed(1)},${(oy - y * s).toFixed(1)}`).join(' ');
  const fill = part.banked ? '#3d3646' : '#2d3137';
  let extra = '';
  const pinch = part.special === 'chicane' ? 0.7 : part.special === 'hairpin' ? 0.75 : 0, nn = pts.length - 1;
  for (const o of [LANE_OFF, -LANE_OFF]) extra += `<polyline points="${P2(pts.map((q, k) => offsetPt(q, o * (1 - pinch * Math.sin(Math.PI * k / nn) ** 2))))}" fill="none" stroke="#8f99a4" stroke-width="1"/>`;
  if (part.special === 'cu') extra += `<polyline points="${P2([offsetPt(pts[0], 70 * k), offsetPt(pts[pts.length - 1], 70 * k)])}" stroke="#e0592a" stroke-width="${Math.max(2, 40 * k * s)}" fill="none"/>`;
  if (part.special === 'lc' && part.kind === 'compound') {
    const ins = part.turn === 'R' ? -1 : 1, a = part.lc === 'IO' ? ins : -ins, n = pts.length - 1;
    const seg = []; for (let k = Math.round(n * .2); k <= Math.round(n * .8); k++) { const f = (k - n * .2) / (n * .6); seg.push(offsetPt(pts[k], LANE_OFF * (a - 2 * a * f))); }
    extra += `<polyline points="${P2(seg)}" stroke="#4a8fd6" stroke-width="2" fill="none"/>`;
  } else if (part.special === 'lc') extra += `<polyline points="${P2([offsetPt(pts[Math.round(pts.length * .2)], part.lc === 'L' ? -LANE_OFF : LANE_OFF), offsetPt(pts[Math.round(pts.length * .8)], part.lc === 'L' ? LANE_OFF : -LANE_OFF)])}" stroke="#4a8fd6" stroke-width="2" fill="none"/>`;
  if (part.ramp) extra += `<polyline points="${P2([offsetPt(pts[Math.round(pts.length * .35)], 60), offsetPt(pts[Math.round(pts.length * .6)], 0), offsetPt(pts[Math.round(pts.length * .35)], -60)])}" stroke="#e0a64a" stroke-width="2.5" fill="none"/>`;
  if (part.special === 'pit') extra += `<polyline points="${P2(pts.map((q, k) => offsetPt(q, -(TRACK_W / 2 + 50 * Math.min(1, Math.min(k, pts.length - 1 - k) / 3)))))}" stroke="#6f7a83" stroke-width="${Math.max(2, 90 * s)}" fill="none"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="pthumb" aria-hidden="true"><polygon points="${P2(poly)}" fill="${fill}" stroke="#c9ced4" stroke-width=".8"/>${extra}</svg>`;
}
