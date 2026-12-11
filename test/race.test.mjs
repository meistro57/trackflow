// filename: test/race.test.mjs
// Control Unit protocol (byte-checked against carreralib) and lap timing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cmd, parsePoll, parseVersion, normalize, encodeTimer, encodeStatus, toText, chksum } from '../js/cu.js';
import { newRace, onEvent, standings, scaleMph, fmtSec } from '../js/race.js';

const bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

test('commands match carreralib byte for byte', () => {
  assert.equal(toText(cmd.press(2)), 'T22');
  assert.equal(toText(cmd.resetTimer()), '=101');
  assert.equal(toText(cmd.setword(6, 3, 4, 1)), 'J66411');
  assert.equal(toText(cmd.poll()), '?');
  assert.throws(() => cmd.setword(6, 9, 1));
});

test('timer and status replies decode (carreralib reference frames)', () => {
  assert.deepEqual(parsePoll(bytes('?30010;9?41<')), { type: 'timer', address: 2, timestamp: 105295, sector: 1 });
  const s = parsePoll(bytes('?:>>>>>>0016008='));
  assert.equal(s.type, 'status');
  assert.deepEqual(s.fuel, [14, 14, 14, 14, 14, 14, 0, 0]);
  assert.equal(s.start, 1); assert.equal(s.mode, 6); assert.equal(s.display, 8);
  // newer CUs append two unknown bytes before the checksum
  const b = Array.from(bytes('?:>>>>>>0016008')); b.push(0x30, 0x30); b.push(0x30 + chksum(b, 1));
  assert.equal(parsePoll(Uint8Array.from(b)).type, 'status');
  assert.equal(parsePoll(bytes('?30010;9?41=')).error, 'checksum');
});

test('AppConnect notifications get their command letter back', () => {
  const t = toText(encodeTimer(5, 123456, 1));
  assert.deepEqual(parsePoll(normalize(bytes(t.slice(1) + '$'))), { type: 'timer', address: 5, timestamp: 123456, sector: 1 });
  assert.equal(parseVersion(normalize(bytes('53370$'))), '5337');
  assert.equal(parsePoll(encodeStatus({ start: 3 })).start, 3);
});

test('laps, best, standings, gaps and a winner', () => {
  const r = newRace({ target: 3 });
  const t = (a, ts) => onEvent(r, { type: 'timer', address: a, timestamp: ts, sector: 1 });
  assert.equal(t(0, 1000), 'arm'); assert.equal(t(1, 1200), 'arm');
  assert.equal(t(0, 1100), null); // sensor bounce
  t(0, 6000); t(1, 6500); t(0, 10500); t(1, 11500);
  let st = standings(r);
  assert.equal(st[0].addr, 0); assert.equal(st[0].laps, 2); assert.equal(st[0].best, 4500);
  assert.equal(st[1].gap, '+1.000');
  assert.ok(st[0].fastest);
  assert.equal(t(0, 15000), 'finish'); assert.equal(r.winner, 0);
  st = standings(r);
  assert.equal(st[1].gap, '+1 lap');
  onEvent(r, { type: 'timer', address: 1, timestamp: 1, sector: 2 }); // check-lane sector ignored
  assert.equal(r.cars[1].laps, 2);
});

test('32-bit clock wrap still gives the right lap time', () => {
  const r = newRace();
  onEvent(r, { type: 'timer', address: 0, timestamp: 0xffffff00, sector: 1 });
  onEvent(r, { type: 'timer', address: 0, timestamp: 4000, sector: 1 });
  assert.equal(r.cars[0].last, 4000 + 256);
});

test('scale speed', () => {
  // 10 m lap in 5 s = 2 m/s on the table = 64 m/s at 1:32 ≈ 143 mph
  assert.ok(Math.abs(scaleMph(10000, 5000, 32) - 143.16) < 0.05);
  assert.equal(scaleMph(0, 5000), null);
  assert.equal(fmtSec(4873), '4.873');
});
