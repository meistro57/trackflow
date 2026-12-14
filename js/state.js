// filename: js/state.js
// Defaults, normalization and the undo/redo store. Pure apart from nothing — no DOM.
//
// project = one layout (table, start pose, piece chain, trace, background, panel settings)
// lib     = the user's shelf, shared by every layout (inventory, custom parts, prefs)

import { uid, deepClone } from './util.js';
import { PARTS, BASIC_SKUS, starterInventory } from './parts.js';

export const DEFAULT_TABLE = { w: 3658, h: 2134 }; // 12'-0" x 7'-0"

export function newProject() {
  return {
    version: 1,
    id: uid('trk'),
    name: 'New layout',
    createdAt: Date.now(), updatedAt: Date.now(),
    table: { ...DEFAULT_TABLE },
    start: { x: 900, y: 450, h: 0 },
    pieces: [],
    borders: 'off',
    trace: { pts: [], closed: false },
    bg: { data: '', x: 0, y: 0, w: 3658, h: 0, opacity: 0.5, show: true },
    fit: { skus: BASIC_SKUS.slice(), specials: false },
    gen: { fold: 'auto', direction: 'cw', skus: BASIC_SKUS.slice(), specials: { cu: true, lc: 1, pit: 0 }, minLength: 2500, seed: '' },
  };
}

export function defaultLib() {
  return { version: 1, inventory: starterInventory(), custom: [], unlimited: false, units: 'imperial', theme: 'auto', grid: true, arrows: true, race: { target: 10, scale: 32 } };
}

/** Deep-merge a saved project onto current defaults so older files keep loading. */
export function normalizeProject(p) {
  const d = newProject();
  if (!p || typeof p !== 'object') return d;
  const fill = (a, b) => { for (const k of Object.keys(a)) { if (b[k] === undefined || b[k] === null) b[k] = deepClone(a[k]); else if (a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) && typeof b[k] === 'object') fill(a[k], b[k]); } };
  fill(d, p);
  if (!Array.isArray(p.pieces)) p.pieces = [];
  p.pieces = p.pieces.filter((x) => x && x.sku).map((x) => ({ sku: String(x.sku), dir: ['L', 'R', 'U', 'D'].includes(x.dir) ? x.dir : null, ...(x.flip ? { flip: true } : {}) }));
  if (!Array.isArray(p.trace.pts)) p.trace.pts = [];
  return p;
}

export function normalizeLib(l) {
  const d = defaultLib();
  if (!l || typeof l !== 'object') return d;
  for (const k of Object.keys(d)) if (l[k] === undefined) l[k] = deepClone(d[k]);
  for (const p of PARTS) if (typeof l.inventory[p.sku] !== 'number') l.inventory[p.sku] = 0;
  if (!Array.isArray(l.custom)) l.custom = [];
  return l;
}

/** Store with JSON-snapshot undo/redo, same shape as RailFlow/StairFlow. */
export function createStore(project, lib) {
  const listeners = new Set();
  const undo = [], redo = [];
  let lastPush = 0;
  const store = {
    project, lib,
    set(fn, { coalesce = false } = {}) {
      const now = Date.now();
      if (!coalesce || now - lastPush > 600) { undo.push(JSON.stringify(store.project)); if (undo.length > 150) undo.shift(); redo.length = 0; }
      lastPush = now;
      fn(store.project); store.project.updatedAt = now;
      store.emit('project');
    },
    replace(p) { undo.length = 0; redo.length = 0; store.project = p; store.emit('load'); },
    canUndo: () => undo.length > 0, canRedo: () => redo.length > 0,
    undo() { if (!undo.length) return; redo.push(JSON.stringify(store.project)); store.project = JSON.parse(undo.pop()); lastPush = 0; store.emit('history'); },
    redo() { if (!redo.length) return; undo.push(JSON.stringify(store.project)); store.project = JSON.parse(redo.pop()); lastPush = 0; store.emit('history'); },
    setLib(fn) { fn(store.lib); store.emit('library'); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    emit(what) { for (const fn of listeners) fn(what); },
  };
  return store;
}
