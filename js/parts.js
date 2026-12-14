// filename: js/parts.js
// Carrera DIGITAL 132 / 124 / EVOLUTION track catalog. All lengths in millimetres
// (Carrera's native unit); the UI converts to feet-inches for display.
//
// Geometry basis (Carrera published figures):
//   track width 198 mm, lanes 100 mm apart (±50 mm off the centerline)
//   standard straight 345 mm; 1/3 = 115 mm; 1/4 = 86.25 mm
//   curve radii to the track centerline: R1 300, R2 500, R3 700, R4 900
//   (R1 inside edge 200 / outside 400, each radius steps 200 mm outward)
//   lane changes and the double lane change are 2 track parts = 690 mm
//   pit lane 30356 = 1035 mm (replaces 3 standard straights)
//   lane-change curves 30362-30365 = 2 track parts: one standard straight + one
//     R1 60° curve (Carrera: "replaces one 20509 and one 20571")
//   hairpin 20613 = 3/4 straight + three R1 60° bends + 3/4 straight; lanes
//     converge at the apex
//   digital chicane 30373 = 3 parts, 1035 mm; narrow section 20516 = 2 parts, 690 mm
//   crossing 20587 = four 345 mm incline/decline straights + supports (a bridge
//     hump); TrackFlow models each as a ramp that climbs or drops half a deck
//
// Compound parts carry `segs` (straight / curve segments in driving order).
// `turn` fixes a compound's direction (lane-change curves come left- or
// right-handed); without it the placement picks left or right like a curve.
// kind 'border' parts are shoulders/curbs: counted, never placed.
//
// kind: 'straight' | 'curve'. Curves carry r (centerline radius) and ang (degrees)
// and are placed turning left or right. `special` marks digital hardware the
// layout checks look for. `pack` is the retail pack size, used by the shopping list.

export const TRACK_W = 198;
export const LANE_OFF = 50;
export const STD = 345;

const LCC = [{ kind: 'straight', len: 345 }, { kind: 'curve', r: 300, ang: 60 }];
const HAIRPIN = [{ kind: 'straight', len: 258.75 }, { kind: 'curve', r: 300, ang: 180 }, { kind: 'straight', len: 258.75 }];

export const GROUPS = ['Straights', 'Curves', 'High banked', 'Digital', 'Specials', 'Bridges', 'Borders', 'Custom'];

