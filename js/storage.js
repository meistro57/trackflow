// filename: js/storage.js
// Browser-only persistence (GitHub Pages has no server): the working layout,
// a list of saved layouts, and the shared shelf/library.

const K = { lib: 'tf.lib', cur: 'tf.current', idx: 'tf.index', p: (id) => `tf.p.${id}` };

const read = (k) => { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch { return null; } };
function write(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; }
  catch {
    // quota: retry without the background image, which is the only big thing
    if (v && v.bg && v.bg.data) { try { localStorage.setItem(k, JSON.stringify({ ...v, bg: { ...v.bg, data: '' } })); return 'nobg'; } catch { /* fallthrough */ } }
    return false;
  }
}

export const storage = {
  loadLib: () => read(K.lib),
  saveLib: (lib) => write(K.lib, lib),
  loadCurrent: () => read(K.cur),
  saveCurrent: (p) => write(K.cur, p),
  list: () => (read(K.idx) || []).sort((a, b) => b.updatedAt - a.updatedAt),
  load: (id) => read(K.p(id)),
  save(p) {
    const ok = write(K.p(p.id), p);
    if (!ok) return false;
    const idx = (read(K.idx) || []).filter((r) => r.id !== p.id);
    idx.push({ id: p.id, name: p.name, updatedAt: Date.now(), pieces: p.pieces.length, system: p.system || 'digital' });
    write(K.idx, idx);
    return ok;
  },
  remove(id) { try { localStorage.removeItem(K.p(id)); } catch { /* ignore */ } write(K.idx, (read(K.idx) || []).filter((r) => r.id !== id)); },
};
