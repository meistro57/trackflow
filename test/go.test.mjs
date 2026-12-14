// filename: test/go.test.mjs
// Carrera GO!!! track system (#2): catalog geometry, starter sets, separate
// shelves, the system saved on each layout, and switching systems without
// touching the other system's layout or inventory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partIndex, partLen, GO_PARTS, GO_SETS, GO_BASIC_SKUS, SYSTEMS, setInventory, findSet, starterInventory, dims } from '../js/parts.js';
import { applyPiece, chain, resolveLayout } from '../js/geometry.js';
import { applySpecials, reverseChain } from '../js/ops.js';
import { generateLayout } from '../js/generate.js';
import { newProject, defaultLib, normalizeLib, normalizeProject, inventoryFor, planSwitch } from '../js/state.js';

const go = partIndex([], 'go');
const dig = partIndex();
const near = (a, b, tol = 0.5) => Math.abs(a - b) <= tol;

test('GO!!! catalog: published geometry and its own system', () => {
  assert.equal(go.sys.id, 'go');
  assert.equal(SYSTEMS.go.trackW, 114);
  assert.equal(SYSTEMS.go.laneOff * 2, 60);
  assert.equal(go.get('61602').len, 342);
  assert.equal(go.get('61658').len, 114);
  // edge diameters R1 228/456, R2 456/684, R3 684/912 -> centerline radii
  assert.equal(go.get('61603').r, 171);
  assert.equal(go.get('61617').r, 285);
  assert.equal(go.get('61645').r, 399);
  // published slot lengths of a 1/90° curve: outer 314 mm, inner 224 mm
  const r = go.get('61603').r, lane = SYSTEMS.go.laneOff;
  assert.ok(near((r + lane) * Math.PI / 2, 314, 2.5));
  assert.ok(near((r - lane) * Math.PI / 2, 224, 3));
  // hardware is exactly whole 1/3 straights
  assert.equal(go.get('61666').len, 114);
  assert.equal(go.get('61609').len, 228);
  for (const p of GO_PARTS) assert.equal(dims(p).id, 'go');
  // the two catalogs don't leak into each other
  assert.ok(!go.has('20509') && !dig.has('61602'));
  for (const s of GO_BASIC_SKUS) assert.ok(go.has(s), s);
});

test('GO!!! four 1/90° curves make a closed circle, two straights an oval', () => {
  let p = { x: 0, y: 0, h: 0 };
  for (let k = 0; k < 4; k++) p = applyPiece(p, go.get('61603'), 'L');
  assert.ok(near(p.x, 0, 1e-6) && near(p.y, 0, 1e-6));
  const oval = [['61602'], ['61603', 'L'], ['61603', 'L'], ['61602'], ['61603', 'L'], ['61603', 'L']].map(([sku, dir]) => ({ sku, dir: dir || null }));
  const m = resolveLayout({ start: { x: 500, y: 500, h: 0 }, pieces: oval, table: { w: 3000, h: 2000 }, system: 'go' }, go, {}, { unlimited: true });
  assert.ok(m.closure.closed);
  assert.equal(m.overlaps.size, 0);
  // lanes sit ±30 mm off the centerline: 2*pi*60 apart over a full turn
  assert.ok(near(m.lanes.right - m.lanes.left, 2 * Math.PI * 60, 0.01));
  // footprint: 2 x 171 + 114 deep
  assert.ok(near(m.bbox.h, 2 * 171 + 114, 1));
});

