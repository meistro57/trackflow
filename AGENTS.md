# AGENTS.md

TrackFlow is a static, local-first Carrera DIGITAL 132 slot-car layout planner for GitHub Pages: plain ES modules, no bundler, no server, no npm dependencies.

## Commands

| Task | Command |
|---|---|
| Run every test | `npm test` (`node --test test/*.test.mjs`, ~20 s) |
| One test file | `node --test test/fit.test.mjs` |
| Serve locally | `python3 serve.py` (port 8093, walks forward if busy) |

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
| `js/parts.js` | Carrera catalog (mm), groups, starter inventory, `partIndex(custom)`, `partLen`, `dirMode`, compound `segs`, `BORDER_MAP`. |
| `js/geometry.js` | Pose math (`poseAlong`, `applyPiece`), `chain`, `resolveLayout`, overlap + off-table checks, `layoutIssues`, `centerStart`. Pure. |
| `js/ops.js` | Whole-layout edits: `rotateChainTo`, `reverseChain`, `mirrorChain`, `applySpecials` (CU / lane change / pit into straight runs). Pure. |
| `js/fit.js` | `prepareTrace`, `fitTrace` (progress-binned beam search), `closeLoop`. Pure. |
| `js/generate.js` | `generateLayout` (k-fold symmetric + freeform), seeded `mulberry32`. Pure. |
| `js/cu.js` | Control Unit protocol: command encoders, `parsePoll`, AppConnect `normalize`, BLE UUIDs. Pure; frames byte-checked against carreralib in `test/race.test.mjs`. |
| `js/race.js` | Lap timing from timer events: `newRace`, `onEvent`, `standings`, `scaleMph`. Pure. |
| `js/ble.js` | `AppConnectLink` (Web Bluetooth, one request in flight, poll loop) and `SimLink` (fake CU speaking real frames). Browser only. |
| `js/state.js` | `newProject`, `defaultLib`, normalizers, undo/redo store. |
| `js/storage.js` | localStorage: `tf.lib`, `tf.current`, `tf.index`, `tf.p.<id>`. Drops the background image if quota is hit. |
| `js/view2d.js` | `drawPlan`, `planSVG`, `View2D` (pan, wheel, pinch, select, move, trace). |
| `js/ui/` | `panels.js` (Build / Trace / Generate / Race), `race.js` (Race tab), `summary.js`, `inventory.js`, `dialogs.js`, `icons.js`. |
| `js/main.js` | Wiring, actions (`app.insert`, `app.runFit`, `app.runGenerate`, …), menus, export, keys. |

## Conventions

- **Millimetres inside, display outside.** `len()` formats (ft-in to 1/16" or metric); `parseLen()` reads loose input. Never store display strings.
- World coords: x right, y up, heading `h` radians CCW. The SVG flips y. Curves: `dir: 'L'` turns CCW.
- A layout is `{ start, pieces: [{ sku, dir, flip? }] }` — a single chain. `dir` is `L`/`R` for turns, `U`/`D` for ramps. Geometry downstream of an inserted piece moves; that is how real track behaves.
- Pure modules (`parts`, `geometry`, `ops`, `fit`, `generate`, `util`, `state`) must not touch the DOM; tests import them directly.
- New project fields go in `newProject()`; `normalizeProject()` deep-merges old files onto defaults so they keep loading.
- Digital hardware is only ever swapped in for runs of standard straights of equal total length (CU = 1, lane change = 2, pit lane = 3), so it never changes geometry.
- Generator reproducibility depends on a fixed `attempts` count, not wall time. Keep it that way.
- One CSS file (`css/app.css`) with `light-dark()` tokens shared with RailFlow/StairFlow. The plan uses a fixed board palette (`PAL` in `view2d.js`) so exports look the same in any theme.
- Every source file starts with a `// filename:` header.

## Releasing

Bump `js/version.js`, `package.json`, and add a `## [x.y.z]` entry to `CHANGELOG.md`; `test/version.test.mjs` enforces they match. Push to `main`; the Pages workflow tests then deploys `index.html CHANGELOG.md .nojekyll css js fonts LICENSE`. A new top-level asset folder must be added to that copy line and to `APP_ROOTS` in `serve.py`.

## Gotchas

- Geometry tolerances: closed ≤ 10 mm / 2°, near ≤ 30 mm / 4° (`closureOf`). Fitter and generator both rely on these.
- Overlap check skips samples closer than ~317 mm *along* the track so neighbours and tight hairpins don't false-positive.
- High-banked curves are plan-only; there is no 3D or elevation model.
- Pit lane side band is drawn but not overlap-checked.
- Compound parts (`segs`) are walked by `segsOf()`; `flip` reverses their segment order. Fixed-hand ones (`turn`) swap sku in `reverseChain` / `mirrorChain`.
- Elevation: each `ramp` part moves `z` by `RAMP_RISE` (half a deck). `findOverlaps` skips pairs whose decks differ by `CLEARANCE` (0.65). The loop must end at z 0.
- Shoulders (`kind: 'border'`) are never placed; `borderPlan()` counts them from `project.borders` and widens bbox / table checks by `BORDER_W`.
- Race state (`app.race`, `app.link`) lives outside the undo store on purpose; only `lib.race` (lap target, scale) is saved.
- Web Bluetooth needs a user gesture and https or localhost; it is unavailable in headless Chrome and in sandboxed artifact previews, so test the real link on Pages.
