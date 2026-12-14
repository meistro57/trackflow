// filename: js/ui/summary.js
// Right pane: lap length, lanes, footprint, checks, parts used, shopping list.

import { esc, len } from '../util.js';
import { icon } from './icons.js';

export function createSummary(app) {
  const el = document.getElementById('summary');
  let tab = 'checks';

  function shopping() {
    const { model, parts, store } = app;
    const inv = store.lib.inventory;
    return Object.entries(model.counts).map(([sku, need]) => {
      const p = parts.get(sku); const have = inv[sku] ?? 0;
      const short = Math.max(0, need - have);
      return { sku, p, need, have, short, packs: short ? Math.ceil(short / (p?.pack || 1)) : 0 };
    }).filter((r) => r.short > 0);
  }

  function render() {
    const { model, store, parts } = app;
    const pr = store.project, lib = store.lib;
    const c = model.closure;
    const status = !model.placed.length ? 'Empty' : c.closed ? 'Closed loop' : c.near ? 'Nearly closed' : 'Open';
    const b = model.bbox;
    const use = b && pr.table.w ? Math.round((b.w * b.h) / (pr.table.w * pr.table.h) * 100) : 0;
    const fails = model.issues.filter((i) => i.level === 'fail').length;
    const shop = shopping();
    const rows = Object.entries(model.counts).sort((a, b2) => a[0].localeCompare(b2[0]));
    el.innerHTML = `
      <div class="sum-top">
        <div class="lbl">Lap length (average lane)</div>
        <div class="total">${model.placed.length ? esc(len(model.lanes.avg)) : '—'}</div>
        <div class="sub">${esc(status)} · ${model.placed.length} pieces</div>
        <div class="lanes">
          <div class="lane"><span><i style="background:#e0592a"></i>Left lane</span><b>${esc(len(model.lanes.left))}</b></div>
          <div class="lane"><span><i style="background:#4a8fd6"></i>Right lane</span><b>${esc(len(model.lanes.right))}</b></div>
        </div>
        <div class="kpis">
          <div class="kpi"><b>${b ? esc(len(b.w)) : '—'}</b><span>Footprint W</span></div>
          <div class="kpi"><b>${b ? esc(len(b.h)) : '—'}</b><span>Footprint D</span></div>
          <div class="kpi"><b>${use}%</b><span>Table used</span></div>
        </div>
      </div>
      <div class="tabs" role="tablist">
        <button data-t="checks" aria-selected="${tab === 'checks'}">Checks${fails ? `<span class="cnt">${fails}</span>` : ''}</button>
        <button data-t="parts" aria-selected="${tab === 'parts'}">Parts</button>
        <button data-t="shop" aria-selected="${tab === 'shop'}">To buy${shop.length && !lib.unlimited ? `<span class="cnt">${shop.length}</span>` : ''}</button>
      </div>
      <div class="sum-body">${tab === 'checks' ? checks(model) : tab === 'parts' ? partsTable(rows, parts, lib) : shopTable(shop, lib)}</div>`;
    el.querySelectorAll('[data-t]').forEach((x) => { x.onclick = () => { tab = x.dataset.t; render(); }; });
    const inv = el.querySelector('[data-inv]'); if (inv) inv.onclick = () => app.openInventory();
    const cp = el.querySelector('[data-copyshop]'); if (cp) cp.onclick = () => app.copyShopping(shop);
  }

  const ic = { ok: '✓', warn: '!', fail: '×', info: 'i' };
  const checks = (m) => `<ul class="checks">${m.issues.map((i) => `<li class="${i.level}"><span class="ic">${ic[i.level]}</span><div><b>${esc(i.title)}</b><span>${esc(i.detail)}</span></div></li>`).join('')}</ul>`;

  function partsTable(rows, parts, lib) {
    if (!rows.length) return '<div class="empty">No pieces yet.</div>';
    return `<table><thead><tr><th>Part</th><th class="n">Used</th><th class="n">${lib.unlimited ? '' : 'Owned'}</th></tr></thead><tbody>${rows.map(([sku, n]) => {
      const p = parts.get(sku); const have = lib.inventory[sku] ?? 0;
      const hands = sku === '20598' && model.borders?.endHands ? ` <span class="tag">${model.borders.endHands.left} left · ${model.borders.endHands.right} right</span>` : '';
      return `<tr><td><b>${esc(p?.name || sku)}</b><br><span class="tag">${esc(sku)}</span>${hands}</td><td class="n">${n}</td><td class="n" style="${!lib.unlimited && n > have ? 'color:var(--fail);font-weight:700' : ''}">${lib.unlimited ? '' : have}</td></tr>`;
    }).join('')}</tbody></table>
    <div class="rowbtns"><button class="btn small" data-inv>${icon('table')}Edit inventory</button></div>`;
  }

  function shopTable(shop, lib) {
    if (lib.unlimited) {
      return '<div class="info">Unlimited planning is on, so nothing is short. Turn it off in Inventory to see what to buy against what you own.</div>';
    }
    if (!shop.length) return '<div class="empty">Everything in this layout is already on your shelf.</div>';
    return `<table><thead><tr><th>Part</th><th class="n">Short</th><th class="n">Packs</th></tr></thead><tbody>${shop.map((r) => `<tr><td><b>${esc(r.p?.name || r.sku)}</b><br><span class="tag">${esc(r.sku)}</span> <span class="tag">${r.p?.pack || 1}/pack</span></td><td class="n">${r.short}</td><td class="n"><b>${r.packs}</b></td></tr>`).join('')}</tbody></table>
    <div class="rowbtns"><button class="btn small" data-copyshop>${icon('dup')}Copy list</button></div>`;
  }

  return { render };
}
