// filename: js/ui/dialogs.js
// One <dialog> reused for everything, a toast, a confirm, and an export box
// that offers Download AND Copy (downloads are blocked in some hosted previews).

import { esc } from '../util.js';
import { icon } from './icons.js';

const dlg = () => document.getElementById('dlg');

export function openDialog({ title, body = '', foot = '', narrow = false, tabs = '', onMount, onClose }) {
  const d = dlg();
  d.className = narrow ? 'narrow' : '';
  d.innerHTML = `<div class="dlg"><div class="dlg-h"><h2>${esc(title)}</h2><button class="x-btn" data-close aria-label="Close">×</button></div>${tabs}<div class="dlg-b">${body}</div>${foot ? `<div class="dlg-f">${foot}</div>` : ''}</div>`;
  const close = () => { if (d.open) d.close(); };
  // a close event can arrive after the next dialog has already opened; ignore stale ones
  d.onclose = () => { if (d.open) return; onClose?.(); d.innerHTML = ''; };
  d.querySelector('[data-close]').onclick = close;
  d.onclick = (e) => { if (e.target === d) close(); };
  if (!d.open) d.showModal();
  const api = { root: d, body: d.querySelector('.dlg-b'), close, setBody(h) { api.body.innerHTML = h; } };
  onMount?.(api);
  return api;
}

let tt;
export function toast(msg, ms = 2600) {
  const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), ms);
}

export function confirmBox(msg, { ok = 'OK', danger = false } = {}) {
  return new Promise((res) => {
    let done = false;
    const api = openDialog({
      title: 'Please confirm', narrow: true, body: `<p style="margin:0;font-size:16px">${esc(msg)}</p>`,
      foot: `<button class="btn" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button>`,
      onClose: () => { if (!done) res(false); },
    });
    api.root.querySelector('[data-no]').onclick = () => { done = true; res(false); api.close(); };
    api.root.querySelector('[data-yes]').onclick = () => { done = true; res(true); api.close(); };
  });
}

export function download(filename, data, mime = 'text/plain') {
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return true;
  } catch { return false; }
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); return true; }
  catch { toast('Copy blocked here — select the text and press Ctrl+C'); return false; }
}

/** Show exported text with both Download and Copy. */
export function exportBox(title, filename, text, mime = 'text/plain') {
  const api = openDialog({
    title, body: `<p style="margin:0 0 10px;color:var(--ink-2)">${esc(filename)} · ${(text.length / 1024).toFixed(1)} KB</p><textarea class="inp" readonly style="width:100%;min-height:320px;font:13px/1.4 ui-monospace,Consolas,monospace">${esc(text)}</textarea>`,
    foot: `<button class="btn" data-copy>${icon('dup')}Copy</button><button class="btn primary" data-dl>${icon('down')}Download</button>`,
  });
  api.root.querySelector('[data-copy]').onclick = () => copyText(text);
  api.root.querySelector('[data-dl]').onclick = () => { download(filename, text, mime); toast(`Downloading ${filename}`); };
  return api;
}

/** Pick a local file and read it as text. */
export function pickFile(accept) {
  return new Promise((res) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = () => { const f = i.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res({ name: f.name, text: String(r.result) }); r.readAsText(f); };
    i.click();
  });
}
