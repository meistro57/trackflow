// filename: js/ui/inventory.js
// Inventory dialog: owned quantity per part, starter set, unlimited planning,
// custom parts, import/export of the shelf. Each track system has its own shelf;
// the dialog edits the one for the open layout. GO!!! gets a starter-set picker.

import { GROUPS, starterInventory, GO_SETS, findSet, partLen } from '../parts.js';
import { inventoryFor } from '../state.js';
import { esc, len, parseLen } from '../util.js';
import { openDialog, toast, exportBox, pickFile, confirmBox } from './dialogs.js';
import { icon, partThumb } from './icons.js';

export function openInventory(app) {
  const sys = app.sys();
  const shelf = (l) => inventoryFor(l, sys.id);
  let picking = false;
  const api = openDialog({
    title: `Inventory — your ${sys.brand} shelf`,
    body: '<div id="invBody"></div>',
    foot: `<button class="btn" data-exp>${icon('down')}Export shelf</button><button class="btn" data-imp>${icon('up')}Import shelf</button><button class="btn primary" data-close2>Done</button>`,
    onClose: () => app.afterLibrary(),
  });
  const body = api.root.querySelector('#invBody');
  api.root.querySelector('[data-close2]').onclick = () => api.close();
  api.root.querySelector('[data-exp]').onclick = () => exportBox('Shelf export', `trackflow-shelf${sys.id === 'digital' ? '' : '-' + sys.id}.json`, JSON.stringify({ trackflowShelf: 1, system: sys.id, inventory: app.inv(), custom: app.store.lib.custom.filter((c) => (c.sys || 'digital') === sys.id) }, null, 2), 'application/json');
  api.root.querySelector('[data-imp]').onclick = async () => {
    const f = await pickFile('.json,application/json'); if (!f) return;
    try {
      const j = JSON.parse(f.text);
      if (!j.inventory) throw new Error('no inventory');
      const from = j.system || 'digital';
      if (from !== sys.id) return toast(`That shelf is for ${from === 'go' ? 'GO!!!' : 'DIGITAL'} — switch track system first`, 4000);
      const custom = Array.isArray(j.custom) ? j.custom.map((c) => ({ ...c, sys: sys.id })) : null;
      app.store.setLib((l) => {
        if (custom) l.custom = l.custom.filter((c) => (c.sys || 'digital') !== sys.id).concat(custom);
        const inv = shelf(l), known = new Set([...app.parts.keys(), ...(custom || []).map((c) => c.sku)]);
        for (const [k, v] of Object.entries(j.inventory)) if (known.has(k)) inv[k] = Math.max(0, Math.round(+v || 0));
      });
      app.afterLibrary(); toast('Shelf imported'); draw();
    } catch { toast('That file is not a TrackFlow shelf export'); }
  };

  function draw() {
    const lib = app.store.lib, used = app.model.counts, inv = app.inv();
    const groups = GROUPS.map((g) => ({ g, list: [...app.parts.values()].filter((p) => p.group === g) })).filter((x) => x.list.length);
    body.innerHTML = `
      <div class="lib-tools">
        <button class="btn small" data-starter aria-expanded="${picking}">${icon('box')}Starter set</button>
        <button class="btn small" data-zero>Set all to 0</button>
        <label class="inline-chk" style="margin:0 0 0 8px"><input type="checkbox" data-unl ${lib.unlimited ? 'checked' : ''}> Unlimited planning <span class="help" style="margin:0">(ignore what you own; the To buy list goes quiet)</span></label>
      </div>
      ${picking ? setPicker() : ''}
      <div class="tbl-wrap"><table class="inv-table"><thead><tr><th></th><th>Part</th><th>Sku</th><th class="n">Pack</th><th class="n">In layout</th><th>Owned</th></tr></thead><tbody>
      ${groups.map(({ g, list }) => `<tr class="grp"><td colspan="6">${esc(g)}</td></tr>` + list.map((p) => `<tr>
        <td>${partThumb(p)}</td>
        <td><b>${esc(p.name)}</b><br><span class="help" style="margin:0">${p.kind === 'curve' ? `radius ${esc(len(p.r))} · ${p.ang}°` : p.kind === 'border' ? 'shoulder / curb' : p.kind === 'compound' ? esc(p.segs.map((g) => g.kind === 'curve' ? `R1 ${g.ang}°` : len(g.len)).join(' + ')) : esc(len(p.len))}${p.banked ? ' · banked' : ''}${p.ramp ? ' · climbs ½ deck' : ''}</span></td>
        <td><span class="tag">${esc(p.sku)}</span></td>
        <td class="n">${p.pack || 1}</td>
        <td class="n" style="${(used[p.sku] || 0) > (inv[p.sku] ?? 0) && !lib.unlimited ? 'color:var(--fail);font-weight:700' : ''}">${used[p.sku] || 0}</td>
        <td><div class="numin" data-sku="${p.sku}"><button type="button" data-d="-1" aria-label="Less">−</button><input class="inp" value="${inv[p.sku] ?? 0}" inputmode="numeric" aria-label="Owned ${esc(p.name)}"><button type="button" data-d="1" aria-label="More">+</button></div>
          ${p.custom ? `<button class="btn small ghost danger" data-rm="${esc(p.sku)}">${icon('trash')}</button>` : ''}</td>
      </tr>`).join('')).join('')}
      </tbody></table></div>
      <div class="group"><h3>${icon('plus')}Custom part</h3>
        <p class="help">Anything not in the catalog — ${sys.id === 'go' ? 'a borrowed piece, a third-party straight' : 'a lane-change curve, a borrowed piece'}. Straights need a length; curves need a centerline radius and angle (${sys.id === 'go' ? 'GO!!! R1 = 171 mm, each size up adds 114 mm' : 'Carrera R1 = 300 mm, each size up adds 200 mm'}). It joins the ${esc(sys.short)} shelf only.</p>
        <div class="formgrid">
          <div class="q"><label>Sku / label</label><input class="inp" data-csku placeholder="${sys.id === 'go' ? '61656' : '30362'}"></div>
          <div class="q"><label>Name</label><input class="inp" data-cname placeholder="${sys.id === 'go' ? 'Straight 1/2' : 'Lane change curve'}"></div>
          <div class="q"><label>Kind</label><select class="inp" data-ckind><option value="straight">Straight</option><option value="curve">Curve</option></select></div>
          <div class="q"><label>Length (straight)</label><input class="inp" data-clen placeholder="${esc(len(sys.id === 'go' ? 342 : 345))}"></div>
          <div class="q"><label>Radius (curve)</label><input class="inp" data-cr placeholder="${esc(len(sys.id === 'go' ? 171 : 300))}"></div>
          <div class="q"><label>Angle ° (curve)</label><input class="inp" data-cang placeholder="30" inputmode="decimal"></div>
        </div>
        <div class="rowbtns"><button class="btn" data-cadd>${icon('plus')}Add part</button></div>
      </div>`;
    const q = (s) => body.querySelector(s);
    q('[data-starter]').onclick = async () => {
      if (sys.id === 'go') { picking = !picking; draw(); return; }
      if (await confirmBox('Replace your counts with a typical DIGITAL 132 starter set (Control Unit, double lane change, 11 straights, 10 R1 60° curves)?', { ok: 'Use starter set' })) { app.store.setLib((l) => { Object.assign(l.inventory, starterInventory()); }); draw(); }
    };
    if (picking) bindPicker();
    q('[data-zero]').onclick = async () => { if (await confirmBox(`Set every ${sys.short} part count to 0?`, { ok: 'Clear counts', danger: true })) { app.store.setLib((l) => { const v = shelf(l); for (const k of Object.keys(v)) v[k] = 0; }); draw(); } };
    q('[data-unl]').onchange = (e) => { app.store.setLib((l) => { l.unlimited = e.target.checked; }); };
    body.querySelectorAll('.numin[data-sku]').forEach((w) => {
      const sku = w.dataset.sku, inp = w.querySelector('input');
      const put = (v) => { v = Math.max(0, Math.min(999, Math.round(+v || 0))); inp.value = v; app.store.setLib((l) => { shelf(l)[sku] = v; }); };
      w.querySelectorAll('button').forEach((b) => { b.onclick = () => put(+inp.value + +b.dataset.d); });
      inp.onchange = () => put(inp.value);
    });
    body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { app.store.setLib((l) => { l.custom = l.custom.filter((c) => !(c.sku === b.dataset.rm && (c.sys || 'digital') === sys.id)); delete shelf(l)[b.dataset.rm]; }); app.afterLibrary(); draw(); }; });
    q('[data-cadd]').onclick = () => {
      const sku = q('[data-csku]').value.trim(), name = q('[data-cname]').value.trim() || sku, kind = q('[data-ckind]').value;
      if (!sku) return toast('Give the part a sku or label');
      if (app.parts.has(sku)) return toast('That sku is already in the catalog');
      const c = { sku, name, kind, pack: 1, sys: sys.id };
      if (kind === 'curve') {
        c.r = parseLen(q('[data-cr]').value || (sys.id === 'go' ? '171 mm' : '300 mm')); c.ang = +q('[data-cang]').value || 30;
        if (!(c.r > 50) || !(c.ang > 0 && c.ang <= 180)) return toast('Curve needs a radius and an angle up to 180°');
      } else { c.len = parseLen(q('[data-clen]').value || (sys.id === 'go' ? '342 mm' : '345 mm')); if (!(c.len > 5)) return toast('Straight needs a length'); }
      app.store.setLib((l) => { l.custom.push(c); shelf(l)[sku] = 1; });
      app.afterLibrary(); draw(); toast(`Added ${name}`);
    };
  }
  // ---------------- GO!!! starter sets ----------------
  let chosen = GO_SETS[0];
  function setPicker() {
    return `<div class="group setpick"><h3>${icon('box')}Load a boxed set</h3>
      <div class="setrow">
        <div class="q"><label for="setQ">Set name or product number</label><input class="inp" id="setQ" list="setList" value="${esc(chosen ? `${chosen.id} ${chosen.name}` : '')}" placeholder="62491 or Mario Kart" autocomplete="off">
          <datalist id="setList">${GO_SETS.map((x) => `<option value="${esc(`${x.id} ${x.name}`)}">${esc(x.kind)}</option>`).join('')}</datalist></div>
      </div>
      <div id="setPrev">${preview(chosen)}</div>
    </div>`;
  }
  function preview(set) {
    if (!set) return `<div class="setprev">No set matches. Supported so far: ${GO_SETS.map((x) => `${esc(x.id)} ${esc(x.name)}`).join(', ')}.</div>`;
    const rows = Object.entries(set.track).map(([sku, n]) => { const p = app.parts.get(sku); return `<tr><td>${p ? partThumbSafe(p) : ''}</td><td><b>${esc(p?.name || sku)}</b> <span class="tag">${esc(sku)}</span><br><span class="help" style="margin:0">${p ? esc(p.kind === 'curve' ? `radius ${len(p.r)} · ${p.ang}°` : len(partLen(p))) : ''}</span></td><td class="n">${n}</td></tr>`; }).join('');
    const extra = set.extra.map((x) => `<tr class="extra"><td></td><td>${esc(x.name)} — not in the planner yet, not added</td><td class="n">${x.n}</td></tr>`).join('');
    const total = Object.values(set.track).reduce((a, n) => a + n, 0);
    return `<div class="setprev"><h4>${esc(set.id)} ${esc(set.name)}</h4><span class="help" style="margin:0">${esc(set.kind)}${set.length ? ` · ${esc(len(set.length))} box layout` : ''} · ${total} track pieces go on the shelf</span>
      <table><tbody>${rows}${extra}</tbody></table>
      <p class="help">${esc(set.note)}</p>
      <div class="src">Contents from: ${set.sources.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\//, ''))}</a>`).join(' · ')}</div>
      <div class="rowbtns"><button class="btn primary small" data-setadd>${icon('plus')}Add to shelf</button><button class="btn small" data-setrep>Replace shelf with this set</button></div></div>`;
  }
  function bindPicker() {
    const inp = body.querySelector('#setQ'), box = body.querySelector('#setPrev');
    const bindBtns = () => {
      const add = box.querySelector('[data-setadd]'), rep = box.querySelector('[data-setrep]');
      if (add) add.onclick = () => applySet(false);
      if (rep) rep.onclick = () => applySet(true);
    };
    inp.oninput = () => { chosen = findSet(inp.value.split(' ')[0]) || findSet(inp.value); box.innerHTML = preview(chosen); bindBtns(); };
    bindBtns();
  }
  async function applySet(replace) {
    const set = chosen; if (!set) return;
    if (replace && !(await confirmBox(`Replace your GO!!! shelf with the track from ${set.id} ${set.name}?`, { ok: 'Replace shelf' }))) return;
    app.store.setLib((l) => {
      const v = shelf(l);
      if (replace) for (const k of Object.keys(v)) v[k] = 0;
      for (const [sku, n] of Object.entries(set.track)) v[sku] = Math.min(999, (v[sku] || 0) + n);
    });
    toast(`${replace ? 'Shelf is now' : 'Added'} ${set.id} ${set.name}`);
    picking = false; draw();
  }
  const partThumbSafe = (p) => { try { return partThumb(p); } catch { return ''; } };

  draw();
  return api;
}
