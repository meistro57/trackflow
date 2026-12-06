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
//
// kind: 'straight' | 'curve'. Curves carry r (centerline radius) and ang (degrees)
// and are placed turning left or right. `special` marks digital hardware the
// layout checks look for. `pack` is the retail pack size, used by the shopping list.

export const TRACK_W = 198;
export const LANE_OFF = 50;
export const STD = 345;

export const GROUPS = ['Straights', 'Curves', 'High banked', 'Digital', 'Custom'];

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
];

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

/** Centerline length of a part, mm. */
export function partLen(p) {
  return p.kind === 'curve' ? p.r * p.ang * Math.PI / 180 : p.len;
}
