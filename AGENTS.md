# AGENTS.md

TrackFlow is a static, local-first Carrera DIGITAL 132 and GO!!! slot-car layout planner for GitHub Pages: plain ES modules, no bundler, no server, no npm dependencies.

## Commands

| Task | Command |
|---|---|
| Run every test | `npm test` (`node --test test/*.test.mjs`, ~20 s) |
| One test file | `node --test test/fit.test.mjs` |
| Serve locally | `python3 serve.py` (port 8093, walks forward if busy) |
| Pi service (dev) | `pip install bleak aiohttp && python3 pi/trackflow_pi.py --host 127.0.0.1` |

Never open `index.html` from `file://`; module scripts are blocked there.

## Data flow

```
store.project + store.lib (inventory)
  -> resolveLayout()   js/geometry.js   chain pieces from project.start; closure, lanes, bbox, counts, shortages, overlaps, offTable, issues
  -> View2D.set()      js/view2d.js     SVG plan (drawPlan is pure and reused for export + thumbnails)
  -> summary.render(), panels.update(), topbar()
```

`app.model` is the canonical result (`window.trackflow` in the console). Store events: `project`, `load`, `history`, `library`.

## Module map

| Path | Job |
|---|---|
| `js/parts.js` | Carrera catalogs (mm) per track system: `PARTS` (DIGITAL), `GO_PARTS`, `SYSTEMS` (geometry, hardware skus, swap units), `GO_SETS` + `findSet` / `setInventory`, `starterInventory(system)`, `partIndex(custom, system)` (map carries `.sys`), `dims(part)`, `partLen`, `dirMode`, compound `segs`, `BORDER_MAP`. |
| `js/geometry.js` | Pose math (`poseAlong`, `applyPiece`), `chain`, `resolveLayout`, overlap + off-table checks, `layoutIssues`, `centerStart`. Pure. |
| `js/ops.js` | Whole-layout edits: `rotateChainTo`, `reverseChain`, `mirrorChain`, `applySpecials` (CU / lane change / pit into straight runs). Pure. |
| `js/fit.js` | `prepareTrace`, `fitTrace` (progress-binned beam search), `closeLoop`. Pure. |
| `js/reshape.js` | Drag-to-reshape: `reshapeLayout` (local window refit, pinned both ends, inventory-limited), `bendPreview`. Pure. |
| `js/generate.js` | `generateLayout` (k-fold symmetric + freeform, `direction` cw default / ccw via `reverseChain` in `finish`), `loopTurn`, seeded `mulberry32`. Pure. |
| `js/cu.js` | Control Unit protocol: command encoders, `parsePoll`, AppConnect `normalize`, BLE UUIDs. Pure; frames byte-checked against carreralib in `test/race.test.mjs`. |
| `js/race.js` | Lap timing from timer events: `newRace`, `onEvent`, `standings`, `scaleMph`. Pure. |
| `js/ble.js` | `AppConnectLink` (Web Bluetooth, one request in flight, poll loop), `PiLink` (same, relayed through the Pi service's WebSocket `/cu`), `piAvailable()`, and `SimLink` (fake CU speaking real frames). Browser only. |
| `pi/` | Raspberry Pi race station: `trackflow_pi.py` (aiohttp serves the app + `/cu` WebSocket + `/pi/status`; bleak holds the AppConnect link and reconnects), `install.sh` (venv, systemd `trackflow-pi`, `runpi` on PATH, `--kiosk` autostart, `--uninstall`), `runpi.sh` (start service if needed, open kiosk/window in its own browser profile, `--stop`), `requirements.txt`. Not deployed to Pages. |
| `js/state.js` | `newProject(system)`, `defaultLib`, normalizers, `inventoryFor(lib, system)`, `planSwitch` (pure system switch), undo/redo store. |
| `js/storage.js` | localStorage: `tf.lib`, `tf.current`, `tf.index`, `tf.p.<id>`. Drops the background image if quota is hit. |
| `js/view2d.js` | `drawPlan`, `planSVG`, `View2D` (pan, wheel, pinch, select, move, drag-reshape, trace). |
| `js/ui/` | `panels.js` (Build / Trace / Generate / Race), `race.js` (Race tab), `summary.js`, `inventory.js`, `dialogs.js`, `icons.js`. |
| `js/main.js` | Wiring, actions (`app.insert`, `app.runFit`, `app.runGenerate`, …), menus, export, keys. |

## Conventions

- **Millimetres inside, display outside.** `len()` formats (ft-in to 1/16" or metric); `parseLen()` reads loose input. Never store display strings.
- World coords: x right, y up, heading `h` radians CCW. The SVG flips y. Curves: `dir: 'L'` turns CCW.
- A layout is `{ start, pieces: [{ sku, dir, flip? }] }` — a single chain. `dir` is `L`/`R` for turns, `U`/`D` for ramps. Geometry downstream of an inserted piece moves; that is how real track behaves.
- Pure modules (`parts`, `geometry`, `ops`, `fit`, `generate`, `reshape`, `util`, `state`) must not touch the DOM; tests import them directly.
- New project fields go in `newProject()`; `normalizeProject()` deep-merges old files onto defaults so they keep loading.
- Digital hardware is only ever swapped in for runs of plain straights of equal total length, so it never changes geometry. Lengths count in `sys.units`: DIGITAL standard straight = 1 (CU = 1, lane change = 2, pit lane = 3); GO!!! 1/3 = 1, standard = 3 (connecting section = 1, lane change = 2), with leftover length padded by 1/3s.
- Track systems: a layout is one system (`project.system`, missing = `'digital'`). Geometry (track width, lane offset) comes from each part via `dims(part)` — never hard-code `TRACK_W` / `LANE_OFF` in new code. DIGITAL's shelf stays at `lib.inventory`; others live in `lib.inventories[system]`; always go through `inventoryFor` / `app.inv()`. Custom parts carry `sys` (missing = DIGITAL). Switching saves the open layout and reopens `lib.lastLayout[system]`; it never converts pieces.
- Generator reproducibility depends on a fixed `attempts` count, not wall time. Keep it that way.
- One CSS file (`css/app.css`) with `light-dark()` tokens shared with RailFlow/StairFlow. The plan uses a fixed board palette (`PAL` in `view2d.js`) so exports look the same in any theme.
- Every source file starts with a `// filename:` header.

## Releasing

Bump `js/version.js`, `package.json`, and add a `## [x.y.z]` entry to `CHANGELOG.md`; `test/version.test.mjs` enforces they match. Push to `main`; the Pages workflow tests then deploys `index.html CHANGELOG.md .nojekyll css js fonts LICENSE`. A new top-level asset folder must be added to that copy line and to `APP_ROOTS` in `serve.py` and `pi/trackflow_pi.py`.

## Gotchas

- Geometry tolerances: closed ≤ 10 mm / 2°, near ≤ 30 mm / 4° (`closureOf`). Fitter and generator both rely on these.
- Overlap check skips samples closer than ~317 mm *along* the track so neighbours and tight hairpins don't false-positive.
- Drag-reshape refuses stretches with ramps or raised decks, and swaps hairpins / chicanes in the bent stretch for plain track (it says so in the toast).
- High-banked curves are plan-only; there is no 3D or elevation model.
- Pit lane side band is drawn but not overlap-checked.
- Compound parts (`segs`) are walked by `segsOf()`; `flip` reverses their segment order. Fixed-hand ones (`turn`) swap sku in `reverseChain` / `mirrorChain`.
- Elevation: each `ramp` part moves `z` by `RAMP_RISE` (half a deck). `findOverlaps` skips pairs whose decks differ by `CLEARANCE` (0.25, so only a ramp's foot collides; bridge parts and deck track run over track below). The loop must end at z 0.
- Shoulders (`kind: 'border'`) are never placed; `borderPlan()` counts them from `project.borders` and widens bbox / table checks by `BORDER_W` (99 mm, Carrera's real width). `shoulderRuns()` turns them into continuous runs for drawing, with end pieces (`BORDER_END`) tapering alongside the neighbouring track. End pieces are handed: one left + one right per run.
- Race state (`app.race`, `app.link`) lives outside the undo store on purpose; only `lib.race` (lap target, scale) is saved.
- The Pi relay is byte-for-byte: protocol stays in `js/cu.js`. `PiLink` auto-connects when `/pi/status` answers (never probed on github.io). Its state follows the Pi's own link state pushed over the socket.
- Web Bluetooth needs a user gesture and https or localhost; it is unavailable in headless Chrome and in sandboxed artifact previews, so test the real link on Pages.