test('starter sets: verified contents, sources, findable by name or number', () => {
  assert.ok(GO_SETS.length >= 1);
  for (const s of GO_SETS) {
    assert.ok(s.sources.length && s.sources.every((u) => /^https:\/\//.test(u)), `${s.id} cites a source`);
    for (const sku of Object.keys(s.track)) assert.ok(go.has(sku), `${s.id}: ${sku} in catalog`);
  }
  assert.equal(findSet('62491').id, '62491');
  assert.equal(findSet('20062491').id, '62491');
  assert.equal(findSet('mario').id, '62491');
  assert.equal(findSet('Extension Set 1').id, '61600');
  assert.equal(findSet('nope'), null);
  assert.equal(findSet('20061600').id, '61600');
  const inv = setInventory(findSet('62491'));
  assert.deepEqual(Object.fromEntries(Object.entries(inv).filter(([, n]) => n)), { '61602': 4, '61658': 5, '61603': 6, '61666': 1, '88107': 1 });
  assert.deepEqual(starterInventory('go'), inv);
});

test('a loaded GO!!! set builds a closed layout from only what it owns', () => {
  const inv = setInventory(findSet('62491'));
  const table = { w: 1830, h: 1220 };
  const r = generateLayout({ parts: go, inventory: inv, table, seed: 7, fold: 'auto', attempts: 1500, specials: { cu: true, lc: 0, pit: 0 }, minLength: 1500 });
  assert.ok(r.ok, r.msg);
  const m = resolveLayout({ start: r.start, pieces: r.pieces, table, system: 'go' }, go, inv);
  assert.ok(m.closure.closed);
  assert.equal(m.overlaps.size, 0);
  assert.equal(m.offTable.size, 0);
  assert.equal(m.shortages.length, 0);
  assert.equal(m.counts['61666'], 1, 'connecting section placed');
  assert.ok(r.pieces.every((p) => go.has(p.sku)), 'GO!!! parts only');
  assert.ok(!m.issues.some((i) => i.level === 'fail'));
});

test('GO!!! hardware swaps in without moving the track', () => {
  const pieces = [['61602'], ['61602'], ['61603', 'L'], ['61603', 'L'], ['61602'], ['61602'], ['61603', 'L'], ['61603', 'L']].map(([sku, dir]) => ({ sku, dir: dir || null }));
  const before = chain({ x: 0, y: 0, h: 0 }, pieces, go).end;
  const have = (s) => ({ '61602': 4, '61603': 4, '61658': 2, '61666': 1, '61609': 1 })[s] ?? 0;
  const sp = applySpecials(pieces, go, have, { cu: true, lc: 1, pit: 1 });
  assert.equal(sp.placed.cu, 1);
  assert.equal(sp.placed.lc, 1);
  assert.equal(sp.placed.pit, 0);
  assert.ok(sp.notes.some((n) => /no pit lane/i.test(n)));
  const after = chain({ x: 0, y: 0, h: 0 }, sp.pieces, go).end;
  assert.ok(near(before.x, after.x, 1e-6) && near(before.y, after.y, 1e-6) && near(before.h, after.h, 1e-9));
  const n = (sku) => sp.pieces.filter((p) => p.sku === sku).length;
  assert.equal(n('61666'), 1); assert.equal(n('61609'), 1);
  assert.ok(n('61658') <= 2, 'fillers stay within the shelf');
  // a lane change curve can take a 1/90° curve's place
  const sp2 = applySpecials(pieces, go, (s) => (s === '61655' ? 2 : 9), { cu: false, lc: 1 });
  assert.ok(sp2.placed.lc === 1);
  // reversing a GO!!! layout still closes
  const rv = reverseChain({ x: 0, y: 0, h: 0 }, sp.pieces, go);
  assert.ok(resolveLayout({ start: rv.start, pieces: rv.pieces, system: 'go' }, go, {}, { unlimited: true }).closure.closed);
});

test('a layout from the other system is flagged, not drawn with the wrong geometry', () => {
  const p = newProject('go');
  p.pieces = [{ sku: '61602', dir: null }, { sku: '20509', dir: null }];
  const m = resolveLayout(p, go, inventoryFor(defaultLib(), 'go'));
  assert.equal(m.placed.length, 1);
  assert.ok(m.issues.some((i) => i.level === 'fail' && /aren't GO!!! parts/.test(i.title)));
});

test('shelves are separate per system, and old shelves gain a GO!!! one', () => {
  const old = { version: 1, inventory: { '20509': 7 }, custom: [{ sku: 'X1', name: 'Mine', kind: 'straight', len: 200 }], unlimited: false };
  const lib = normalizeLib(old);
  assert.equal(inventoryFor(lib, 'digital')['20509'], 7);
  assert.deepEqual(inventoryFor(lib, 'go'), starterInventory('go'));
  inventoryFor(lib, 'go')['61602'] = 40;
  assert.equal(inventoryFor(lib, 'digital')['61602'], undefined);
  assert.equal(inventoryFor(lib, 'digital')['20509'], 7);
  // older custom parts (no sys) belong to DIGITAL only
  assert.ok(partIndex(lib.custom).has('X1'));
  assert.ok(!partIndex(lib.custom, 'go').has('X1'));
  assert.ok(partIndex([{ sku: 'G1', name: 'Go piece', kind: 'straight', len: 50, sys: 'go' }], 'go').has('G1'));
});

test('the system is saved with each layout; older layouts open as DIGITAL', () => {
  const g = newProject('go');
  assert.equal(g.system, 'go');
  assert.deepEqual(g.gen.skus, GO_BASIC_SKUS);
  const back = normalizeProject(JSON.parse(JSON.stringify(g)));
  assert.equal(back.system, 'go');
  // a file from before track systems: no system field
  const legacy = { name: 'Old', start: { x: 0, y: 0, h: 0 }, pieces: [{ sku: '20509', dir: null }, { sku: '20571', dir: 'L' }] };
  const before = resolveLayout({ ...legacy, pieces: legacy.pieces.map((p) => ({ ...p })) }, dig, {}, { unlimited: true });
  const n = normalizeProject(legacy);
  assert.equal(n.system, 'digital');
  const after = resolveLayout(n, partIndex([], n.system), {}, { unlimited: true });
  assert.equal(after.length, before.length);
  assert.ok(near(after.end.x, before.end.x, 1e-9) && near(after.end.y, before.end.y, 1e-9));
  assert.equal(normalizeProject({ system: 'nonsense', pieces: [] }).system, 'digital');
});

test('switching systems keeps the original layout and shelf intact (load set, build, reopen, switch back)', () => {
  const db = new Map(); // stand-in for saved layouts in browser storage
  const save = (p) => db.set(p.id, JSON.parse(JSON.stringify(p)));
  const load = (id) => (db.has(id) ? JSON.parse(JSON.stringify(db.get(id))) : null);
  const lib = defaultLib();

  // a DIGITAL layout in progress
  const d = newProject('digital');
  d.name = 'Basement loop';
  d.pieces = [{ sku: '20509', dir: null }, { sku: '20571', dir: 'L' }, { sku: '30352', dir: null }];
  const dSnap = JSON.stringify(d.pieces), digShelf = JSON.stringify(lib.inventory);

  // switch to GO!!!: the DIGITAL layout is saved, a fresh GO!!! layout starts
  const s1 = planSwitch(d, lib, 'go', load);
  assert.equal(s1.save, d); save(s1.save);
  assert.ok(s1.fresh);
  assert.equal(s1.next.system, 'go');
  lib.lastLayout = s1.lastLayout;

  // load a GO!!! set onto the GO!!! shelf and build from it
  const goInv = inventoryFor(lib, 'go');
  for (const k of Object.keys(goInv)) goInv[k] = 0;
  for (const [sku, n] of Object.entries(findSet('62491').track)) goInv[sku] += n;
  const r = generateLayout({ parts: go, inventory: goInv, table: s1.next.table, seed: 11, fold: 2, attempts: 1500, specials: s1.next.gen.specials, minLength: 1500 });
  assert.ok(r.ok, r.msg);
  const g = s1.next; g.start = r.start; g.pieces = r.pieces; g.name = 'Kart track';
  const gSnap = JSON.stringify(g.pieces);

  // switch back: GO!!! layout saved, the DIGITAL layout reopens untouched
  const s2 = planSwitch(g, lib, 'digital', load);
  save(s2.save); lib.lastLayout = s2.lastLayout;
  assert.ok(!s2.fresh);
  assert.equal(s2.next.name, 'Basement loop');
  assert.equal(s2.next.system, 'digital');
  assert.equal(JSON.stringify(s2.next.pieces), dSnap);
  assert.equal(JSON.stringify(lib.inventory), digShelf, 'DIGITAL shelf untouched by the GO!!! set');
  const dm = resolveLayout(s2.next, partIndex([], s2.next.system), inventoryFor(lib, 'digital'));
  assert.equal(dm.placed.length, 3);

  // and over to GO!!! again: the GO!!! layout reopens with its system and pieces
  const s3 = planSwitch(s2.next, lib, 'go', load);
  assert.equal(s3.next.name, 'Kart track');
  assert.equal(s3.next.system, 'go');
  assert.equal(JSON.stringify(s3.next.pieces), gSnap);
  const gm = resolveLayout(s3.next, go, goInv);
  assert.ok(gm.closure.closed);
  assert.equal(gm.shortages.length, 0);
  assert.equal(inventoryFor(lib, 'go')['61603'], 6);

  assert.equal(planSwitch(s3.next, lib, 'go', load), null, 'no-op on the same system');
});
