// filename: js/ui/inventory.js
// Inventory dialog: owned quantity per part, starter set, unlimited planning,
// custom parts, import/export of the shelf.

import { GROUPS, starterInventory } from '../parts.js';
import { esc, len, parseLen } from '../util.js';
import { openDialog, toast, exportBox, pickFile, confirmBox } from './dialogs.js';
import { icon, partThumb } from './icons.js';

export function openInventory(app) {
  const api = openDialog({
    title: 'Inventory — what is on your shelf',
    body: '<div id="invBody"></div>',
    foot: `<button class="btn" data-exp>${icon('down')}Export shelf</button><button class="btn" data-imp>${icon('up')}Import shelf</button><button class="btn primary" data-close2>Done</button>`,
    onClose: () => app.afterLibrary(),
  });
  const body = api.root.querySelector('#invBody');
  api.root.querySelector('[data-close2]').onclick = () => api.close();
  api.root.querySelector('[data-exp]').onclick = () => exportBox('Shelf export', 'trackflow-shelf.json', JSON.stringify({ trackflowShelf: 1, inventory: app.store.lib.inventory, custom: app.store.lib.custom }, null, 2), 'application/json');
  api.root.querySelector('[data-imp]').onclick = async () => {
    const f = await pickFile('.json,application/json'); if (!f) return;
    try {
      const j = JSON.parse(f.text);
      if (!j.inventory) throw new Error('no inventory');
      app.store.setLib((l) => { Object.assign(l.inventory, j.inventory); if (Array.isArray(j.custom)) l.custom = j.custom; });
      toast('Shelf imported'); draw();
    } catch { toast('That file is not a TrackFlow shelf export'); }
  };

  function draw() {
    const lib = app.store.lib, used = app.model.counts;
    const groups = GROUPS.map((g) => ({ g, list: [...app.parts.values()].filter((p) => p.group === g) })).filter((x) => x.list.length);
    body.innerHTML = `
      <div class="lib-tools">
        <button class="btn small" data-starter>${icon('box')}Starter set</button>
        <button class="btn small" data-zero>Set all to 0</button>
        <label class="inline-chk" style="margin:0 0 0 8px"><input type="checkbox" data-unl ${lib.unlimited ? 'checked' : ''}> Unlimited planning <span class="help" style="margin:0">(ignore what you own; the To buy list goes quiet)</span></label>
      </div>
      <div class="tbl-wrap"><table class="inv-table"><thead><tr><th></th><th>Part</th><th>Sku</th><th class="n">Pack</th><th class="n">In layout</th><th>Owned</th></tr></thead><tbody>
      ${groups.map(({ g, list }) => `<tr class="grp"><td colspan="6">${esc(g)}</td></tr>` + list.map((p) => `<tr>
        <td>${partThumb(p)}</td>
        <td><b>${esc(p.name)}</b><br><span class="help" style="margin:0">${p.kind === 'curve' ? `radius ${esc(len(p.r))} · ${p.ang}°` : p.kind === 'border' ? 'shoulder / curb' : p.kind === 'compound' ? esc(p.segs.map((g) => g.kind === 'curve' ? `R1 ${g.ang}°` : len(g.len)).join(' + ')) : esc(len(p.len))}${p.banked ? ' · banked' : ''}${p.ramp ? ' · climbs ½ deck' : ''}</span></td>
        <td><span class="tag">${esc(p.sku)}</span></td>
        <td class="n">${p.pack || 1}</td>
        <td class="n" style="${(used[p.sku] || 0) > (lib.inventory[p.sku] ?? 0) && !lib.unlimited ? 'color:var(--fail);font-weight:700' : ''}">${used[p.sku] || 0}</td>
        <td><div class="numin" data-sku="${p.sku}"><button type="button" data-d="-1" aria-label="Less">−</button><input class="inp" value="${lib.inventory[p.sku] ?? 0}" inputmode="numeric" aria-label="Owned ${esc(p.name)}"><button type="button" data-d="1" aria-label="More">+</button></div>
          ${p.custom ? `<button class="btn small ghost danger" data-rm="${esc(p.sku)}">${icon('trash')}</button>` : ''}</td>
      </tr>`).join('')).join('')}
      </tbody></table></div>
      <div class="group"><h3>${icon('plus')}Custom part</h3>
        <p class="help">Anything not in the catalog — a lane-change curve, a borrowed piece. Straights need a length; curves need a centerline radius and angle (Carrera R1 = 300 mm, each size up adds 200 mm).</p>
        <div class="formgrid">
          <div class="q"><label>Sku / label</label><input class="inp" data-csku placeholder="30362"></div>
          <div class="q"><label>Name</label><input class="inp" data-cname placeholder="Lane change curve"></div>
          <div class="q"><label>Kind</label><select class="inp" data-ckind><option value="straight">Straight</option><option value="curve">Curve</option></select></div>
          <div class="q"><label>Length (straight)</label><input class="inp" data-clen placeholder="${esc(len(345))}"></div>
          <div class="q"><label>Radius (curve)</label><input class="inp" data-cr placeholder="${esc(len(300))}"></div>
          <div class="q"><label>Angle ° (curve)</label><input class="inp" data-cang placeholder="30" inputmode="decimal"></div>
        </div>
        <div class="rowbtns"><button class="btn" data-cadd>${icon('plus')}Add part</button></div>
      </div>`;
    const q = (s) => body.querySelector(s);
    q('[data-starter]').onclick = async () => { if (await confirmBox('Replace your counts with a typical DIGITAL 132 starter set (Control Unit, double lane change, 11 straights, 10 R1 60° curves)?', { ok: 'Use starter set' })) { app.store.setLib((l) => { Object.assign(l.inventory, starterInventory()); }); draw(); } };
    q('[data-zero]').onclick = async () => { if (await confirmBox('Set every part count to 0?', { ok: 'Clear counts', danger: true })) { app.store.setLib((l) => { for (const k of Object.keys(l.inventory)) l.inventory[k] = 0; }); draw(); } };
    q('[data-unl]').onchange = (e) => { app.store.setLib((l) => { l.unlimited = e.target.checked; }); };
    body.querySelectorAll('.numin[data-sku]').forEach((w) => {
      const sku = w.dataset.sku, inp = w.querySelector('input');
      const put = (v) => { v = Math.max(0, Math.min(999, Math.round(+v || 0))); inp.value = v; app.store.setLib((l) => { l.inventory[sku] = v; }); };
      w.querySelectorAll('button').forEach((b) => { b.onclick = () => put(+inp.value + +b.dataset.d); });
      inp.onchange = () => put(inp.value);
    });
    body.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { app.store.setLib((l) => { l.custom = l.custom.filter((c) => c.sku !== b.dataset.rm); delete l.inventory[b.dataset.rm]; }); app.afterLibrary(); draw(); }; });
    q('[data-cadd]').onclick = () => {
      const sku = q('[data-csku]').value.trim(), name = q('[data-cname]').value.trim() || sku, kind = q('[data-ckind]').value;
      if (!sku) return toast('Give the part a sku or label');
      if (app.parts.has(sku)) return toast('That sku is already in the catalog');
      const c = { sku, name, kind, pack: 1 };
      if (kind === 'curve') {
        c.r = parseLen(q('[data-cr]').value || '300 mm'); c.ang = +q('[data-cang]').value || 30;
        if (!(c.r > 50) || !(c.ang > 0 && c.ang <= 180)) return toast('Curve needs a radius and an angle up to 180°');
      } else { c.len = parseLen(q('[data-clen]').value || '345 mm'); if (!(c.len > 5)) return toast('Straight needs a length'); }
      app.store.setLib((l) => { l.custom.push(c); l.inventory[sku] = 1; });
      app.afterLibrary(); draw(); toast(`Added ${name}`);
    };
  }
  draw();
  return api;
}
