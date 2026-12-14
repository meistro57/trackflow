# TrackFlow changelog

All notable changes. Versions follow semantic versioning (see `js/version.js`).

## [1.4.0] - 2026-12-14

### Added
- Carrera GO!!! (1:43) track system (#2). A **DIGITAL / EVOLUTION · GO!!!** switch in the top bar picks the system; the active one is highlighted. GO!!! has its own catalog to published dimensions (114 mm track, lanes 60 mm apart, 342 mm straight, R1/R2/R3 curves at 171/285/399 mm centerline), its own shelf and its own layouts. Snapping, lap lengths per lane, table fit, loop closure, the fitter, the generator and drag-reshape all work on GO!!! track.
- GO!!! starter sets: Inventory › Starter set lets you pick a boxed set by name or product number (62491 Nintendo Mario Kart, 61600 Extension Set 1), preview its track pieces and quantities, then add them to the shelf or replace it. Each set links the listing its contents came from; loops, flyovers and crossings in a box are listed but not added, since there is no plan geometry for them yet.
- The generator and fitter drop the GO!!! connecting section (61666) and lane changes (61609, or the 61655 lane change curve in place of a 1/90° curve) into straight track of the same length, padding with 1/3 straights so the shape never moves.
- A check flags pieces that belong to the other track system instead of drawing them with the wrong geometry.

### Changed
- Every layout now saves its track system. Older layouts and shelves have none and open as DIGITAL exactly as before; your DIGITAL shelf is untouched, and a GO!!! shelf is added next to it.
- Switching systems never converts track: the open layout is saved to Open… and the last layout of the other system comes back (or a starter loop from that system's shelf). Shelf exports carry their system and only import into the same one.
- The Race tab and shoulders are DIGITAL-only and hide in GO!!! mode.

## [1.3.2] - 2026-12-13

### Changed
- New layouts drive clockwise by default — the starter loop, generated loops (symmetric and freeform) and every alternative in the strip. A Direction switch on the Generate tab picks counter-clockwise instead. Same shapes as before, driven the other way, so an old seed gives the same track reversed. Layouts you already have are untouched; **Reverse** on the Build tab still flips one.

## [1.3.1] - 2026-12-13

### Added
- `runpi`: one command on the Pi (or a Linux laptop) that starts the TrackFlow service if it isn't running and opens it full screen, in its own browser profile so it works even with Chromium already open. `--windowed` for a normal window, `--stop` to close it and stop the service. `pi/install.sh` puts it on your PATH, and `--kiosk` now runs it at login.

## [1.3.0] - 2026-12-13

### Added
- Drag tool (D): grab any point on the track and pull it. A dashed preview follows the cursor; on release the stretch around the grab point is refit from parts still on your shelf, landing exactly on the next untouched piece so the rest of the loop and the start/finish line stay put. Control Unit, lane changes and pit lane in that stretch are put back on straight runs. (#1)
- Shelf gauge in the top bar beside the lap length: the share of your owned track parts this layout uses. It turns red when the layout needs more than you own, and green when every part is used. Click it to open Inventory. Hidden in unlimited mode.
- Raspberry Pi race station (`pi/`): a service that serves TrackFlow and talks to the AppConnect over the Pi's own Bluetooth (BlueZ — no browser flag), reconnecting by itself. `pi/install.sh` sets up the venv and a `trackflow-pi` boot service, and with `--kiosk` opens it full screen at login. The Race tab finds the Pi and connects on its own; phones on the network can watch.
- The fitter can pin the start pose and a target end pose, and can be told to prefer fewer, longer pieces.

### Changed
- Shoulders are drawn the real shape: 99 mm of grey run-off with a red/white kerb on the track edge, full width over each bordered piece, and an end piece tapering it off beside the next track. Table fit and footprint use the real width. The parts list splits end pieces into left and right (one of each per run).
- Bridges: crossing ramps and track riding a deck between them can now pass over track below anywhere except the foot of a ramp, so long bridges with straights or curves on top check out clean. Ramp chevrons point the way the cars drive — green uphill, orange downhill.

## [1.2.0] - 2026-12-10

### Added
- Race tab: connect to the Control Unit through the Carrera AppConnect Bluetooth dongle (Web Bluetooth, Chrome / Edge) and get live lap timing — laps, last, best, gaps, fuel, start lights, lap target and winner.
- Start / Enter, Pace car / Esc and Reset race press the Control Unit's buttons from the app.
- Lap times turn into 1:32 or 1:24 scale speeds using the current layout's lap length.
- Simulator: a fake four-car race through the same protocol code, for trying the tab without hardware.
- Control Unit protocol module, byte-checked against carreralib (MIT, see THIRD_PARTY.md).

## [1.1.0] - 2026-12-07

### Added
- Lane-change curves 30362 / 30363 / 30364 / 30365 (straight + R1 60°; Flip puts the curve first). The generator and fitter can drop them in where a straight meets an R1 60° curve.
- Hairpin curve 20613, digital chicane 30373 and narrow section 20516, drawn with the lanes pinching together.
- Crossing ramps 20587 with deck heights: two up and two down make a bridge another track can pass under. New checks for a loop that ends at a different height or dips below the table; pieces up on supports are counted.
- Shoulders: None / Curves only / All the way on the Build tab. Straight, curve outside/inside, banked 2/30 outside and end pieces are counted from the layout, drawn as red/white curbs, and added to the To buy list.
- Compound parts in the engine (several segments per piece), with reverse and mirror swapping left/right lane-change curves correctly.

### Fixed
- A loop that only nearly closes no longer flags its first and last pieces as overlapping.

## [1.0.0] - 2026-12-05

### Added
- To-scale plan of Carrera DIGITAL 132 / 124 / EVOLUTION track on a sized table, with grid, lanes, joints, direction arrows and start/finish line.
- Parts library: straights (1/1, 1/3, 1/4), curves R1–R4 (1/30°, 1/60°, 2/30°, 3/30°, 4/15°), high-banked curves, Control Unit straight, lane changes (left, right, double), pit lane.
- Inventory with used / owned counts on every part, starter-set preset, unlimited planning mode, custom parts, shelf import/export.
- Trace & fit: draw a path (or trace over a scaled photo) and the fitter picks a chain of real pieces, then tries to shut the loop.
- Random generator: 2/3/4-fold symmetric loops that always close, plus freeform; respects inventory and table size; drops in Control Unit, lane changes and pit lanes; alternatives strip; reproducible seeds.
- Checks: loop closure, self-overlap, off-table, inventory shortages, Control Unit / lane change / pit lane sanity.
- Summary: lap length per lane, footprint, table use, parts used, shopping list in retail packs.
- Export: SVG, PNG, parts CSV, layout JSON, print sheet. Undo/redo, autosave, saved layouts list.
- Feet-inches (1/16") or metric display.
