// filename: js/ui/panels.js
// Left pane: Build (parts shelf), Trace (draw + background + fit), Generate.
// render() rebuilds the active tab; update() refreshes the live bits (counts,
// insert point, results) without stealing focus from inputs.

import { GROUPS, dirMode, partLen, radiusNo } from '../parts.js';
import { esc, len, parseLen, getUnits } from '../util.js';
import { icon, partThumb } from './icons.js';
import { planSVG } from '../view2d.js';
import { resolveLayout } from '../geometry.js';
import { createRacePanel } from './race.js';

const TABS = [
  { k: 'build', n: 'Build', i: 'box', head: ['Parts shelf', 'Snap Carrera pieces on at the orange arrow. Counts show used / owned.'] },
  { k: 'trace', n: 'Trace', i: 'pen', head: ['Trace & fit', 'Sketch the shape you want (or trace over a photo) and TrackFlow picks the pieces.'] },
  { k: 'gen', n: 'Generate', i: 'dice', head: ['Random layouts', 'Closed loops built only from what is on your shelf, sized to your table.'] },
  { k: 'race', n: 'Race', i: 'flag', head: ['Race', 'Live lap timing from your Control Unit over the Carrera AppConnect Bluetooth dongle.'] },
];

export function createPanels(app) {
  let tab = 'build';
  const racePanel = createRacePanel(app);
  const $tabs = document.getElementById('ptabs');
  const $head = document.getElementById('paneHead');
  const $body = document.getElementById('paneBody');

  function setTab(k) { tab = k; render(); $body.scrollTop = 0; }
  // GO!!! has no Control Unit link, so no Race tab
  const tabs = () => TABS.filter((t) => t.k !== 'race' || app.parts.sys?.race !== false);
  function renderTabs() {
    $tabs.innerHTML = tabs().map((t) => `<button class="ptab" role="tab" data-tab="${t.k}" aria-selected="${t.k === tab}">${icon(t.i)}${t.n}</button>`).join('');
    $tabs.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
  }

  function render() {
    if (!tabs().some((x) => x.k === tab)) tab = 'build';
    renderTabs();
    const t = TABS.find((x) => x.k === tab);
    $head.innerHTML = `<div class="kicker">${t.n}</div><h2>${t.head[0]}</h2><p>${t.head[1]}</p>`;
    if (tab === 'build') renderBuild(); else if (tab === 'trace') renderTrace(); else if (tab === 'race') racePanel.render($body); else renderGen();
    update();
  }

  // ---------------- Build ----------------
  function renderBuild() {
    const { parts } = app;
    const groups = GROUPS.map((g) => ({ g, list: [...parts.values()].filter((p) => p.group === g && p.kind !== 'border') })).filter((x) => x.list.length);
    const bm = app.store.project.borders || 'off';
    $body.innerHTML = `<div class="shelf">
      <div class="insbar" id="insBar"></div>
      ${groups.map(({ g, list }) => `<h4>${esc(g)}<span></span></h4><div class="parts">${list.map(partCard).join('')}</div>`).join('')}
      ${parts.sys?.borders === false ? '' : `<h4>Shoulders<span></span></h4>
      <div class="seg" role="group" aria-label="Shoulders">${[['off', 'None'], ['curves', 'Curves only'], ['full', 'All the way']].map(([k, n]) => `<button data-border="${k}" aria-pressed="${bm === k}">${n}</button>`).join('')}</div>
      <p class="help">Red/white curbs are counted from the layout (with end pieces) and land on the To buy list. Specials and lane changes are left bare.</p>`}
      <div class="rowbtns">
        <button class="btn" data-inv>${icon('table')}Inventory…</button>
        <button class="btn" data-reverse title="Drive the loop the other way">${icon('reverse')}Reverse</button>
        <button class="btn" data-mirror title="Mirror left/right">${icon('mirror')}Mirror</button>
        <button class="btn danger" data-clear>${icon('trash')}Clear</button>
      </div>
      <p class="help">Keys: <b>Del</b> remove · <b>F</b> flip (curve side, ramp up/down, lane-change curve order) · <b>Esc</b> add at end · <b>Ctrl+Z</b> undo. Double-click a curve to flip it.</p>
    </div>`;
    $body.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => app.insert(b.dataset.add, b.dataset.dir || null); });
    $body.querySelector('[data-inv]').onclick = () => app.openInventory();
    $body.querySelector('[data-clear]').onclick = () => app.clearLayout();
    $body.querySelector('[data-reverse]').onclick = () => app.reverse();
    $body.querySelector('[data-mirror]').onclick = () => app.mirror();
    $body.querySelectorAll('[data-border]').forEach((b) => { b.onclick = () => { app.store.set((p) => { p.borders = b.dataset.border; }); $body.querySelectorAll('[data-border]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }; });
  }
  function partCard(p) {
    const own = app.inv()[p.sku] ?? 0;
    const none = !app.store.lib.unlimited && own <= 0;
    const mode = dirMode(p);
    const adds = mode === 'turn'
      ? `<button data-add="${p.sku}" data-dir="L" title="Add turning left">↰ Left</button><button data-add="${p.sku}" data-dir="R" title="Add turning right">Right ↱</button>`
      : mode === 'ramp'
        ? `<button data-add="${p.sku}" data-dir="U" title="Add climbing">▲ Up</button><button data-add="${p.sku}" data-dir="D" title="Add descending">▼ Down</button>`
        : `<button data-add="${p.sku}" title="Add">${icon('plus')}Add</button>`;
    const sub = partSub(p);
    return `<div class="part${none ? ' none' : ''}" data-sku="${p.sku}">${partThumb(p)}<b>${esc(p.name)}</b>
      <div class="meta"><span>${esc(p.sku)} · ${esc(sub)}</span><span class="qchip" data-q="${p.sku}"></span></div>
      <div class="adds">${adds}</div></div>`;
  }

  // ---------------- Trace ----------------
  function renderTrace() {
    const pr = app.store.project;
    const bg = pr.bg;
    $body.innerHTML = `
      <div class="group"><h3>1 · Draw the shape</h3>
        <p class="help">Pick <b>Trace</b> on the plan and drag out the path you want — the centerline of the track. End near where you started for a closed loop.</p>
        <div class="rowbtns">
          <button class="btn primary" data-draw>${icon('pen')}<span data-drawlbl>Draw trace</span></button>
          <button class="btn" data-cleartrace>${icon('x')}Clear trace</button>
        </div>
        <label class="inline-chk"><input type="checkbox" data-closed ${pr.trace.closed ? 'checked' : ''}> Closed loop</label>
        <div class="help" id="traceInfo"></div>
      </div>
      <div class="group"><h3>${icon('image')}Background image <span class="sub">optional</span></h3>
        <p class="help">Load a photo or sketch of the room or a layout you like, scale it, and trace over it.</p>
        <div class="rowbtns"><button class="btn" data-loadbg>${icon('image')}${bg.data ? 'Replace image' : 'Load image…'}</button>${bg.data ? `<button class="btn danger" data-rmbg>${icon('trash')}Remove</button>` : ''}</div>
        ${bg.data ? `
        <div class="grid2">
          <div class="q"><label>Image width</label><input class="inp" data-bgw value="${esc(len(bg.w))}"></div>
          <div class="q"><label>Opacity</label><div class="range"><input type="range" min="0.1" max="1" step="0.05" value="${bg.opacity}" data-bgo></div></div>
          <div class="q"><label>Left edge at</label><input class="inp" data-bgx value="${esc(len(bg.x))}"></div>
          <div class="q"><label>Bottom edge at</label><input class="inp" data-bgy value="${esc(len(bg.y))}"></div>
        </div>
        <label class="inline-chk"><input type="checkbox" data-bgshow ${bg.show ? 'checked' : ''}> Show image</label>` : ''}
      </div>
      <div class="group"><h3>2 · Fit track to it</h3>
        <p class="help">Parts the fitter may use (inventory limits apply${app.store.lib.unlimited ? ' — unlimited planning is on' : ''}):</p>
        ${skuChecks(pr.fit.skus, 'fit')}
        <label class="inline-chk"><input type="checkbox" data-fitsp ${pr.fit.specials ? 'checked' : ''}> Then drop in ${app.parts.sys?.id === 'go' ? 'the connecting section and lane changes' : 'digital hardware'} (Generate tab settings)</label>
        <div class="rowbtns"><button class="btn primary" data-fit>${icon('check')}Fit track to trace</button></div>
        <div id="fitResult"></div>
      </div>`;
    const q = (s) => $body.querySelector(s);
    q('[data-draw]').onclick = () => app.setMode(app.mode === 'trace' ? 'select' : 'trace');
    q('[data-cleartrace]').onclick = () => app.store.set((p) => { p.trace = { pts: [], closed: false }; });
    q('[data-closed]').onchange = (e) => app.store.set((p) => { p.trace.closed = e.target.checked; });
    q('[data-loadbg]').onclick = () => app.loadBackground();
    if (bg.data) {
      q('[data-rmbg]').onclick = () => { app.store.set((p) => { p.bg.data = ''; p.bg.h = 0; }); render(); };
      const lenIn = (sel, key) => { q(sel).onchange = (e) => { const v = parseLen(e.target.value); if (!isFinite(v) || (key === 'w' && v <= 0)) { e.target.classList.add('bad'); return; } e.target.classList.remove('bad'); app.store.set((p) => { if (key === 'w') { p.bg.h = p.bg.h * v / p.bg.w; } p.bg[key] = v; }); e.target.value = len(v); }; };
      lenIn('[data-bgw]', 'w'); lenIn('[data-bgx]', 'x'); lenIn('[data-bgy]', 'y');
      q('[data-bgo]').oninput = (e) => app.store.set((p) => { p.bg.opacity = +e.target.value; }, { coalesce: true });
      q('[data-bgshow]').onchange = (e) => app.store.set((p) => { p.bg.show = e.target.checked; });
    }
    bindSkuChecks('fit');
    q('[data-fitsp]').onchange = (e) => app.store.set((p) => { p.fit.specials = e.target.checked; });
    q('[data-fit]').onclick = () => app.runFit();
  }

  function skuChecks(sel, key) {
    const lib = app.store.lib;
    const list = [...app.parts.values()].filter((p) => !p.special && p.kind !== 'border' && p.kind !== 'compound');
    return `<div class="chk" data-skus="${key}">${list.map((p) => {
      const own = lib.unlimited ? '∞' : (app.inv()[p.sku] ?? 0);
      return `<label title="${esc(p.name)}"><input type="checkbox" value="${p.sku}" ${sel.includes(p.sku) ? 'checked' : ''}> ${esc(shortName(p))}<small>${own}</small></label>`;
    }).join('')}</div>`;
  }
  function bindSkuChecks(key) {
    $body.querySelectorAll(`[data-skus="${key}"] input`).forEach((i) => {
      i.onchange = () => {
        const on = [...$body.querySelectorAll(`[data-skus="${key}"] input:checked`)].map((x) => x.value);
        app.store.set((p) => { p[key].skus = on; });
      };
    });
  }
  const partSub = (p) => p.kind === 'curve' ? `R${radiusNo(p)} · ${p.ang}°`
    : p.special === 'hairpin' ? 'R1 · 180°'
    : p.kind === 'compound' ? `R1 60° ${p.turn === 'R' ? 'right' : 'left'}`
    : p.ramp ? `${len(p.len, { short: true })} · ½ deck`
    : len(partLen(p), { short: true });
  const shortName = (p) => p.kind === 'curve' ? `${p.banked ? 'Bank ' : ''}R${radiusNo(p)} ${p.ang}°` : p.name.replace('Standard straight', 'Straight 1/1');

  // ---------------- Generate ----------------
  function renderGen() {
    const pr = app.store.project, g = pr.gen, sys = app.parts.sys;
    const folds = [['auto', 'Auto'], ['2', '2-fold'], ['3', '3-fold'], ['4', '4-fold'], ['free', 'Freeform']];
    $body.innerHTML = `
      <div class="group"><h3>${icon('table')}Table</h3>
        <div class="grid2">
          <div class="q"><label>Width</label><input class="inp" data-tw value="${esc(len(pr.table.w))}"></div>
          <div class="q"><label>Depth</label><input class="inp" data-th value="${esc(len(pr.table.h))}"></div>
        </div>
        <p class="help">${getUnits() === 'metric' ? 'Type 360 cm, 3.6 m…' : 'Type 12\', 12\'-6", 150"…'} Track may not hang off the edge.</p>
      </div>
      <div class="group"><h3>Shape</h3>
        <div class="seg" style="margin-top:10px">${folds.map(([k, n]) => `<button data-fold="${k}" aria-pressed="${String(g.fold) === k}">${n}</button>`).join('')}</div>
        <p class="help">Symmetric shapes repeat one random section 2, 3 or 4 times, so they always close dead-on. Freeform fits a random blob and keeps only loops that close within joint play.</p>
      </div>
      <div class="group"><h3>${icon('reverse')}Direction</h3>
        <div class="seg" style="margin-top:10px">${[['cw', 'Clockwise ↻'], ['ccw', 'Counter-clockwise ↺']].map(([k, n]) => `<button data-gdir="${k}" aria-pressed="${(g.direction || 'cw') === k}">${n}</button>`).join('')}</div>
        <p class="help">Which way round the cars drive on new layouts. To turn a layout you already have, use <b>Reverse</b> on the Build tab.</p>
      </div>
      <div class="group"><h3>${sys.id === 'go' ? 'Track hardware' : 'Digital hardware'}</h3>
        <label class="inline-chk"><input type="checkbox" data-cu ${g.specials.cu ? 'checked' : ''}> ${sys.cuName[0].toUpperCase() + sys.cuName.slice(1)} (${sys.cu})</label>
        <div class="grid2">
          <div class="q"><label>Lane changes</label>${numin('lc', g.specials.lc)}</div>
          ${sys.pit ? `<div class="q"><label>Pit lanes</label>${numin('pit', g.specials.pit)}</div>` : ''}
        </div>
        <p class="help">${sys.id === 'go' ? 'These swap into straight track of the same length (a standard straight is three 1/3s), so the shape never changes. A lane change curve can take a 1/90° curve\'s place.' : 'These swap into runs of standard straights, so they need straights on the shelf and in the layout.'}</p>
      </div>
      <div class="group"><h3>Parts it may use</h3>${skuChecks(g.skus, 'gen')}
        <div class="grid2">
          <div class="q"><label>Shortest lap</label><input class="inp" data-minlen value="${esc(len(g.minLength))}"></div>
          <div class="q"><label>Seed <span class="val">blank = random</span></label><input class="inp" data-seed value="${esc(g.seed)}" inputmode="numeric"></div>
        </div>
      </div>
      <div class="rowbtns"><button class="btn primary" data-gen>${icon('dice')}Generate layout</button></div>
      <div id="genResult"></div>`;
    const q = (s) => $body.querySelector(s);
    const tblIn = (sel, key) => { q(sel).onchange = (e) => { const v = parseLen(e.target.value); if (!(v > 300)) { e.target.classList.add('bad'); return; } e.target.classList.remove('bad'); app.store.set((p) => { p.table[key] = v; }); e.target.value = len(v); }; };
    tblIn('[data-tw]', 'w'); tblIn('[data-th]', 'h');
    $body.querySelectorAll('[data-gdir]').forEach((b) => { b.onclick = () => { app.store.set((p) => { p.gen.direction = b.dataset.gdir; }); renderGen(); update(); }; });
    $body.querySelectorAll('[data-fold]').forEach((b) => { b.onclick = () => { app.store.set((p) => { p.gen.fold = b.dataset.fold; }); renderGen(); update(); }; });
    q('[data-cu]').onchange = (e) => app.store.set((p) => { p.gen.specials.cu = e.target.checked; });
    bindNumin('lc', 0, 4, (v) => app.store.set((p) => { p.gen.specials.lc = v; }));
    if (sys.pit) bindNumin('pit', 0, 2, (v) => app.store.set((p) => { p.gen.specials.pit = v; }));
    bindSkuChecks('gen');
    q('[data-minlen]').onchange = (e) => { const v = parseLen(e.target.value); if (!(v >= 0)) { e.target.classList.add('bad'); return; } e.target.classList.remove('bad'); app.store.set((p) => { p.gen.minLength = v; }); e.target.value = len(v); };
    q('[data-seed]').onchange = (e) => app.store.set((p) => { p.gen.seed = e.target.value.replace(/\D/g, ''); });
    q('[data-gen]').onclick = () => app.runGenerate();
  }
  const numin = (k, v) => `<div class="numin" data-num="${k}"><button type="button" data-d="-1" aria-label="Less">−</button><input class="inp" value="${v}" inputmode="numeric"><button type="button" data-d="1" aria-label="More">+</button></div>`;
  function bindNumin(k, lo, hi, set) {
    const w = $body.querySelector(`[data-num="${k}"]`), inp = w.querySelector('input');
    const put = (v) => { v = Math.max(lo, Math.min(hi, Math.round(+v || 0))); inp.value = v; set(v); };
    w.querySelectorAll('button').forEach((b) => { b.onclick = () => put(+inp.value + +b.dataset.d); });
    inp.onchange = () => put(inp.value);
  }

  // ---------------- live bits ----------------
  function update() {
    const { model, store, parts } = app;
    const lib = store.lib;
    $body.querySelectorAll('[data-q]').forEach((c) => {
      const sku = c.dataset.q, used = model.counts[sku] || 0, own = app.inv()[sku] ?? 0;
      c.textContent = lib.unlimited ? `${used} used` : `${used}/${own}`;
      c.className = 'qchip' + (!lib.unlimited && used > own ? ' out' : !lib.unlimited && used === own && own > 0 ? ' full' : '');
    });
    const ib = document.getElementById('insBar');
    if (ib) {
      const pl = app.sel != null ? model.placed[app.sel] : null;
      ib.innerHTML = pl
        ? `${icon('cursor')}<span>Adds after <b>#${pl.i + 1} ${esc(pl.part.name)}${pl.dir ? ` ${pl.dir === 'L' ? '↰' : '↱'}` : ''}</b></span><button class="btn small ghost" data-end>Add at end</button>`
        : `${icon('cursor')}<span>Adds at the <b>open end</b> (${model.placed.length} piece${model.placed.length === 1 ? '' : 's'})</span>`;
      const e = ib.querySelector('[data-end]'); if (e) e.onclick = () => app.select(null);
    }
    const ti = document.getElementById('traceInfo');
    if (ti) {
      const t = store.project.trace;
      let L = 0; for (let i = 1; i < t.pts.length; i++) L += Math.hypot(t.pts[i][0] - t.pts[i - 1][0], t.pts[i][1] - t.pts[i - 1][1]);
      ti.textContent = t.pts.length ? `Trace: ${len(L)} long, ${t.closed ? 'closed loop' : 'open path'}.` : 'No trace yet.';
      const dl = $body.querySelector('[data-drawlbl]'); if (dl) dl.textContent = app.mode === 'trace' ? 'Drawing… (click to stop)' : 'Draw trace';
      const cb = $body.querySelector('[data-closed]'); if (cb) cb.checked = !!t.closed;
    }
    const fr = document.getElementById('fitResult');
    if (fr) fr.innerHTML = app.fitResult ? resultBox(app.fitResult) : '';
    const gr = document.getElementById('genResult');
    if (gr) {
      const r = app.genResult;
      if (!r) gr.innerHTML = '';
      else if (!r.ok) gr.innerHTML = `<div class="result bad">${esc(r.msg)}</div>`;
      else {
        gr.innerHTML = `<div class="result ok"><b>${r.fold === 'free' ? 'Freeform' : r.fold + '-fold'}</b> · ${r.pieces.length} pieces · ${len(r.length)} centerline · seed <b>${r.seed}</b>${r.notes?.length ? `<br>${r.notes.map(esc).join('<br>')}` : ''}</div>
          ${r.alts?.length > 1 ? `<div class="help" style="margin-top:10px">Other closed loops from this run — tap one to use it:</div><div class="alts">${r.alts.map((a, k) => {
            const m = resolveLayout({ start: a.start, pieces: a.pieces, table: store.project.table, system: store.project.system }, parts, app.inv(), { unlimited: true });
            const svg = planSVG({ table: store.project.table, trace: null, bg: null }, m, { W: 150, H: 90, thumb: true }).replace('<svg ', '<svg preserveAspectRatio="xMidYMid meet" ');
            return `<button class="alt" data-alt="${k}" aria-pressed="${r.picked === k}">${svg}<span>${a.pieces.length} pcs · ${len(a.length)}</span></button>`;
          }).join('')}</div>` : ''}`;
        gr.querySelectorAll('[data-alt]').forEach((b) => { b.onclick = () => app.pickAlt(+b.dataset.alt); });
      }
    }
  }
  function resultBox(r) {
    if (!r.ok) return `<div class="result bad">${esc(r.msg)}</div>`;
    const c = r.closure;
    const cl = !r.closed ? 'Open path fitted.' : c.closed ? `Loop closes (gap ${len(c.gap)}).` : c.near ? `Nearly closes — ${len(c.gap)} gap, within joint flex.` : `Loop is ${len(c.gap)} short of closing — try a 1/3 or 1/4 straight near the end, or loosen the trace.`;
    return `<div class="result ${!r.closed || c.near ? 'ok' : 'bad'}"><b>${r.pieces.length} pieces</b> · stays within ${len(r.rms)} of the trace on average (worst ${len(r.maxDev)}). ${cl}</div>`;
  }

  return { render, update, setTab, get tab() { return tab; } };
}
