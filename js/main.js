// filename: js/main.js
// App wiring: store -> resolveLayout -> plan view, panels, summary, top bar.
// Exposes the live app as window.trackflow for console poking.

import { partIndex, UNLIMITED, dirMode, sysOf, SYSTEMS, SYSTEM_IDS } from './parts.js';
import { resolveLayout, transformPose, centerStart, rad, shelfUse } from './geometry.js';
import { fitTrace } from './fit.js';
import { generateLayout } from './generate.js';
import { applySpecials, rotateChainTo, reverseChain, mirrorChain, cuIndex } from './ops.js';
import { reshapeLayout, bendPreview } from './reshape.js';
import { createStore, newProject, defaultLib, normalizeProject, normalizeLib, inventoryFor, planSwitch } from './state.js';
import { storage } from './storage.js';
import { View2D, planSVG } from './view2d.js';
import { createPanels } from './ui/panels.js';
import { createSummary } from './ui/summary.js';
import { openInventory } from './ui/inventory.js';
import { openDialog, toast, confirmBox, download, exportBox, pickFile, copyText } from './ui/dialogs.js';
import { icon } from './ui/icons.js';
import { esc, len, setUnits, debounce, uid } from './util.js';
import { VERSION } from './version.js';

// ---------------- boot ----------------
const lib = normalizeLib(storage.loadLib() || defaultLib());
setUnits(lib.units);
let first = false;
let project = storage.loadCurrent();
if (project) project = normalizeProject(project); else { project = newProject(); first = true; }

const store = createStore(project, lib);
const app = {
  store, parts: partIndex(lib.custom, project.system), model: null, sel: null, mode: 'select',
  fitResult: null, genResult: null,
};
/** Track system of the open layout, and the shelf that goes with it. */
app.sys = () => sysOf(store.project.system);
app.inv = () => inventoryFor(store.lib, store.project.system);
const reindex = () => { app.parts = partIndex(store.lib.custom, store.project.system); };
window.trackflow = app;

const view = new View2D(document.getElementById('view2d'), {
  select: (i) => app.select(i),
  flip: (i) => app.flip(i),
  moveBy: (dx, dy) => store.set((p) => { p.start = { ...p.start, x: p.start.x + dx, y: p.start.y + dy }; }, { coalesce: true }),
  moveEnd: () => {},
  trace: (pts) => app.setTrace(pts),
  bendPreview: (grab, to) => (app.model ? bendPreview(app.model.placed, grab, to, app.model.closure.near) : null),
  reshape: (grab, to) => app.reshape(grab, to),
});
const panels = createPanels(app);
const summary = createSummary(app);

// ---------------- pipeline ----------------
function recompute() {
  const { project: p, lib: l } = store;
  app.model = resolveLayout(p, app.parts, app.inv(), { unlimited: l.unlimited });
  if (app.sel != null && app.sel >= p.pieces.length) app.sel = p.pieces.length ? p.pieces.length - 1 : null;
  view.set({ model: app.model, project: p, sel: app.sel, opts: { grid: l.grid, arrows: l.arrows, labels: true } });
  summary.render();
  panels.update();
  topbar();
  selInfo();
}
let rafId = 0;
const schedule = () => { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(recompute); };
const saveCurrent = debounce(() => {
  const r = storage.saveCurrent(store.project);
  setSave(r === 'nobg' ? 'Saved (image too big to keep)' : r ? 'Autosaved' : 'Could not save');
}, 500);
store.on((what) => {
  if (what === 'library') { storage.saveLib(store.lib); reindex(); }
  else saveCurrent();
  if (what === 'load' || what === 'history') { reindex(); app.sel = null; app.fitResult = null; app.genResult = null; syncSystem(); panels.render(); }
  schedule();
});
function setSave(t) { document.getElementById('saveState').textContent = t; }

