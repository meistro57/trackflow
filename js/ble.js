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
