// filename: js/cu.js
// Carrera DIGITAL 124/132 Control Unit message protocol. Pure — no DOM, no Bluetooth.
//
// Protocol details ported from carreralib, https://github.com/tkem/carreralib
//   Copyright (c) 2015-2026 Thomas Kemmer — MIT License (see THIRD_PARTY.md)
// carreralib credits Stephan Heß (slotbaer) for decoding the protocol. Not an
// official Carrera product; Carrera and AppConnect are trademarks of Carrera Toys GmbH.
//
// Messages are ASCII. Numbers travel as nibbles: each 4-bit value is sent as the
// character code 0x30 + value. A message starts with a command letter and ends
// with a checksum nibble: the low 4 bits of the sum of every byte after the
// command letter.
//
//   "?"            poll  -> a Timer event or the Status block
//   "0"            CU firmware version
//   "T" Y C        press a CU button (1 ESC/pace car, 2 START/ENTER, 5 speed, 6 brake, 7 fuel, 8 code)
//   "=" Y Y C      "=", 1, 0 resets the CU timer
//   "J" B Y Y C    set word (speed / brake / fuel / position tower ...)
//
// Over AppConnect (Bluetooth LE) a reply arrives as a notification ending in "$"
// with the command letter left off; normalize() puts it back.

export const SERVICE_UUID = '39df7777-b1b4-b90b-57f1-7144ae4e4a6a';
export const OUTPUT_UUID = '39df8888-b1b4-b90b-57f1-7144ae4e4a6a';
export const NOTIFY_UUID = '39df9999-b1b4-b90b-57f1-7144ae4e4a6a';
export const DEVICE_NAME = 'Control_Unit';

export const BUTTON = { PACE_CAR_ESC: 1, START_ENTER: 2, SPEED: 5, BRAKE: 6, FUEL: 7, CODE: 8 };
export const MODE = { FUEL: 0x1, REAL: 0x2, PIT_LANE: 0x4, LAP_COUNTER: 0x8 };

const Z = 0x30;
const enc = (s) => Array.from(s, (c) => c.charCodeAt(0));

/** Checksum over bytes[from..end). */
export const chksum = (bytes, from = 1, to = bytes.length) => {
  let s = 0; for (let i = from; i < to; i++) s += bytes[i]; return s & 0x0f;
};

const nib = (v) => { if (v < 0 || v > 15) throw new RangeError('nibble out of range'); return Z + v; };
const byteNibs = (v) => { if (v < 0 || v > 255) throw new RangeError('byte out of range'); return [Z + (v & 0xf), Z + (v >> 4)]; };
const withSum = (b) => { b.push(Z + chksum(b, 1)); return Uint8Array.from(b); };

export const cmd = {
  poll: () => Uint8Array.from(enc('?')),
  version: () => Uint8Array.from(enc('0')),
  press: (button) => withSum([...enc('T'), nib(button)]),
  resetTimer: () => withSum([...enc('='), nib(1), nib(0)]),
  /** J word|address<<5, value, repeat */
  setword: (word, address, value, repeat = 1) => {
    if (word < 0 || word > 31 || address < 0 || address > 7) throw new RangeError('word/address out of range');
    return withSum([...enc('J'), ...byteNibs(word | (address << 5)), nib(value), nib(repeat)]);
  },
  setSpeed: (addr, v) => cmd.setword(0, addr, v, 2),
  setBrake: (addr, v) => cmd.setword(1, addr, v, 2),
  setFuel: (addr, v) => cmd.setword(2, addr, v, 2),
  setPos: (addr, pos) => cmd.setword(6, addr, pos),
  clearPos: () => cmd.setword(6, 0, 9),
  setLapHi: (v) => cmd.setword(17, 7, v),
  setLapLo: (v) => cmd.setword(18, 7, v),
};

/** Turn an AppConnect notification back into a whole reply (command letter + data). */
export function normalize(bytes) {
  let b = Array.from(bytes);
  if (b.length && b[b.length - 1] === 0x24 /* $ */) {
    b = b.slice(0, -1);
    b.unshift(b.length === 5 ? 0x30 /* '0' version */ : 0x3f /* '?' */);
  }
  return Uint8Array.from(b);
}

const lo = (v) => v & 0x0f;
const u32 = (b, o) => (lo(b[o]) << 24 | lo(b[o + 1]) << 28 | lo(b[o + 2]) << 16 | lo(b[o + 3]) << 20 | lo(b[o + 4]) << 8 | lo(b[o + 5]) << 12 | lo(b[o + 6]) | lo(b[o + 7]) << 4) >>> 0;
const okSum = (b, end) => lo(b[end]) === chksum(b, 1, end);

/**
 * Decode a poll reply.
 *   { type: 'timer', address 0..7, timestamp ms, sector }
 *   { type: 'status', fuel[8], start, mode, pit[8], display }
 *   { type: 'unknown', raw }
 */
export function parsePoll(bytes) {
  const b = Array.from(bytes);
  const raw = String.fromCharCode(...b);
  if (b[0] !== 0x3f) return { type: 'unknown', raw };
  if (b[1] === 0x3a /* ':' */) {
    // ?: fuel x8, start, mode, pitmask (2 nibbles), display, [2 unknown], checksum
    const fuel = b.slice(2, 10).map(lo);
    const start = lo(b[10]), mode = lo(b[11]);
    const pitmask = lo(b[12]) | lo(b[13]) << 4;
    const display = lo(b[14]);
    const sumAt = okSum(b, 15) ? 15 : okSum(b, 17) ? 17 : -1;
    if (sumAt < 0 || b.length < 16) return { type: 'unknown', raw, error: 'checksum' };
    return { type: 'status', fuel, start, mode, pit: Array.from({ length: 8 }, (_, n) => !!(pitmask & (1 << n))), display };
  }
  // ? address timestamp(8) sector checksum
  if (b.length < 12) return { type: 'unknown', raw };
  if (!okSum(b, 11)) return { type: 'unknown', raw, error: 'checksum' };
  return { type: 'timer', address: lo(b[1]) - 1, timestamp: u32(b, 2), sector: lo(b[10]) };
}

/** Decode a version reply ("0" + 4 chars + checksum). */
export function parseVersion(bytes) {
  const b = Array.from(bytes);
  if (b[0] !== 0x30 || b.length < 5) return null;
  return String.fromCharCode(...b.slice(1, 5));
}

// ---- encoders for the simulator and tests ----
const u32Nibs = (n) => [24, 28, 16, 20, 8, 12, 0, 4].map((sh) => Z + ((n >>> sh) & 0xf));
export function encodeTimer(address, timestamp, sector = 1) {
  return withSum([0x3f, Z + address + 1, ...u32Nibs(timestamp), Z + sector]);
}
export function encodeStatus({ fuel = [15, 15, 15, 15, 15, 15, 0, 0], start = 0, mode = 0, pit = 0, display = 8 } = {}) {
  return withSum([0x3f, 0x3a, ...fuel.map((f) => Z + f), Z + start, Z + mode, Z + (pit & 0xf), Z + (pit >> 4), Z + display]);
}
export const toText = (bytes) => String.fromCharCode(...bytes);
