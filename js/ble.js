// filename: js/ble.js
// Link to a Carrera Control Unit through the AppConnect dongle (Bluetooth LE),
// using the browser's Web Bluetooth API, plus a simulator with the same shape
// so the Race tab can be tried without hardware.
//
// Web Bluetooth runs in Chrome / Edge on Android, Windows, macOS, ChromeOS and
// Linux, over https (GitHub Pages) or localhost. Safari / iOS and Firefox do
// not ship it (on iPhone, a Web Bluetooth browser such as Bluefy works).
//
// One request is in flight at a time: write a command, wait for the next
// notification, then send the next. The Race tab polls "?" in a loop.

import { SERVICE_UUID, OUTPUT_UUID, NOTIFY_UUID, DEVICE_NAME, cmd, normalize, parsePoll, parseVersion, encodeTimer, encodeStatus } from './cu.js';

export const bleSupported = () => typeof navigator !== 'undefined' && !!navigator.bluetooth;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Link {
  constructor() { this.polling = false; this.onEvent = null; this.onState = null; this.state = 'idle'; this.version = null; }
  setState(s, detail = '') { this.state = s; this.onState?.(s, detail); }
  async startPolling(interval = 50) {
    if (this.polling) return;
    this.polling = true;
    let misses = 0;
    while (this.polling) {
      const r = await this.request(cmd.poll());
      if (!this.polling) break;
      if (r) { misses = 0; this.onEvent?.(parsePoll(normalize(r))); }
      else if (++misses === 20) this.onState?.(this.state, 'Control Unit is not answering — is it switched on?');
      await sleep(interval);
    }
  }
  stopPolling() { this.polling = false; }
  press(button) { return this.request(cmd.press(button)); }
  resetTimer() { return this.request(cmd.resetTimer()); }
}

export class AppConnectLink extends Link {
  constructor() { super(); this.queue = Promise.resolve(); this.waiter = null; }
  async connect() {
    if (!bleSupported()) throw new Error('This browser has no Web Bluetooth. Use Chrome or Edge (Android, Windows, Mac, ChromeOS).');
    this.setState('choosing');
    const device = await navigator.bluetooth.requestDevice({ filters: [{ name: DEVICE_NAME }, { services: [SERVICE_UUID] }], optionalServices: [SERVICE_UUID] });
    this.device = device;
    device.addEventListener('gattserverdisconnected', () => { this.polling = false; this.setState('disconnected', 'Bluetooth link dropped.'); });
    this.setState('connecting', device.name || 'AppConnect');
    const server = await device.gatt.connect();
    const svc = await server.getPrimaryService(SERVICE_UUID);
    this.out = await svc.getCharacteristic(OUTPUT_UUID);
    this.note = await svc.getCharacteristic(NOTIFY_UUID);
    this.note.addEventListener('characteristicvaluechanged', (e) => {
      const v = e.target.value; const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
      const w = this.waiter; this.waiter = null; w?.(bytes);
    });
    await this.note.startNotifications();
    const v = await this.request(cmd.version(), 1500);
    this.version = v ? parseVersion(normalize(v)) : null;
    this.setState('connected', `${device.name || 'Control Unit'}${this.version ? ` · CU ${this.version}` : ''}`);
  }
  /** Send one command and resolve with the next notification (or null on timeout). */
  request(bytes, timeout = 700) {
    const job = this.queue.then(async () => {
      if (!this.out || !this.device?.gatt?.connected) return null;
      const reply = new Promise((resolve) => { this.waiter = resolve; setTimeout(() => { if (this.waiter === resolve) { this.waiter = null; resolve(null); } }, timeout); });
      const p = this.out.properties;
      try {
        if (p.writeWithoutResponse && this.out.writeValueWithoutResponse) await this.out.writeValueWithoutResponse(bytes);
        else if (this.out.writeValueWithResponse) await this.out.writeValueWithResponse(bytes);
        else await this.out.writeValue(bytes);
      } catch (e) { this.waiter = null; return null; }
      return reply;
    });
    this.queue = job.catch(() => null);
    return job;
  }
  async disconnect() { this.polling = false; try { this.device?.gatt?.disconnect(); } catch { /* ignore */ } this.setState('idle'); }
}

/**
 * Link through a Raspberry Pi running pi/trackflow_pi.py: the Pi holds the
 * Bluetooth connection to the AppConnect (BlueZ, no browser flag) and relays
 * raw command bytes over a WebSocket at /cu, one request at a time. The Pi
 * reconnects to the dongle on its own, so this link just follows its state.
 */