// ---------------- actions ----------------
app.select = (i) => { app.sel = i == null || isNaN(i) ? null : i; schedule(); };
app.setMode = (m) => {
  app.mode = m; view.setMode(m);
  document.querySelectorAll('#modePill [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  document.getElementById('viewHint').textContent = m === 'trace' ? 'Drag to draw the track centerline · end near the start for a loop · right-drag or two fingers to pan'
    : m === 'move' ? 'Drag anywhere to slide the whole layout · ⟲ ⟳ rotate it'
    : m === 'drag' ? 'Grab the track and pull it into a new shape · only parts on your shelf are used · drag off the track to pan' : 'Drag to pan · scroll or pinch to zoom · double-click a curve to flip it';
  if (m === 'trace' && panels.tab !== 'trace') panels.setTab('trace'); else panels.update();
};
app.insert = (sku, dir) => {
  const at = app.sel == null ? store.project.pieces.length : app.sel + 1;
  store.set((p) => { p.pieces.splice(at, 0, dir ? { sku, dir } : { sku, dir: null }); });
  app.sel = at === store.project.pieces.length - 1 ? null : at;
  const own = app.inv()[sku] ?? 0, used = store.project.pieces.filter((x) => x.sku === sku).length;
  if (!store.lib.unlimited && used > own) toast(`Over inventory: ${used} used, ${own} owned`);
};
app.remove = (i = app.sel) => {
  if (i == null) { if (!store.project.pieces.length) return; i = store.project.pieces.length - 1; }
  store.set((p) => { p.pieces.splice(i, 1); });
  app.sel = i > 0 ? i - 1 : null; schedule();
};
app.flip = (i = app.sel) => {
  if (i == null) return;
  const pc = store.project.pieces[i]; const part = app.parts.get(pc?.sku);
  if (!part) return;
  const mode = dirMode(part);
  if (!mode && !part.segs && part.special !== 'pit') return toast('Flips: curves, crossing ramps, lane-change curves, pit lane side');
  store.set((p) => {
    const x = p.pieces[i];
    if (mode === 'turn') x.dir = x.dir === 'R' ? 'L' : 'R';
    else if (mode === 'ramp') x.dir = x.dir === 'D' ? 'U' : 'D';
    else if (x.flip) delete x.flip; else x.flip = true;
  });
};
app.reshape = (grab, to) => {
  const t0 = performance.now();
  const r = reshapeLayout(store.project, app.parts, app.inv(), { grab, to, unlimited: store.lib.unlimited, skus: store.project.fit.skus });
  if (!r.ok) { view.render(); if (!r.tiny) toast(r.msg, 4500); return; }
  store.set((p) => { p.start = r.start; p.pieces = r.pieces; });
  app.sel = null;
  const ms = Math.round(performance.now() - t0);
  toast(`Reshaped: ${r.replaced.from} pieces → ${r.replaced.to} (${ms} ms)${r.notes.length ? ' · ' + r.notes.join(' ') : ''}`, r.notes.length ? 6000 : 2500);
};
app.makeStart = (i = app.sel) => {
  if (i == null || i === 0) return;
  store.set((p) => { const r = rotateChainTo(p.start, p.pieces, app.parts, i); p.start = r.start; p.pieces = r.pieces; });
  app.sel = 0; schedule();
};
app.rotate = (d) => {
  const b = app.model.bbox; if (!b) return;
  const pivot = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  store.set((p) => { p.start = transformPose(p.start, pivot, rad(d)); }, { coalesce: true });
};
app.center = () => { if (!store.project.pieces.length) return; store.set((p) => { p.start = centerStart(p.start, p.pieces, app.parts, p.table); }); };
app.reverse = () => { if (!store.project.pieces.length) return; store.set((p) => { const r = reverseChain(p.start, p.pieces, app.parts); p.start = r.start; p.pieces = r.pieces; }); app.sel = null; };
app.mirror = () => {
  if (!store.project.pieces.length) return;
  store.set((p) => { const r = mirrorChain(p.start, p.pieces, app.parts); p.pieces = r.pieces; p.start = centerStart(p.start, p.pieces, app.parts, p.table); });
};
app.clearLayout = async () => {
  if (!store.project.pieces.length) return;
  if (!(await confirmBox(`Remove all ${store.project.pieces.length} pieces? (Undo brings them back.)`, { ok: 'Clear layout', danger: true }))) return;
  store.set((p) => { p.pieces = []; }); app.sel = null;
};
app.setTrace = (pts) => {
  const a = pts[0], z = pts[pts.length - 1];
  const closed = Math.hypot(a[0] - z[0], a[1] - z[1]) < Math.max(300, 30 / view.view.s);
  store.set((p) => { p.trace = { pts: pts.map(([x, y]) => [Math.round(x), Math.round(y)]), closed }; });
  if (panels.tab !== 'trace') panels.setTab('trace');
  toast(closed ? 'Closed trace captured — hit “Fit track to trace”' : 'Open trace captured — close it near the start for a loop');
};
app.runFit = () => {
  const p = store.project;
  if (p.trace.pts.length < 4) return toast('Draw a trace first (Trace tool on the plan)');
  if (!p.fit.skus.length) return toast('Tick at least one part for the fitter');
  toast('Fitting track…', 8000);
  setTimeout(() => {
    const t0 = performance.now();
    const r = fitTrace(p.trace.pts, app.parts, app.inv(), { skus: p.fit.skus, closed: p.trace.closed, unlimited: store.lib.unlimited });
    r.ms = performance.now() - t0;
    app.fitResult = r;
    if (r.ok) {
      let pieces = r.pieces, start = r.start;
      if (p.fit.specials) {
        const have = (sku) => (store.lib.unlimited ? UNLIMITED : app.inv()[sku] ?? 0);
        pieces = applySpecials(pieces, app.parts, have, p.gen.specials).pieces;
        const ci = cuIndex(pieces, app.parts);
        if (ci > 0 && r.closure.closed) ({ start, pieces } = rotateChainTo(start, pieces, app.parts, ci));
      }
      store.set((q) => { q.start = start; q.pieces = pieces; });
      app.sel = null;
      app.setMode('select');
      toast(`Fitted ${pieces.length} pieces in ${Math.round(r.ms)} ms`);
    } else { toast('Fit failed — see the note in the Trace tab'); panels.update(); }
  }, 30);
};
app.runGenerate = () => {
  const p = store.project, g = p.gen;
  if (!g.skus.length) return toast('Tick at least one part for the generator');
  toast('Rolling layouts…', 8000);
  setTimeout(() => {
    const seed = g.seed ? +g.seed : Math.floor(Math.random() * 1e9);
    const r = generateLayout({ parts: app.parts, inventory: app.inv(), unlimited: store.lib.unlimited, table: p.table, fold: g.fold === 'auto' || g.fold === 'free' ? g.fold : +g.fold, skus: g.skus, specials: g.specials, seed, minLength: g.minLength, direction: g.direction });
    app.genResult = r;
    if (r.ok) {
      r.picked = r.alts?.findIndex((a) => a.pieces.length === r.pieces.length && a.length === r.length) ?? -1;
      store.set((q) => { q.start = r.start; q.pieces = r.pieces; });
      app.sel = null;
      view.fit();
      toast(`${r.pieces.length}-piece loop · seed ${r.seed}`);
    } else { toast('No layout this time — see the note'); panels.update(); }
  }, 30);
};
app.pickAlt = (k) => {
  const a = app.genResult?.alts?.[k]; if (!a) return;
  app.genResult.picked = k;
  store.set((q) => { q.start = a.start; q.pieces = a.pieces.map((x) => ({ ...x })); });
  app.sel = null;
};
app.openInventory = () => openInventory(app);
app.afterLibrary = () => { reindex(); panels.render(); schedule(); };
app.copyShopping = (rows) => copyText(rows.map((r) => `${r.packs} x ${r.sku} ${r.p?.name || ''} (${r.p?.pack || 1}/pack) — short ${r.short}`).join('\n'));
app.loadBackground = () => {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  i.onchange = () => {
    const f = i.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        // downscale big photos so the layout still fits in browser storage
        const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', 0.82);
        store.set((p) => { const w = p.table.w; p.bg = { ...p.bg, data, x: 0, y: 0, w, h: w * c.height / c.width, show: true }; });
        panels.render(); view.fit();
        toast('Image loaded — set its real width so it is to scale');
      };
      img.src = String(r.result);
    };
    r.readAsDataURL(f);
  };
  i.click();
};

