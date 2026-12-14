<div align="center">

# 🏁 TrackFlow

### DESIGN THE CIRCUIT. BUILD THE TRACK. RACE THE RESULT.

**An inventory-aware Carrera DIGITAL 132 and GO!!! layout planner built for slot-car enthusiasts.**

[![Launch TrackFlow](https://img.shields.io/badge/LAUNCH-TRACKFLOW-e53935?style=for-the-badge&logo=githubpages&logoColor=white)](https://meistro57.github.io/trackflow/)

[![Version](https://img.shields.io/github/package-json/v/meistro57/trackflow?style=flat-square&label=version&color=e53935)](https://github.com/meistro57/trackflow/blob/main/package.json)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![Stack](https://img.shields.io/badge/stack-vanilla%20JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](https://github.com/meistro57/trackflow)
[![Dependencies](https://img.shields.io/badge/runtime%20dependencies-0-brightgreen?style=flat-square)](package.json)

[Open the app](https://meistro57.github.io/trackflow/) · [Report an issue](https://github.com/meistro57/trackflow/issues) · [Changelog](CHANGELOG.md)

</div>

---

## From a box of track to a race-ready plan

You've got a pile of Carrera pieces, a table, and an idea for a great circuit. The trouble is figuring out whether it fits, whether the ends meet, and whether you actually own enough of the right pieces.

**TrackFlow brings the geometry, inventory and layout together in one browser-based workspace.** Design with real track dimensions, sketch a circuit and let the fitter find matching pieces, or generate layouts from your existing collection.

No account. No backend. No build step. No runtime dependencies.

## Choose your starting grid

| Mode | What it does |
| :--- | :--- |
| **🧩 Build** | Snap real Carrera pieces together on a scaled table. See used versus owned counts for every part. |
| **✏️ Trace & fit** | Sketch your desired circuit or trace over a scaled photo. TrackFlow selects matching pieces and attempts to close the loop. |
| **🖐️ Drag** | Grab any point on the track and pull it. The stretch around it is refit from the parts still on your shelf, and the rest of the loop stays put. |
| **🎲 Generate** | Explore random closed layouts sized to your table using your inventory, with Control Unit, lane changes and pit lane placement. Loops drive clockwise unless you pick counter-clockwise. |

## More than a drawing tool

| Capability | Benefit |
| :--- | :--- |
| **Two track systems** | Switch between Carrera DIGITAL / EVOLUTION (1:32) and GO!!! (1:43) in the top bar. Each keeps its own parts, shelf and layouts. |
| **Inventory shelf** | Track your collection and identify shortages before building. |
| **Geometry checks** | Check closure, overlaps, table boundaries, inventory shortages and missing Control Unit. |
| **Circuit statistics** | See lap length per lane, footprint, table utilisation and parts used. A gauge in the top bar shows what share of your shelf the layout uses. |
| **Shopping list** | Calculate missing pieces in retail pack sizes. |
| **Custom parts** | Add straight lengths or curved geometry to extend the catalogue. |
| **Engineering units** | Work in metric or feet and inches to 1/16". |
| **Portable layouts** | Export and import layouts and inventory independently. |

## Get on track

1. [Launch TrackFlow in your browser.](https://meistro57.github.io/trackflow/)
2. Pick your track system (DIGITAL / EVOLUTION or GO!!!), enter your table dimensions and populate your inventory — GO!!! owners can load a boxed starter set.
3. Build, trace or generate a circuit.
4. Review the geometry checks and parts summary.
5. Export your design or use the shopping list to plan your build.

Your layouts and inventory are stored locally in your browser. Use **Export › Layout file** and **File › Import layout file** to move a design; use **Inventory › Export shelf / Import shelf** to transfer your parts counts. Export backups before clearing browser data.

## Run locally

```bash
git clone https://github.com/meistro57/trackflow.git
cd trackflow
python3 serve.py
```

Open **http://localhost:8093**. Browsers restrict ES modules opened with `file://`, so use the local server rather than opening the HTML file directly.

Run the offline test suite with Node.js 18 or newer:

```bash
npm test
```

No npm dependency installation is required. GitHub Pages deployment uses `.github/workflows/pages.yml` to test and publish pushes to `main`. For a new fork, select **Settings › Pages › Source: GitHub Actions**.

## Race tab — live timing over AppConnect

Plug the Carrera **AppConnect** dongle (20030369) into the Control Unit, open TrackFlow in Chrome or Edge, go to **Race › Connect AppConnect** and pick `Control_Unit`. TrackFlow polls the Control Unit over Bluetooth LE and shows a live board: laps, last and best lap, gaps, fuel, start lights, and a winner when someone hits the lap target. **Start / Enter**, **Pace car / Esc** and **Reset race** press the Control Unit's buttons. If the layout on screen is the track you're racing, lap times are also shown as 1:32 (or 1:24) scale speeds.

- Works in Chrome / Edge on Android, Windows, macOS, ChromeOS and Linux (Web Bluetooth needs https — GitHub Pages is fine). Safari, iOS and Firefox don't ship Web Bluetooth; on iPhone a Web Bluetooth browser such as Bluefy may work.
- Close the official Carrera app first: the dongle talks to one device at a time.
- **Simulator** runs a fake four-car race through the same protocol code, so the tab can be tried without hardware.
- Protocol from [carreralib](https://github.com/tkem/carreralib) (MIT) — see `THIRD_PARTY.md`. Not an official Carrera product.

## Raspberry Pi — a standalone race station

A Raspberry Pi (3B+, 4 or 5; Raspberry Pi OS Bookworm or newer) can run TrackFlow on its own and talk to the AppConnect over **its own Bluetooth**. Chrome's Web Bluetooth is experimental on Linux, so the Pi doesn't rely on it: a small Python service (`pi/trackflow_pi.py`) serves the app and holds the Bluetooth link through BlueZ, and the Race tab talks to it over a local WebSocket.

```bash
git clone https://github.com/meistro57/trackflow.git
cd trackflow
./pi/install.sh --kiosk     # drop --kiosk if you don't want it full screen at login
```

Then any time you want the race screen:

```bash
runpi              # starts the service if needed and opens TrackFlow full screen
runpi --windowed   # same, in a normal window
runpi --stop       # close it and stop the service
```

Alt+F4 leaves the kiosk. `runpi` uses its own browser profile, so it opens full screen even if Chromium is already running. It works the same on a Linux laptop (Ubuntu, Pop!_OS and the like) using the laptop's Bluetooth.

- Installs `bluez`, a Python venv (bleak + aiohttp) and a `trackflow-pi` systemd service that starts at boot and restarts itself if it stops.
- With the Control Unit switched on and the AppConnect plugged in, the Pi finds the dongle and connects by itself, with no pairing dialog. If the link drops it reconnects. The Race tab shows **Connect Pi Bluetooth** and is already connected when you open it.
- `--kiosk` runs `runpi` at login, so the Pi boots straight into a full-screen timing board — a touchscreen makes a neat pit wall.
- Phones and laptops on the same network can open `http://<pi-address>:8093` to plan layouts or watch the timing board.
- Logs: `journalctl -u trackflow-pi -f`. Update: `git pull && sudo systemctl restart trackflow-pi`. Remove: `./pi/install.sh --uninstall` (service, kiosk launcher and `runpi`).
- Close the Carrera app on your phone first — the dongle talks to one device at a time.

## Part data

TrackFlow plans two Carrera track systems; the switch in the top bar picks one. Each has its own catalog, shelf and layouts, and a layout never mixes them.

### DIGITAL / EVOLUTION

Carrera's 1:24 / 1:32 system (DIGITAL 132, DIGITAL 124, EVOLUTION) shares one geometry. Internally TrackFlow works in millimetres, Carrera's own unit, and shows feet-inches to 1/16" (or metric).

| Part | Sku | Size |
|---|---|---|
| Standard straight | 20509 | 345 mm (1'-1 9/16") |
| Straight 1/3 · 1/4 | 20611 · 20612 | 115 mm · 86.25 mm |
| Curve 1/30° · 1/60° | 20577 · 20571 | R1, centerline radius 300 mm |
| Curve 2/30° | 20572 | R2, 500 mm |
| Curve 3/30° | 20573 | R3, 700 mm |
| Curve 4/15° | 20578 | R4, 900 mm |
| High-banked 1/30° … 4/15° | 20574 · 20575 · 20576 · 20579 | same plan footprint as the flat curves |
| Control Unit straight | 30352 | 345 mm |
| Lane change left · right · double | 30343 · 30345 · 30347 | 2 parts, 690 mm |
| Pit lane | 30356 | 1035 mm (replaces 3 straights) |
| Lane-change curve left in→out · left out→in | 30362 · 30363 | 2 parts: standard straight + R1 60° left |
| Lane-change curve right in→out · right out→in | 30364 · 30365 | 2 parts: standard straight + R1 60° right |
| Hairpin curve | 20613 | 3/4 straight + R1 180° + 3/4 straight; lanes pinch at the apex |
| Digital chicane · narrow section | 30373 · 20516 | 1035 mm · 690 mm straight footprint |
| Crossing ramp (bridge kit, 4 per pack) | 20587 | 345 mm; each ramp climbs or drops half a deck |

### GO!!! (1:43)

GO!!!, GO!!! Plus and DIGITAL 143 share one track: 114 mm wide, lanes 60 mm apart. Dimensions from [go143.de](https://www.go143.de/technische-daten-der-go/) and [gokarli.de](https://www.gokarli.de/FAQs), which agree.

| Part | Sku | Size |
|---|---|---|
| Standard straight · 1/2 · 1/3 | 61602 · 61656 · 61658 | 342 mm · 171 mm · 114 mm |
| Compensation straight | 61658-100 | 100 mm |
| Curve 1/90° · 1/45° | 61603 · 61611 | R1, centerline radius 171 mm |
| Curve 2/45° · 3/45° | 61617 · 61645 | R2 285 mm · R3 399 mm |
| Banked curve 1/45° · 2/45° | 61612 · 61646 | R1 · R2 footprint |
| Connecting section · lap counter | 61666 · 88107 | 114 mm (a 1/3 straight) |
| Lane change · narrow section | 61609 · 61610 | 228 mm |
| Lane change curve | 61655 | R1 90° footprint |

Starter sets (Inventory › Starter set): 62491 Nintendo Mario Kart and 61600 Extension Set 1, each with the retailer listing its contents came from. Loops (61613), flyovers, the crossing (61616) and the 61647 chicane aren't in the planner yet — there is no published plan geometry for them.
| Shoulders (counted, not placed) | 20560 · 20588 · 20589 · 20567 · 20561 · 20562 · 20563 · 20568 · 20565 · 20590 · 20551 · 20591 · 20592 · 20593 · 20598 | straight, curve outside/inside, banked 2/30 outside, end pieces |

Track is 198 mm wide with lanes 100 mm apart. Lane-change curves can be flipped to put the curve first. Two ramps up lift the track one deck; the checker lets track cross under a deck and flags a loop that doesn't come back down. Shoulders are worked out from the layout (*None / Curves only / All the way*) and land on the To buy list. Still not modelled: the four-part chicanes 30350/30351, pit-lane extension 30341 and bridge supports — add anything else as a **custom part** in Inventory.

A loop counts as **closed** within 10 mm and 2°, and **nearly closed** within 30 mm and 4° (joint play).

## How the smart parts work

- **Fitter** (`js/fit.js`) — resamples and smooths the trace, then runs a beam search binned by progress along the trace: each partial chain tries every allowed piece, the new end is projected back onto the trace, and squared deviation is the cost. Only the best few chains per stretch of trace survive. For a loop, the finish is scored on meeting the start, and a short depth-first *closer* swaps the last 0–6 pieces for up to 5 others to pull the gap shut.
- **Drag to reshape** (`js/reshape.js`) — finds the grab point's position along the track and bends the centerline toward the cursor with a smooth bump that fades out either side. Only the pieces under the bump are refit, with the fitter pinned to the entry pose of the first one and required to land on the exit pose of the last, using what's left on the shelf after the untouched pieces are counted. A small per-piece cost keeps it from stacking up short parts. If it can't land, the bump widens and it tries again. Loops are rotated so the window never wraps, then rotated back so start/finish stays put; Control Unit, lane changes and pit lane in the bent stretch are dropped back onto straight runs.
- **Generator** (`js/generate.js`) — builds one random section that turns a net 360°/k and repeats it k times. That always lands exactly back on the start, so every candidate closes; candidates that overlap or leave the table are thrown out and the rest are scored for size, table use and variety. Freeform mode fits random blobs with the fitter instead. Same seed + same shelf = same layout.

See `AGENTS.md` for the code map and conventions.

## Built in the Flow family

Different projects, one engineering philosophy: make geometry useful, make constraints visible, and make the tool easy to use.

| Project | Focus |
| :--- | :--- |
| [RailFlow](https://github.com/meistro57/RailFlow) | Railing design |
| [StairFlow](https://github.com/meistro57/StairFlow) | Stair design |
| **TrackFlow** | Slot-car circuit planning |

## Feedback & contributions

Found a missing part, a geometry problem, or an idea for the next release? [Open a GitHub issue](https://github.com/meistro57/trackflow/issues). Include the app version, relevant part numbers or dimensions, and an exported layout where useful.

The catalogues cover Carrera's shared DIGITAL 132 / DIGITAL 124 / EVOLUTION geometry and the 1:43 GO!!! track. A boxed GO!!! set you'd like added? Open an issue with its product number and a link to its contents. Custom parts and planning checks are not a substitute for measuring actual pieces and confirming physical fit, especially with older track systems and special pieces.

## License

MIT. Barlow fonts under the SIL Open Font License (`fonts/OFL-LICENSE.txt`). Carrera is a trademark of Carrera Toys GmbH; TrackFlow is an unofficial fan tool.

---

<div align="center">

**Designed for the workbench. Built for the starting grid.**

[🏁 Launch TrackFlow](https://meistro57.github.io/trackflow/)

</div>
