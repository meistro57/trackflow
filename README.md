# TrackFlow

**Carrera DIGITAL 132 layout planner** — same family as [RailFlow](https://github.com/meistro57/RailFlow) and [StairFlow](https://github.com/meistro57/StairFlow). A static web app that runs on GitHub Pages: no server, no build step, no dependencies.

- **Build** — snap real Carrera pieces together on a to-scale table. Every part shows *used / owned* from your shelf.
- **Trace & fit** — sketch the shape you want (or trace over a scaled photo of your room or a layout you like) and TrackFlow picks the pieces that follow it, then works the last few pieces to close the loop.
- **Generate** — random closed loops sized to your table, built only from what you own, with the Control Unit, lane changes and pit lane dropped into the straights.
- **Checks** — loop closure, track running over itself, hanging off the table, inventory shortages, missing Control Unit.
- **Summary** — lap length per lane, footprint, table use, parts used, and a *To buy* list in retail pack sizes.

## Run it

GitHub Pages: push to `main` and the workflow in `.github/workflows/pages.yml` tests and publishes the site. One-time: **Settings › Pages › Source: GitHub Actions**.

Locally (browsers block ES modules from `file://`):

```bash
python3 serve.py          # http://localhost:8093
npm test                  # Node 18+, no installs
```

Everything saves in the browser (localStorage). Move layouts with **Export › Layout file** and **File › Import layout file**; move your parts counts with **Inventory › Export shelf / Import shelf**.

## Part data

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

Track is 198 mm wide with lanes 100 mm apart. Not yet in the catalog: lane-change curves, crossings, chicanes, borders and bridges — add any of them as a **custom part** (straight length, or curve radius + angle) in Inventory.

A loop counts as **closed** within 10 mm and 2°, and **nearly closed** within 30 mm and 4° (joint play).

## How the smart parts work

- **Fitter** (`js/fit.js`) — resamples and smooths the trace, then runs a beam search binned by progress along the trace: each partial chain tries every allowed piece, the new end is projected back onto the trace, and squared deviation is the cost. Only the best few chains per stretch of trace survive. For a loop, the finish is scored on meeting the start, and a short depth-first *closer* swaps the last 0–6 pieces for up to 5 others to pull the gap shut.
- **Generator** (`js/generate.js`) — builds one random section that turns a net 360°/k and repeats it k times. That always lands exactly back on the start, so every candidate closes; candidates that overlap or leave the table are thrown out and the rest are scored for size, table use and variety. Freeform mode fits random blobs with the fitter instead. Same seed + same shelf = same layout.

See `AGENTS.md` for the code map and conventions.

## License

MIT. Barlow fonts under the SIL Open Font License (`fonts/OFL-LICENSE.txt`). Carrera is a trademark of Carrera Toys GmbH; TrackFlow is an unofficial fan tool.