// ---------------- track system ----------------
// A layout belongs to one system. Switching never converts pieces: the open
// layout is saved (if it has any track), and the last layout of the other
// system reopens — or a fresh one starts — with that system's own shelf.
app.switchSystem = (id) => {
  const cur = store.project;
  const plan = planSwitch(cur, store.lib, id, (k) => storage.load(k));
  if (!plan) return;
  if (plan.save) storage.save(plan.save);
  if (plan.fresh) seedStarter(plan.next);
  store.setLib((l) => { l.lastLayout = plan.lastLayout; });
  app.fitResult = null; app.genResult = null;
  if (app.mode === 'drag' || app.mode === 'trace') app.setMode('select');
  store.replace(plan.next);
  requestAnimationFrame(() => view.fit());
  const sys = sysOf(plan.to);
  toast(`${sys.brand} (${sys.scale}) — its own parts and shelf${plan.save ? `. “${cur.name}” is saved in Open…` : ''}`, 4000);
};
/** Put a closed loop from the system's shelf on a fresh layout so the board is not empty. */
function seedStarter(p) {
  const parts = partIndex(store.lib.custom, p.system), sys = sysOf(p.system);
  const r = generateLayout({ parts, inventory: inventoryFor(store.lib, p.system), table: p.table, skus: sys.basic, specials: p.gen.specials, seed: 132, fold: 2, attempts: 1500, minLength: p.gen.minLength });
  if (r.ok) { p.start = r.start; p.pieces = r.pieces; p.name = sys.id === 'go' ? 'GO!!! starter loop' : 'Starter loop'; }
}
const $sys = document.getElementById('sysPill');
$sys.innerHTML = SYSTEM_IDS.map((id) => `<button type="button" data-sys="${id}" aria-pressed="false" title="${esc(SYSTEMS[id].brand)} · ${esc(SYSTEMS[id].scale)}"><span class="l">${esc(SYSTEMS[id].label)}</span><span class="s">${esc(SYSTEMS[id].short)}</span></button>`).join('');
$sys.querySelectorAll('[data-sys]').forEach((b) => { b.onclick = () => app.switchSystem(b.dataset.sys); });
function syncSystem() {
  const sys = app.sys();
  $sys.querySelectorAll('[data-sys]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sys === sys.id)));
  document.documentElement.dataset.system = sys.id;
  document.title = `TrackFlow — ${sys.brand} layout planner`;
}

// ---------------- top bar ----------------
const $name = document.getElementById('projName');
$name.oninput = () => store.set((p) => { p.name = $name.value; }, { coalesce: true });
document.getElementById('btnUndo').onclick = () => store.undo();
document.getElementById('btnRedo').onclick = () => store.redo();
document.getElementById('btnExport').onclick = () => openExport();
document.getElementById('useChip').onclick = () => app.openInventory();
document.getElementById('lenChip').onclick = () => document.getElementById('app').classList.toggle('show-summary');
document.getElementById('loopChip').onclick = () => document.getElementById('app').classList.toggle('show-summary');
const $ver = document.getElementById('appVersion'); $ver.textContent = `v${VERSION}`; $ver.onclick = () => openChangelog();

function topbar() {
  const m = app.model, c = m.closure;
  if (document.activeElement !== $name) $name.value = store.project.name;
  document.getElementById('btnUndo').disabled = !store.canUndo();
  document.getElementById('btnRedo').disabled = !store.canRedo();
  const chip = document.getElementById('loopChip');
  const fails = m.issues.some((i) => i.level === 'fail');
  chip.className = 'codechip ' + (!m.placed.length ? '' : fails ? 'fail' : c.closed ? 'ok' : 'warn');
  document.getElementById('loopChipTxt').textContent = !m.placed.length ? 'Empty' : c.closed ? (fails ? 'Check' : 'Closed') : c.near ? 'Near' : 'Open';
  document.getElementById('tbLen').textContent = m.placed.length ? len(m.lanes.avg) : '—';
  document.getElementById('tbPcs').textContent = `${m.placed.length} pieces`;
  // shelf gauge: hidden in unlimited planning mode (there is no shelf to measure)
  const g = document.getElementById('useChip');
  g.hidden = !!store.lib.unlimited;
  if (!g.hidden) {
    const u = shelfUse(m.counts, app.inv(), app.parts);
    const pct = Math.round(u.pct);
    document.getElementById('usePct').textContent = `${pct}%`;
    document.getElementById('useArc').setAttribute('stroke-dasharray', `${Math.min(100, u.pct).toFixed(1)} 100`);
    g.className = 'gaugechip tbtn' + (u.short ? ' short' : u.owned && u.used === u.owned ? ' full' : '');
    g.title = `${u.used} of the ${u.owned} track parts on your shelf are in this layout` + (u.short ? ` · ${u.short} more needed than you own` : '');
  }
}

function selInfo() {
  const el = document.getElementById('selInfo');
  const pl = app.sel != null ? app.model.placed[app.sel] : null;
  if (!pl) { el.hidden = true; return; }
  el.hidden = false;
  const p = pl.part;
  const what = p.kind === 'curve' ? `radius ${len(p.r)} · ${p.ang}° ${pl.dir === 'L' ? 'left' : 'right'}`
    : p.ramp ? `${pl.dir === 'D' ? 'down' : 'up'} · deck ${pl.z0} → ${pl.z1}`
    : p.segs ? `${len(pl.len)} · ${pl.flip ? 'curve first' : 'straight first'}${p.turn ? '' : ` · ${pl.dir === 'L' ? 'left' : 'right'}`}`
    : len(p.len) + (pl.z0 > 0 ? ` · on deck ${pl.z0}` : '');
  el.innerHTML = `<b>#${pl.i + 1} ${esc(p.name)}</b> <span class="tag">${esc(p.sku)}</span><br><span style="color:var(--ink-3)">${esc(what)}</span>
    <div class="acts">
      ${dirMode(p) || p.segs || p.special === 'pit' ? `<button class="btn small" data-a="flip">${icon('mirror')}Flip</button>` : ''}
      ${pl.i ? `<button class="btn small" data-a="start">${icon('flag')}Make start</button>` : ''}
      <button class="btn small danger" data-a="del">${icon('trash')}Remove</button>
      <button class="btn small ghost" data-a="none">Done</button>
    </div>`;
  el.querySelector('[data-a="del"]').onclick = () => app.remove();
  el.querySelector('[data-a="none"]').onclick = () => app.select(null);
  const f = el.querySelector('[data-a="flip"]'); if (f) f.onclick = () => app.flip();
  const s = el.querySelector('[data-a="start"]'); if (s) s.onclick = () => app.makeStart();
}

// stage bar
document.querySelectorAll('#modePill [data-mode]').forEach((b) => { b.onclick = () => app.setMode(b.dataset.mode); });
document.querySelectorAll('#layPill [data-act]').forEach((b) => {
  b.onclick = () => ({ rotl: () => app.rotate(15), rotr: () => app.rotate(-15), center: () => app.center(), fit: () => view.fit() })[b.dataset.act]();
});
document.querySelectorAll('[data-show]').forEach((b) => {
  const k = b.dataset.show; b.setAttribute('aria-pressed', String(!!store.lib[k]));
  b.onclick = () => { store.setLib((l) => { l[k] = !l[k]; }); b.setAttribute('aria-pressed', String(!!store.lib[k])); };
});

// ---------------- menus ----------------
const MENUS = [
  { n: 'File', items: [
    ['New layout', () => newLayout(), 'file'], ['Open…', () => openList(), 'open'], ['Save', () => saveNamed(), 'save', 'Ctrl+S'], ['Save as copy', () => saveCopy(), 'dup'],
    '-', ['Import layout file…', () => importLayout(), 'up'], ['Export…', () => openExport(), 'down'], ['Print layout sheet', () => printSheet(), 'print'],
  ] },
  { n: 'Edit', items: [
    ['Undo', () => store.undo(), null, 'Ctrl+Z'], ['Redo', () => store.redo(), null, 'Ctrl+Y'], '-',
    ['Remove piece', () => app.remove(), 'trash', 'Del'], ['Flip curve', () => app.flip(), 'mirror', 'F'], ['Make selected the start', () => app.makeStart(), 'flag'],
    '-', ['Reverse direction', () => app.reverse(), 'reverse'], ['Mirror layout', () => app.mirror(), 'mirror'], ['Center on table', () => app.center(), 'center'],
    '-', ['Inventory…', () => app.openInventory(), 'table'], ['Clear layout', () => app.clearLayout(), 'trash'],
  ] },
  { n: 'View', items: [
    ['Zoom to fit', () => view.fit(), 'fit', 'Shift+F'], ['Zoom in', () => view.zoom(1.25), 'plus', '+'], ['Zoom out', () => view.zoom(0.8), 'minus', '−'], '-',
    { hd: 'Units' }, ['Feet & inches', () => setUnitsPref('imperial'), null, null, () => store.lib.units === 'imperial'], ['Metric', () => setUnitsPref('metric'), null, null, () => store.lib.units === 'metric'], '-',
    { hd: 'Theme' }, ['Match system', () => setTheme('auto'), null, null, () => store.lib.theme === 'auto'], ['Light', () => setTheme('light'), null, null, () => store.lib.theme === 'light'], ['Dark', () => setTheme('dark'), null, null, () => store.lib.theme === 'dark'],
  ] },
  { n: 'Help', items: [['Quick guide', () => openHelp(), 'help'], ['About the part data', () => openPartNotes(), 'box'], ["What's new", () => openChangelog(), 'file']] },
];
function buildMenus() {
  const nav = document.getElementById('menus');
  const item = (it) => {
    if (it === '-') return '<hr>';
    if (it.hd) return `<div class="hd">${esc(it.hd)}</div>`;
    const [n, , ic, kb, checked] = it;
    return `<button role="menuitem"${checked ? ` aria-checked="${checked()}"` : ''}>${ic ? icon(ic) : '<span style="width:18px"></span>'}${esc(n)}${kb ? `<kbd>${esc(kb)}</kbd>` : ''}</button>`;
  };
  const all = MENUS.map((m) => `<div class="menu"><button aria-haspopup="menu">${m.n}</button><div class="drop" role="menu">${m.items.map(item).join('')}</div></div>`).join('')
    + `<div class="menu compact"><button aria-haspopup="menu" aria-label="Menu">☰</button><div class="drop" role="menu">${MENUS.map((m) => `<div class="hd">${m.n}</div>` + m.items.filter((x) => x !== '-' && !x.hd).map(item).join('')).join('')}</div></div>`;
  nav.innerHTML = all;
  const menus = [...nav.querySelectorAll('.menu')];
  menus.forEach((mEl, mi) => {
    const btn = mEl.querySelector(':scope > button');
    btn.onclick = (e) => { e.stopPropagation(); const open = mEl.classList.contains('open'); menus.forEach((x) => x.classList.remove('open')); if (!open) { mEl.classList.add('open'); buildChecks(); } };
    const list = mi < MENUS.length ? MENUS[mi].items.filter((x) => x !== '-' && !x.hd) : MENUS.flatMap((m) => m.items.filter((x) => x !== '-' && !x.hd));
    mEl.querySelectorAll('.drop > button').forEach((b, k) => { b.onclick = () => { menus.forEach((x) => x.classList.remove('open')); list[k][1](); }; });
  });
  document.addEventListener('click', () => menus.forEach((x) => x.classList.remove('open')));
  function buildChecks() {
    menus.forEach((mEl, mi) => {
      const list = mi < MENUS.length ? MENUS[mi].items.filter((x) => x !== '-' && !x.hd) : MENUS.flatMap((m) => m.items.filter((x) => x !== '-' && !x.hd));
      mEl.querySelectorAll('.drop > button').forEach((b, k) => { if (list[k][4]) b.setAttribute('aria-checked', String(list[k][4]())); });
    });
  }
}
function setUnitsPref(u) { store.setLib((l) => { l.units = u; }); setUnits(u); panels.render(); }
function setTheme(t) { store.setLib((l) => { l.theme = t; }); applyTheme(); }
function applyTheme() { const t = store.lib.theme; if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }

// ---------------- files ----------------
async function newLayout() {
  if (store.project.pieces.length && !(await confirmBox('Start a new layout? The current one stays in Open… if you saved it.', { ok: 'New layout' }))) return;
  const p = newProject(store.project.system); p.table = { ...store.project.table };
  app.fitResult = null; app.genResult = null;
  store.replace(p); view.fit();
}
function saveNamed() { const r = storage.save(store.project); setSave(r ? `Saved ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : 'Save failed'); toast(r ? `Saved “${store.project.name}”` : 'Browser storage is full'); }
function saveCopy() { const p = JSON.parse(JSON.stringify(store.project)); p.id = uid('trk'); p.name = `${p.name} (copy)`; store.replace(p); saveNamed(); }
function openList() {
  const list = storage.list();
  const api = openDialog({
    title: 'Open layout', narrow: true,
    body: list.length ? `<div class="projlist">${list.map((r) => `<div class="projrow"><div><b>${esc(r.name)}</b><span>${esc(sysOf(r.system).short)} · ${r.pieces} pieces · ${new Date(r.updatedAt).toLocaleString()}</span></div><button class="btn small" data-open="${r.id}">Open</button><button class="btn small ghost danger" data-del="${r.id}" aria-label="Delete">${icon('trash')}</button></div>`).join('')}</div>`
      : '<div class="empty">Nothing saved yet. File › Save keeps a layout here (in this browser).</div>',
  });
  api.root.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { const p = storage.load(b.dataset.open); if (!p) return toast('Could not read that layout'); store.replace(normalizeProject(p)); api.close(); view.fit(); }; });
  api.root.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (await confirmBox('Delete this saved layout?', { ok: 'Delete', danger: true })) { storage.remove(b.dataset.del); openList(); } }; });
}
async function importLayout() {
  const f = await pickFile('.json,application/json'); if (!f) return;
  try {
    const j = JSON.parse(f.text);
    const p = j.trackflow ? j.layout : j;
    if (!p || !Array.isArray(p.pieces)) throw new Error('bad');
    const n = normalizeProject(p); n.id = uid('trk');
    store.replace(n); view.fit(); toast(`Imported “${n.name}”`);
  } catch { toast('That file is not a TrackFlow layout'); }
}
const slug = () => (store.project.name || 'layout').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'layout';
function partsCSV() {
  const rows = [['sku', 'name', 'used', 'owned', 'short', 'pack']];
  for (const [sku, n] of Object.entries(app.model.counts)) { const p = app.parts.get(sku); const have = app.inv()[sku] ?? 0; rows.push([sku, p?.name || '', n, have, Math.max(0, n - have), p?.pack || 1]); }
  return rows.map((r) => r.map((v) => /[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(',')).join('\n');
}
function layoutSVG() { return planSVG(store.project, app.model, { W: 1600, H: 1000, title: `${store.project.name} — ${len(app.model.lanes.avg)} lap · ${app.model.placed.length} pieces` }); }
function openExport() {
  const api = openDialog({
    title: 'Export', narrow: true,
    body: `<div class="projlist">
      <div class="projrow"><div><b>Layout picture (SVG)</b><span>Crisp at any size — open in a browser or Inkscape</span></div><button class="btn small" data-x="svg">${icon('down')}SVG</button><span></span></div>
      <div class="projrow"><div><b>Layout picture (PNG)</b><span>For texting or forum posts</span></div><button class="btn small" data-x="png">${icon('down')}PNG</button><span></span></div>
      <div class="projrow"><div><b>Parts list (CSV)</b><span>Used, owned and short per sku</span></div><button class="btn small" data-x="csv">${icon('down')}CSV</button><span></span></div>
      <div class="projrow"><div><b>Layout file (JSON)</b><span>Re-open with File › Import layout file</span></div><button class="btn small" data-x="json">${icon('down')}JSON</button><span></span></div>
      <div class="projrow"><div><b>Print sheet</b><span>Plan + parts list on one page</span></div><button class="btn small" data-x="print">${icon('print')}Print</button><span></span></div>
    </div>`,
  });
  const act = {
    svg: () => download(`${slug()}.svg`, layoutSVG(), 'image/svg+xml'),
    png: () => toPNG(layoutSVG(), `${slug()}.png`),
    csv: () => exportBox('Parts list', `${slug()}-parts.csv`, partsCSV(), 'text/csv'),
    json: () => exportBox('Layout file', `${slug()}.trackflow.json`, JSON.stringify({ trackflow: VERSION, layout: store.project }, null, 2), 'application/json'),
    print: () => { api.close(); printSheet(); },
  };
  api.root.querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => act[b.dataset.x](); });
}
function toPNG(svg, name) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas'); c.width = img.width * 1.5; c.height = img.height * 1.5;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob((b) => { if (b) download(name, b); else toast('PNG export blocked here — try SVG'); }, 'image/png');
  };
  img.onerror = () => toast('PNG export blocked here — try SVG');
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function printSheet() {
  const m = app.model;
  const rows = Object.entries(m.counts).map(([sku, n]) => { const p = app.parts.get(sku); return `<tr><td>${esc(sku)}</td><td>${esc(p?.name || '')}</td><td class="n">${n}</td></tr>`; }).join('');
  document.getElementById('printRoot').innerHTML = `<div class="sheet"><h1>${esc(store.project.name)}</h1>
    <p>Lap ${esc(len(m.lanes.avg))} (left ${esc(len(m.lanes.left))}, right ${esc(len(m.lanes.right))}) · footprint ${m.bbox ? `${esc(len(m.bbox.w))} × ${esc(len(m.bbox.h))}` : '—'} · table ${esc(len(store.project.table.w))} × ${esc(len(store.project.table.h))} · ${m.placed.length} pieces</p>
    ${planSVG(store.project, m, { W: 1200, H: 760 })}
    <h3>Parts</h3><table><thead><tr><th>Sku</th><th>Part</th><th class="n">Qty</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="foot">TrackFlow v${VERSION} · ${esc(app.sys().brand)} ${esc(app.sys().scale)} · plan to scale; check joints on the table.</div></div>`;
  setTimeout(() => window.print(), 50);
}

// ---------------- help ----------------
function openHelp() {
  openDialog({
    title: 'Quick guide', body: `<div class="md">
    <h2>Build by hand</h2><p>Click parts on the <b>Build</b> tab. Each one snaps onto the orange arrow — the open end, or right after the selected piece. Curves add turning left (↰) or right (↱); double-click a curve or press <code>F</code> to flip it. The red dashed line shows how far the loop is from closing.</p>
    <h2>Trace</h2><p>Pick <b>Trace</b> above the plan and drag the centerline you want. Finish near the start for a loop. Optional: load a photo or sketch, set its real width, and trace over it. Then <b>Fit track to trace</b> — TrackFlow searches piece-by-piece for the chain that hugs your line, then tries to swap the last few pieces so the loop shuts.</p>
    <h2>Generate</h2><p>Set the table size, pick a shape, and roll. Symmetric shapes always close exactly. Everything respects your inventory unless <i>Unlimited planning</i> is on in Inventory.</p>
    <h2>Track system</h2><p>The switch at the top left picks <b>DIGITAL / EVOLUTION</b> (1:32) or <b>GO!!!</b> (1:43). Each system has its own parts, shelf and layouts; switching saves the open layout and brings back the last one you had in the other system. In GO!!! mode, Inventory › Starter set loads the track from a boxed set.</p>
    <h2>Race</h2><p>With the Carrera AppConnect dongle plugged into your Control Unit, open TrackFlow in Chrome or Edge, go to the <b>Race</b> tab and Connect. You get live laps, best laps, gaps and fuel, and can press Start, Pace car and Reset from the app. No dongle handy? Try the Simulator.</p>
    <h2>Keys</h2><ul><li><code>Del</code> remove selected · <code>F</code> flip · <code>Esc</code> back to adding at the end</li><li><code>V</code> select · <code>M</code> move · <code>T</code> trace · <code>Shift+F</code> zoom to fit</li><li><code>Ctrl+Z</code> / <code>Ctrl+Y</code> undo / redo · <code>Ctrl+S</code> save</li></ul>
    <h2>Saving</h2><p>Everything lives in this browser (GitHub Pages has no server). Use Export › Layout file to move a layout between machines, and Inventory › Export shelf for your parts counts.</p></div>`,
  });
}
function openPartNotes() {
  openDialog({
    title: 'About the part data', body: `<div class="md">
    <h2>DIGITAL / EVOLUTION (1:32 / 1:24)</h2>
    <p>Geometry is from Carrera's published figures for the 1:24 / 1:32 track system (DIGITAL 132, DIGITAL 124 and EVOLUTION share it):</p>
    <ul><li>Track width ${esc(len(198))}; lanes ${esc(len(100))} apart.</li>
    <li>Standard straight ${esc(len(345))}; 1/3 = ${esc(len(115))}; 1/4 = ${esc(len(86.25))}.</li>
    <li>Curve centerline radii: R1 ${esc(len(300))}, R2 ${esc(len(500))}, R3 ${esc(len(700))}, R4 ${esc(len(900))}. 1/30 and 1/60 are R1; 2/30, 3/30 and 4/15 step outward.</li>
    <li>Lane changes (30343, 30345) and the double lane change (30347) are two track parts, ${esc(len(690))}. The pit lane (30356) replaces three straights, ${esc(len(1035))}.</li>
    <li>Lane-change curves (30362–30365) are a standard straight plus an R1 60° curve, the same footprint as a 20509 + 20571. TrackFlow lays them straight-first; <b>Flip</b> puts the curve first.</li>
    <li>Hairpin (20613): 3/4 straight, three R1 60° bends, 3/4 straight; lanes pinch together at the apex. Digital chicane (30373) is ${esc(len(1035))} and the narrow section (20516) ${esc(len(690))}, both drawn as straights with squeezed lanes.</li>
    <li>Crossing (20587): four ramp pieces. Each one climbs or drops half a deck, so two up and two down make a hump another track can pass under. Track between ramps rides a deck up; supports are not counted.</li>
    <li>Shoulders: pick None / Curves only / All the way on the Build tab. Counts follow the curve or straight under them, plus end pieces (20598) wherever a run of curbs stops.</li>
    <li>High-banked curves share the flat curves' footprint; TrackFlow draws them in plan only.</li></ul>
    <p>Not modelled yet: the four-part chicanes 30350/30351, the pit-lane extension 30341, and bridge supports. Add anything else as a <b>custom part</b> in Inventory. Retail pack sizes drive the To buy list — check them against your dealer.</p>
    <h2>Carrera GO!!! (1:43)</h2>
    <p>GO!!!, GO!!! Plus and DIGITAL 143 share one track. Figures from go143.de and gokarli.de, which agree with each other:</p>
    <ul><li>Track width ${esc(len(114))}; lanes ${esc(len(60))} apart.</li>
    <li>Standard straight (61602) ${esc(len(342))}; 1/2 (61656) ${esc(len(171))}; 1/3 (61658) ${esc(len(114))}; compensation straight ${esc(len(100))}.</li>
    <li>Curve centerline radii: R1 ${esc(len(171))} (1/90° 61603, 1/45° 61611), R2 ${esc(len(285))} (2/45° 61617), R3 ${esc(len(399))} (3/45° 61645). Banked 1/45° and 2/45° follow R1 and R2.</li>
    <li>Connecting section (61666) and mechanical lap counter (88107) are 1/3 straights. Lane change (61609) and narrow section (61610) are ${esc(len(228))}, two 1/3s. The lane change curve (61655) has a 1/90° curve's footprint.</li>
    <li>Not in the planner yet: loops (61613), flyovers, the crossing (61616) and the 61647 chicane — there is no published plan geometry for them. The set picker lists them separately.</li>
    <li>Starter-set contents come from retailer listings of the box, linked in Inventory › Starter set.</li></ul>
    <p>Joint play: TrackFlow treats a loop as closed within ${esc(len(10))} and 2°, and “nearly closed” within ${esc(len(30))} and 4°. Real track flexes a little; tighter is better.</p></div>`,
  });
}
async function openChangelog() {
  const api = openDialog({ title: `TrackFlow v${VERSION}`, body: '<div class="md">Loading…</div>' });
  try {
    const t = await (await fetch('CHANGELOG.md', { cache: 'no-cache' })).text();
    const html = esc(t).split('\n').map((l) => l.startsWith('## ') ? `<h2>${l.slice(3)}</h2>` : l.startsWith('### ') ? `<h3>${l.slice(4)}</h3>` : l.startsWith('# ') ? `<h1>${l.slice(2)}</h1>` : l.startsWith('- ') ? `<li>${l.slice(2)}</li>` : l.trim() ? `<p>${l}</p>` : '').join('').replace(/`([^`]+)`/g, '<code>$1</code>');
    api.setBody(`<div class="md">${html}</div>`);
  } catch { api.setBody('<div class="md">Could not load the changelog.</div>'); }
}

// ---------------- keys ----------------
document.addEventListener('keydown', (e) => {
  const t = e.target; if (t.closest && t.closest('input, textarea, select, dialog')) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); store.undo(); }
  else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); store.redo(); }
  else if (mod && k === 's') { e.preventDefault(); saveNamed(); }
  else if (mod) return;
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); app.remove(); }
  else if (k === 'f' && e.shiftKey) view.fit();
  else if (k === 'f') app.flip();
  else if (k === 'escape') { app.select(null); if (app.mode !== 'select') app.setMode('select'); }
  else if (k === 'v') app.setMode('select');
  else if (k === 'm') app.setMode('move');
  else if (k === 'd') app.setMode('drag');
  else if (k === 't') app.setMode('trace');
  else if (k === '+' || k === '=') view.zoom(1.25);
  else if (k === '-') view.zoom(0.8);
});

// ---------------- start ----------------
applyTheme();
buildMenus();
if (first) seedStarter(store.project);
syncSystem();
recompute();
panels.render();
requestAnimationFrame(() => view.fit());
setSave(first ? 'Not saved' : 'Restored');
