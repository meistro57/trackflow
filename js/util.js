// filename: js/util.js
// Small shared helpers: length formatting/parsing (mm inside, ft-in or metric
// outside), ids, escaping. Pure — Node tests import it.

export const MM_PER_IN = 25.4;

/** Format inches as feet-inches with 1/16 fractions: 150.5 -> 12'-6 1/2" */
export function ftIn(inches, { forceFeet = true } = {}) {
  if (!isFinite(inches)) return '—';
  const neg = inches < 0; const v = Math.abs(inches);
  let sixteenths = Math.round(v * 16);
  const ft = Math.floor(sixteenths / 192); sixteenths -= ft * 192;
  const whole = Math.floor(sixteenths / 16); const frac = sixteenths - whole * 16;
  let fs = '';
  if (frac) { let n = frac, d = 16; while (n % 2 === 0) { n /= 2; d /= 2; } fs = ` ${n}/${d}`; }
  const showFeet = ft || forceFeet;
  const inch = !showFeet && !whole && fs ? `${fs.trim()}"` : `${whole}${fs}"`;
  const s = showFeet ? `${ft}'-${inch}` : inch;
  return neg ? `-${s}` : s;
}

let UNITS = 'imperial';
export const setUnits = (u) => { UNITS = u === 'metric' ? 'metric' : 'imperial'; };
export const getUnits = () => UNITS;

/** Display a length given in mm in the current units. */
export function len(mm, { short = false } = {}) {
  if (!isFinite(mm)) return '—';
  if (UNITS === 'metric') return mm >= 1000 && !short ? `${(mm / 1000).toFixed(2)} m` : `${Math.round(mm / 10 * 10) / 10} cm`.replace('.0 cm', ' cm');
  const inches = mm / MM_PER_IN;
  return inches < 12 ? ftIn(inches, { forceFeet: false }) : ftIn(inches);
}

/**
 * Parse loose length input into mm. Imperial accepts 12'-6", 12' 6, 12.5', 150", 6 1/2, 12-6.
 * Metric accepts 120 cm, 1.2 m, 1200 mm, bare numbers = cm.
 */
export function parseLen(str, units = UNITS) {
  if (typeof str === 'number') return str;
  let s = String(str ?? '').trim().toLowerCase();
  if (!s) return NaN;
  const mU = s.match(/^(-?\d+(?:\.\d+)?)\s*(mm|cm|m)$/);
  if (mU) return +mU[1] * ({ mm: 1, cm: 10, m: 1000 })[mU[2]];
  if (units === 'metric' && /^-?\d+(\.\d+)?$/.test(s)) return +s * 10;
  s = s.replace(/ft|feet|foot/g, "'").replace(/in(ch(es)?)?/g, '"').replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  let feet = 0, rest = s;
  const fi = s.indexOf("'");
  if (fi >= 0) { feet = parseFloat(s.slice(0, fi)); rest = s.slice(fi + 1); if (isNaN(feet)) return NaN; }
  if (fi < 0) {
    const m2 = rest.replace(/"\s*$/, '').match(/^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)(?:[\s-]+(\d+)\/(\d+))?$/);
    if (m2) { const tot = +m2[1] * 12 + +m2[2] + (m2[3] ? +m2[3] / +m2[4] : 0); return (neg ? -tot : tot) * MM_PER_IN; }
  }
  rest = rest.replace(/"/g, '').replace(/^\s*-\s*/, '').trim();
  let inches = 0;
  if (rest) {
    const m = rest.match(/^(\d+(?:\.\d+)?)?(?:[\s-]+)?(?:(\d+)\/(\d+))?$/);
    if (!m) return NaN;
    if (m[1] && !m[2] && rest.includes('/')) { const f = rest.match(/^(\d+)\/(\d+)$/); if (f) inches = +f[1] / +f[2]; else return NaN; }
    else inches = (m[1] ? parseFloat(m[1]) : 0) + (m[2] ? +m[2] / +m[3] : 0);
  }
  const total = (feet * 12 + inches) * MM_PER_IN;
  return neg ? -total : total;
}

export const uid = (p = 'id') => `${p}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const deepClone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const f1 = (v) => (Math.round(v * 10) / 10).toString();
