// filename: js/race.js
// Lap timing from Control Unit timer events. Pure — no DOM, no Bluetooth.
//
// The CU reports a timer event each time a car crosses the start/finish
// sensor: controller address (0..7), a millisecond timestamp from the CU's own
// clock, and the sector (1 = start/finish; 2/3 come from Check Lanes). The
// first crossing arms the car; every crossing after that is a lap.

export const MIN_LAP_MS = 500; // anything quicker is a sensor bounce

export function newRace({ target = 0 } = {}) {
  return { cars: {}, target, winner: null, status: null, events: 0, startedAt: null };
}

function car(race, addr) {
  return (race.cars[addr] ||= { addr, laps: 0, last: null, best: null, total: 0, lastTs: null, lapTs: [], times: [] });
}

/** Feed one decoded event. Returns what happened: 'arm' | 'lap' | 'finish' | null. */
export function onEvent(race, ev) {
  if (!ev) return null;
  if (ev.type === 'status') { race.status = ev; return null; }
  if (ev.type !== 'timer' || ev.sector !== 1 || ev.address < 0 || ev.address > 7) return null;
  race.events++;
  const c = car(race, ev.address);
  if (c.lastTs == null) {
    c.lastTs = ev.timestamp; c.lapTs = [ev.timestamp];
    if (race.startedAt == null) race.startedAt = ev.timestamp;
    return 'arm';
  }
  const dt = (ev.timestamp - c.lastTs) >>> 0; // CU clock is 32-bit; survives wrap
  if (dt < MIN_LAP_MS) return null;
  c.laps++; c.last = dt; c.total += dt; c.lastTs = ev.timestamp;
  c.lapTs.push(ev.timestamp); c.times.push(dt);
  if (c.best == null || dt < c.best) c.best = dt;
  if (race.target > 0 && c.laps >= race.target && race.winner == null) { race.winner = ev.address; return 'finish'; }
  return 'lap';
}

/** Cars in race order: most laps first, then whoever completed that lap earliest. */
export function standings(race) {
  const list = Object.values(race.cars).sort((a, b) => b.laps - a.laps || (a.lastTs ?? Infinity) - (b.lastTs ?? Infinity));
  const lead = list[0];
  return list.map((c, k) => {
    let gap = '';
    if (k && lead) {
      if (c.laps < lead.laps) { const n = lead.laps - c.laps; gap = `+${n} lap${n > 1 ? 's' : ''}`; }
      else if (c.lapTs[c.laps] != null && lead.lapTs[c.laps] != null) gap = `+${fmtSec(c.lapTs[c.laps] - lead.lapTs[c.laps])}`;
    }
    const fastest = list.reduce((m, x) => (x.best != null && (m == null || x.best < m) ? x.best : m), null);
    return { ...c, pos: k + 1, gap, fastest: c.best != null && c.best === fastest };
  });
}

/** Seconds to 3 places: 4873 -> "4.873" */
export const fmtSec = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(3));

/** Scale speed in mph for a lap of `lenMm` driven in `ms` at 1:`scale`. */
export function scaleMph(lenMm, ms, scale = 32) {
  if (!(lenMm > 0) || !(ms > 0)) return null;
  return (lenMm / ms) * scale * 2.236936; // mm/ms = m/s
}

/** Real speed on the table in feet per second. */
export const ftPerSec = (lenMm, ms) => (lenMm > 0 && ms > 0 ? (lenMm / ms) * 3.28084 : null);