export const PARTS = [
  { sku: '20509', name: 'Standard straight', kind: 'straight', len: 345, pack: 4, group: 'Straights' },
  { sku: '20611', name: 'Straight 1/3', kind: 'straight', len: 115, pack: 2, group: 'Straights' },
  { sku: '20612', name: 'Straight 1/4', kind: 'straight', len: 86.25, pack: 2, group: 'Straights' },

  { sku: '20577', name: 'Curve 1/30°', kind: 'curve', r: 300, ang: 30, pack: 6, group: 'Curves' },
  { sku: '20571', name: 'Curve 1/60°', kind: 'curve', r: 300, ang: 60, pack: 3, group: 'Curves' },
  { sku: '20572', name: 'Curve 2/30°', kind: 'curve', r: 500, ang: 30, pack: 6, group: 'Curves' },
  { sku: '20573', name: 'Curve 3/30°', kind: 'curve', r: 700, ang: 30, pack: 6, group: 'Curves' },
  { sku: '20578', name: 'Curve 4/15°', kind: 'curve', r: 900, ang: 15, pack: 12, group: 'Curves' },

  { sku: '20574', name: 'Banked curve 1/30°', kind: 'curve', r: 300, ang: 30, pack: 6, group: 'High banked', banked: true },
  { sku: '20575', name: 'Banked curve 2/30°', kind: 'curve', r: 500, ang: 30, pack: 6, group: 'High banked', banked: true },
  { sku: '20576', name: 'Banked curve 3/30°', kind: 'curve', r: 700, ang: 30, pack: 6, group: 'High banked', banked: true },
  { sku: '20579', name: 'Banked curve 4/15°', kind: 'curve', r: 900, ang: 15, pack: 12, group: 'High banked', banked: true },

  { sku: '30352', name: 'Control Unit straight', kind: 'straight', len: 345, pack: 1, group: 'Digital', special: 'cu' },
  { sku: '30343', name: 'Lane change left', kind: 'straight', len: 690, pack: 1, group: 'Digital', special: 'lc', lc: 'L' },
  { sku: '30345', name: 'Lane change right', kind: 'straight', len: 690, pack: 1, group: 'Digital', special: 'lc', lc: 'R' },
  { sku: '30347', name: 'Double lane change', kind: 'straight', len: 690, pack: 1, group: 'Digital', special: 'lc', lc: 'X' },
  { sku: '30356', name: 'Pit lane', kind: 'straight', len: 1035, pack: 1, group: 'Digital', special: 'pit' },
  { sku: '20517', name: 'Lane change (analog/digital)', kind: 'straight', len: 345, pack: 2, group: 'Digital', special: 'lc', lc: 'X' },
  { sku: '30362', name: 'Lane change curve left, in→out', kind: 'compound', segs: LCC, turn: 'L', pack: 1, group: 'Digital', special: 'lc', lc: 'IO' },
  { sku: '30363', name: 'Lane change curve left, out→in', kind: 'compound', segs: LCC, turn: 'L', pack: 1, group: 'Digital', special: 'lc', lc: 'OI' },
  { sku: '30364', name: 'Lane change curve right, in→out', kind: 'compound', segs: LCC, turn: 'R', pack: 1, group: 'Digital', special: 'lc', lc: 'IO' },
  { sku: '30365', name: 'Lane change curve right, out→in', kind: 'compound', segs: LCC, turn: 'R', pack: 1, group: 'Digital', special: 'lc', lc: 'OI' },

  { sku: '20613', name: 'Hairpin curve', kind: 'compound', segs: HAIRPIN, pack: 1, group: 'Specials', special: 'hairpin' },
  { sku: '30373', name: 'Digital chicane', kind: 'straight', len: 1035, pack: 1, group: 'Specials', special: 'chicane' },
  { sku: '20516', name: 'Narrow section', kind: 'straight', len: 690, pack: 1, group: 'Specials', special: 'chicane' },

  { sku: '20587', name: 'Crossing ramp', kind: 'straight', len: 345, pack: 4, group: 'Bridges', special: 'ramp', ramp: true },

  // borders / shoulders (counted from the layout, not placed)
  { sku: '20560', name: 'Shoulder, standard straight', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20588', name: 'Shoulder, 1/3 straight', kind: 'border', pack: 4, group: 'Borders' },
  { sku: '20589', name: 'Shoulder, 1/4 straight', kind: 'border', pack: 4, group: 'Borders' },
  { sku: '20567', name: 'Outside shoulder, curve 1/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20561', name: 'Outside shoulder, curve 1/60°', kind: 'border', pack: 3, group: 'Borders' },
  { sku: '20562', name: 'Outside shoulder, curve 2/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20563', name: 'Outside shoulder, curve 3/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20568', name: 'Outside shoulder, curve 4/15°', kind: 'border', pack: 12, group: 'Borders' },
  { sku: '20565', name: 'Outside shoulder, banked 2/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20590', name: 'Inside shoulder, curve 1/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20551', name: 'Inside shoulder, curve 1/60°', kind: 'border', pack: 3, group: 'Borders' },
  { sku: '20591', name: 'Inside shoulder, curve 2/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20592', name: 'Inside shoulder, curve 3/30°', kind: 'border', pack: 6, group: 'Borders' },
  { sku: '20593', name: 'Inside shoulder, curve 4/15°', kind: 'border', pack: 12, group: 'Borders' },
  { sku: '20598', name: 'Shoulder end pieces', kind: 'border', pack: 4, group: 'Borders' },
];

/** Which shoulder goes with which track part: [outside, inside] for curves, [both sides] for straights. */
export const BORDER_MAP = {
  '20509': { side: '20560' }, '30352': { side: '20560' }, '20611': { side: '20588' }, '20612': { side: '20589' },
  '20577': { out: '20567', in: '20590' }, '20571': { out: '20561', in: '20551' }, '20572': { out: '20562', in: '20591' },
  '20573': { out: '20563', in: '20592' }, '20578': { out: '20568', in: '20593' }, '20575': { out: '20565' },
};
// Shoulder geometry. Carrera's shoulders are about 99 mm wide: a grey run-off
// with a red/white kerb along the track edge. End pieces (20598) ramp the
// shoulder down to nothing at each end of a run.
export const BORDER_W = 99;   // shoulder width beyond the track edge, mm
export const KERB_W = 22;     // red/white kerb band along the track edge, mm
export const KERB_STEP = 38;  // length of one red or white kerb block, mm
export const BORDER_END = 115; // length an end piece takes to taper the shoulder to zero, mm

/** Plain-curve skus the fitter and generator use by default (banked + specials are opt-in). */
export const BASIC_SKUS = ['20509', '20611', '20612', '20577', '20571', '20572', '20573', '20578'];

/** A typical DIGITAL 132 starter set: Control Unit, double lane change, 11 straights, 10 R1 60° curves. */
export function starterInventory() {
  const inv = Object.fromEntries(PARTS.map((p) => [p.sku, 0]));
  Object.assign(inv, { '20509': 11, '20611': 2, '20612': 2, '20571': 10, '30352': 1, '30347': 1 });
  return inv;
}

/** Everything a planner could want — used for "unlimited" planning mode. */
export const UNLIMITED = 999;

/** Merge catalog + user custom parts into one lookup. */
export function partIndex(custom = []) {
  const map = new Map();
  for (const p of PARTS) map.set(p.sku, p);
  for (const c of custom) {
    if (!c || !c.sku || map.has(c.sku)) continue;
    const p = { ...c, group: 'Custom', pack: c.pack || 1, custom: true };
    if (p.kind === 'curve') { p.r = +p.r || 300; p.ang = +p.ang || 30; } else { p.kind = 'straight'; p.len = +p.len || 345; }
    map.set(p.sku, p);
  }
  return map;
}

/** Segment length, mm. */
export const segLen = (s) => (s.kind === 'curve' ? s.r * s.ang * Math.PI / 180 : s.len);

/** Centerline length of a part, mm. */
export function partLen(p) {
  if (p.segs) return p.segs.reduce((a, s) => a + segLen(s), 0);
  return p.kind === 'curve' ? p.r * p.ang * Math.PI / 180 : p.len || 0;
}

/** How a placement of this part is oriented: 'turn' (L/R), 'ramp' (U/D) or null. */
export function dirMode(p) {
  if (p.ramp) return 'ramp';
  if (p.kind === 'curve' || (p.kind === 'compound' && !p.turn)) return 'turn';
  return null;
}

/** Net turn in degrees for a placement (positive = left). */
export function turnDeg(p, dir) {
  const segs = p.segs || (p.kind === 'curve' ? [{ kind: 'curve', ang: p.ang }] : []);
  const t = segs.reduce((a, s) => a + (s.kind === 'curve' ? s.ang : 0), 0);
  const d = p.turn || (dir === 'R' ? 'R' : 'L');
  return d === 'R' ? -t : t;
}

/** Placeable on the track (borders are only counted). */
export const placeable = (p) => p.kind !== 'border';