export class PiLink extends Link {
  constructor(url) {
    super();
    this.url = url || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/cu`;
    this.queue = Promise.resolve(); this.waiters = new Map(); this.nextId = 1; this.piState = 'searching';
  }
  connect() {
    this.setState('connecting', 'Pi Bluetooth');
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      let opened = false;
      ws.onopen = () => { opened = true; resolve(); };
      ws.onerror = () => { if (!opened) reject(new Error('Could not reach the TrackFlow service on the Pi.')); };
      ws.onclose = () => { this.polling = false; for (const w of this.waiters.values()) w(null); this.waiters.clear(); if (opened) this.setState('disconnected', 'Lost the link to the Pi service.'); };
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.state) {
          this.piState = m.state;
          if (m.state === 'connected') { this.version = (m.detail.match(/CU (\S+)/) || [])[1] || this.version; this.setState('connected', m.detail); }
          else this.setState('connecting', m.detail); // the Pi keeps retrying the dongle on its own
          return;
        }
        const w = this.waiters.get(m.id); if (!w) return;
        this.waiters.delete(m.id);
        w(m.rx ? Uint8Array.from(m.rx.match(/../g).map((h) => parseInt(h, 16))) : null);
      };
    });
  }
  request(bytes, timeout = 700) {
    const job = this.queue.then(() => new Promise((resolve) => {
      if (!this.ws || this.ws.readyState !== 1 || this.piState !== 'connected') return resolve(null);
      const id = this.nextId++;
      const t = setTimeout(() => { if (this.waiters.delete(id)) resolve(null); }, timeout + 1500);
      this.waiters.set(id, (v) => { clearTimeout(t); resolve(v); });
      this.ws.send(JSON.stringify({ id, timeout, tx: [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') }));
    }));
    this.queue = job.catch(() => null);
    return job;
  }
  async disconnect() { this.polling = false; try { this.ws?.close(); } catch { /* ignore */ } this.setState('idle'); }
}

/** Is this page served by the Pi service (pi/trackflow_pi.py)? */
export async function piAvailable() {
  if (typeof location === 'undefined' || /github\.io$/.test(location.hostname)) return false;
  try { const r = await fetch('/pi/status', { cache: 'no-store' }); return r.ok && (await r.json()).pi === true; } catch { return false; }
}

/**
 * Pretend Control Unit: N cars lapping a track of `lapMm` at `pace` (m/s on the
 * table) with some scatter, answering polls with real protocol bytes.
 */
export class SimLink extends Link {
  constructor({ cars = 4, lapMm = 8000, pace = 2.4 } = {}) {
    super();
    this.cars = cars; this.lapMm = lapMm; this.pace = pace;
    this.t0 = performance.now(); this.pending = []; this.start = 0;
    this.next = Array.from({ length: cars }, (_, a) => ({ a, at: 400 + a * 180, skill: 0.9 + Math.random() * 0.2 }));
    this.fuel = Array.from({ length: 8 }, (_, a) => (a < cars ? 15 : 0));
  }
  async connect() { this.setState('connected', `Simulator · ${this.cars} cars`); this.version = 'SIM'; }
  now() { return Math.round(performance.now() - this.t0); }
  tick() {
    const t = this.now();
    for (const n of this.next) {
      while (n.at <= t) {
        this.pending.push(encodeTimer(n.a, n.at, 1));
        const base = this.lapMm / (this.pace * n.skill); // ms
        const crash = Math.random() < 0.04 ? 2500 + Math.random() * 3000 : 0;
        n.at += Math.round(base * (0.95 + Math.random() * 0.1) + crash);
        this.fuel[n.a] = Math.max(0, this.fuel[n.a] - (Math.random() < 0.3 ? 1 : 0));
      }
    }
  }
  async request(bytes) {
    await sleep(8);
    const c = String.fromCharCode(bytes[0]);
    if (c === '?') { this.tick(); return this.pending.shift() || encodeStatus({ fuel: this.fuel, start: this.start, mode: 0x1, display: 8 }); }
    if (c === '0') return Uint8Array.from([0x30, ...'5337'.split('').map((x) => x.charCodeAt(0)), 0x30]);
    if (c === '=') { this.t0 = performance.now(); this.pending = []; this.next.forEach((n, a) => { n.at = 400 + a * 180; }); return bytes; }
    return bytes;
  }
  async disconnect() { this.polling = false; this.setState('idle'); }
}
