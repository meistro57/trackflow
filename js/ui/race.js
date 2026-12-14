// filename: js/ui/race.js
// Race tab: connect to the Control Unit through AppConnect (or the simulator),
// drive the CU buttons, and show a live timing board. Speeds use the current
// layout's lap length, so a planned layout doubles as the timing reference.

import { bleSupported, AppConnectLink, SimLink, PiLink, piAvailable } from '../ble.js';
import { BUTTON, MODE } from '../cu.js';
import { newRace, onEvent, standings, fmtSec, scaleMph, ftPerSec } from '../race.js';
import { esc, len } from '../util.js';
import { icon } from './icons.js';
import { toast } from './dialogs.js';

const CAR_COLORS = ['#e0592a', '#4a8fd6', '#5cc18a', '#e0c04a', '#b06ad6', '#d64a8f', '#8f99a4', '#f2f3f4'];
const carName = (a) => (a === 6 ? 'Auto' : a === 7 ? 'Pace' : `Car ${a + 1}`);

export function createRacePanel(app) {
  let $body = null, raf = 0;
  app.race = newRace({ target: app.store.lib.race?.target ?? 10 });
  app.link = null;
  app.raceConn = { s: 'idle', d: '' };

  const cfg = () => (app.store.lib.race ||= { target: 10, scale: 32 });
  // served by the Raspberry Pi service? Then its own Bluetooth is the link, and
  // it connects straight away (no browser pairing dialog, no user gesture).
  let onPi = false;
  piAvailable().then((yes) => { onPi = yes; if (!yes) return; connect('pi'); if ($body && document.querySelector('[data-tab="race"][aria-selected="true"]')) render($body); });

  async function connect(kind) {
    if (app.link) await app.link.disconnect();
    const lapMm = app.model?.closure.near ? app.model.lanes.avg : 8000;
    const link = kind === 'sim' ? new SimLink({ cars: 4, lapMm }) : kind === 'pi' ? new PiLink() : new AppConnectLink();
    app.link = link;
    link.onState = (s, d) => { app.raceConn = { s, d }; if (s === 'disconnected' || s === 'idle') { if (app.link === link && s === 'disconnected') toast(d || 'Disconnected'); } schedule(true); };
    link.onEvent = (ev) => {
      const r = onEvent(app.race, ev);
      if (r === 'finish') toast(`🏁 ${carName(app.race.winner)} wins — ${app.race.target} laps`);
      schedule();
    };
    try {
      await link.connect();
      app.race = newRace({ target: cfg().target });
      link.startPolling(kind === 'sim' ? 40 : 50);
    } catch (e) {
      app.link = null;
      const cancelled = e && (e.name === 'NotFoundError' || /cancel/i.test(e.message || ''));
      app.raceConn = { s: 'error', d: cancelled ? 'No device chosen.' : (e?.message || String(e)) };
      schedule(true);
    }
  }
  async function disconnect() { if (app.link) await app.link.disconnect(); app.link = null; app.raceConn = { s: 'idle', d: '' }; schedule(true); }
  async function press(b) { if (!app.link) return toast('Connect first'); await app.link.press(b); }
  async function resetRace() {
    if (app.link) await app.link.resetTimer();
    app.race = newRace({ target: cfg().target });
    schedule(true);
  }

  function render(body) {
    $body = body;
    const c = cfg();
    $body.innerHTML = `
      <div class="group"><h3>${icon('flag')}Control Unit link</h3>
        <div id="raceConn"></div>
        <div class="rowbtns">
          ${onPi ? '<button class="btn primary" data-rc="pi">Connect Pi Bluetooth</button>' : `<button class="btn primary" data-rc="ble" ${bleSupported() ? '' : 'disabled'}>Connect AppConnect</button>`}
          <button class="btn" data-rc="sim">Simulator</button>
          <button class="btn ghost" data-rc="off">Disconnect</button>
        </div>
        ${onPi ? '<p class="help">Running on the Raspberry Pi: the Pi holds the Bluetooth link to the AppConnect and reconnects by itself. Switch the Control Unit on and close the Carrera app — the dongle talks to one device at a time. Phones on the same Wi-Fi can open this page to watch.</p>'
          : bleSupported() ? '<p class="help">Switch the Control Unit on, plug in the AppConnect, then Connect and pick <b>Control_Unit</b>. Close the Carrera app first — the dongle talks to one phone at a time.</p>'
          : '<p class="help"><b>This browser can’t do Bluetooth from a web page.</b> Use Chrome or Edge on Android, Windows, Mac or ChromeOS (on iPhone, a Web Bluetooth browser such as Bluefy). The simulator works anywhere.</p>'}
      </div>
      <div class="group"><h3>Race control</h3>
        <div class="lights" id="raceLights"></div>
        <div class="rowbtns">
          <button class="btn primary" data-cu="start">${icon('flag')}Start / Enter</button>
          <button class="btn" data-cu="pace">Pace car / Esc</button>
          <button class="btn danger" data-cu="reset">Reset race</button>
        </div>
        <div class="grid2">
          <div class="q"><label>Laps to win <span class="val">0 = practice</span></label>
            <div class="numin" data-num="target"><button type="button" data-d="-1" aria-label="Fewer">−</button><input class="inp" value="${c.target}" inputmode="numeric"><button type="button" data-d="1" aria-label="More">+</button></div></div>
          <div class="q"><label>Scale</label><div class="seg">${[32, 24].map((sv) => `<button data-scale="${sv}" aria-pressed="${c.scale === sv}">1:${sv}</button>`).join('')}</div></div>
        </div>
      </div>
      <div id="raceBoard"></div>`;
    $body.querySelectorAll('[data-rc]').forEach((b) => { b.onclick = () => (b.dataset.rc === 'off' ? disconnect() : connect(b.dataset.rc)); });
    $body.querySelector('[data-cu="start"]').onclick = () => press(BUTTON.START_ENTER);
    $body.querySelector('[data-cu="pace"]').onclick = () => press(BUTTON.PACE_CAR_ESC);
    $body.querySelector('[data-cu="reset"]').onclick = () => resetRace();
    const w = $body.querySelector('[data-num="target"]'), inp = w.querySelector('input');
    const put = (v) => { v = Math.max(0, Math.min(999, Math.round(+v || 0))); inp.value = v; app.store.setLib((l) => { (l.race ||= {}).target = v; }); app.race.target = v; schedule(); };
    w.querySelectorAll('button').forEach((b) => { b.onclick = () => put(+inp.value + +b.dataset.d); });
    inp.onchange = () => put(inp.value);
    $body.querySelectorAll('[data-scale]').forEach((b) => { b.onclick = () => { app.store.setLib((l) => { (l.race ||= {}).scale = +b.dataset.scale; }); $body.querySelectorAll('[data-scale]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); schedule(); }; });
    update();
  }

  function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }

  function update() {
    if (!$body || !$body.isConnected) return;
    const conn = $body.querySelector('#raceConn');
    const { s, d } = app.raceConn;
    const label = { idle: 'Not connected', choosing: 'Pick the Control Unit…', connecting: 'Connecting…', connected: 'Connected', disconnected: 'Disconnected', error: 'Could not connect' }[s] || s;
    if (conn) conn.innerHTML = `<div class="result ${s === 'connected' ? 'ok' : s === 'error' || s === 'disconnected' ? 'bad' : ''}"><b>${esc(label)}</b>${d ? ` · ${esc(d)}` : ''}</div>`;

    const st = app.race.status;
    const lights = $body.querySelector('#raceLights');
    if (lights) {
      const n = st && st.start >= 1 && st.start <= 5 ? st.start : 0;
      const go = st && st.start === 0 && app.race.events > 0;
      lights.innerHTML = Array.from({ length: 5 }, (_, k) => `<i class="${k < n ? 'on' : go ? 'go' : ''}"></i>`).join('') + `<span>${st ? (n ? 'Get ready…' : go ? 'Racing' : st.start > 5 ? 'Start sequence' : 'Waiting for start') : ''}</span>`;
    }

    const board = $body.querySelector('#raceBoard'); if (!board) return;
    const rows = standings(app.race);
    const lapMm = app.model.closure.near ? app.model.lanes.avg : null;
    const scale = cfg().scale;
    const fuelOn = st && (st.mode & MODE.FUEL);
    const win = app.race.winner != null ? `<div class="result ok" style="margin-bottom:10px">🏁 <b>${esc(carName(app.race.winner))}</b> takes it after ${app.race.target} laps.</div>` : '';
    if (!rows.length) {
      board.innerHTML = `${win}<div class="empty">${app.link ? 'Waiting for the first car across the line…' : 'Connect to see live laps here.'}</div>${speedNote(lapMm)}`;
      return;
    }
    board.innerHTML = `${win}<table class="raceboard"><thead><tr><th>#</th><th>Car</th><th class="n">Laps</th><th class="n">Last</th><th class="n">Best</th><th class="n">Gap</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="${r.addr === app.race.winner ? 'win' : ''}">
        <td class="n">${r.pos}</td>
        <td><i class="carchip" style="background:${CAR_COLORS[r.addr]}"></i>${esc(carName(r.addr))}${fuelOn ? `<div class="fuel"><b style="width:${Math.round((st.fuel[r.addr] / 15) * 100)}%"></b></div>` : ''}</td>
        <td class="n"><b>${r.laps}</b>${app.race.target ? `<span class="of">/${app.race.target}</span>` : ''}</td>
        <td class="n">${fmtSec(r.last)}</td>
        <td class="n${r.fastest ? ' fast' : ''}">${fmtSec(r.best)}${lapMm && r.best ? `<span class="mph">${Math.round(scaleMph(lapMm, r.best, scale))} mph</span>` : ''}</td>
        <td class="n">${esc(r.gap)}</td></tr>`).join('')}
      </tbody></table>${speedNote(lapMm, rows)}`;
  }

  function speedNote(lapMm, rows = []) {
    if (!lapMm) return '<p class="help">Close the loop on the plan and TrackFlow turns lap times into speeds using its lap length.</p>';
    const best = rows.reduce((m, r) => (r.best != null && (m == null || r.best < m) ? r.best : m), null);
    const fps = best ? ftPerSec(lapMm, best) : null;
    return `<p class="help">Speeds use this layout's ${esc(len(lapMm))} lap (average lane) at 1:${cfg().scale}${fps ? ` — fastest lap is ${fps.toFixed(1)} ft/s on the table` : ''}. They only mean something if the layout on screen is the track you're racing on.</p>`;
  }

  return { render, update, connect, disconnect };
}
