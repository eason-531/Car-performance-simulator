# Live Drive dashboard regressions (December 1 preview): comparison and fixes

Fix: `adcf612` on `claude/awesome-davinci-bkozgb`, stacked on PR #18 (`claude/cool-goodall-g1pgbu`, head `f71494e`).

## Builds compared

| Role | Commit | What it is |
| --- | --- | --- |
| Single-dashboard baseline | `3ec9006` (main) | One dashboard: SVG `ArcGauge` dials (needle computed from the exact angle) and the canvas road strip. PR #18's base. |
| December 1 preview | `f71494e` (PR #18 head; source identical to its tested `77b2f61`) | Five swipeable clusters. The deployment in the recordings (`car-performance-simulator-124lw5879-eason531.vercel.app`) is behind Vercel sign-in, so its commit could not be read directly. PR #18 is the only branch with the five-layout cluster, and both of its deployments (`6d09157`, `f71494e`) have the same source. A build of `f71494e` reproduces the recordings' screens state for state. |
| Fix | `adcf612` | This branch. |

All comparisons use the same car (Cadillac CT5-V Blackwing, plus the Lexus IS 200t as a second paddle car), the same scripted input, the same traffic mode and seed, the same viewport (1133×744 CSS px unless stated), and the same browser: Chromium 158.0.8127.36 headless (Playwright 1.63.0) with touch emulation, production builds.

## What the recordings show

The three screen recordings are HEVC, 1620×2160 stored rotated −90°, with variable frame timing on a 1/60 s grid (not 30 fps). In 13-23-43 the dashboard repaints about every 33 ms (17/33/50 ms pattern). A 60 Hz screen recording does not establish the iPad panel's refresh rate.

- **13-23-43, large tach (layout 3 of 5).** Frame-by-frame measurement (dial centre fitted to the blue arc; needle angle from its pixels):
  - The fill's visible end leads the needle's centre by a median of 2.4°. A round cap of 5.5 units at radius 160 is 2.0°.
  - While the fill advances a uniform +1.9° per repaint, the needle direction moves +3.2°, +3.2°, then −0.5°.
  - At 5.05 s the value rises 1.2° across 50.6° and the needle swings 2.3° backwards. 50.6° is a polyline vertex: 9 × 270°/48.
  - With the fill steady (4.85–5.0 s) the needle is steady too. So the needle direction is quantised to polyline segments.
- **IMG_1614 (digital layout).** The bar fill's round cap runs 9 units past the white marker.
- **IMG_1613 (angular layout, 83 km/h).** The labels either side of the sharp corners (160/200 km/h, 3/4 ×1000 rpm) converge inside the corner.
- **IMG_1615, 13-26-26, 13-27-08 (adaptive-cruise layout).**
  - Queue icons overlap.
  - At 0:00–0:03 of 13-27-08, boxes stay beside the player's car for 3 s while speed rises from 8 to 18 km/h. The road strip in the same frames shows nothing beside the player; its nearest adjacent-lane cars are 9–50 m ahead.
  - Large boxes pile up at the horizon.
  - The strip is a canvas, and it is correct in every frame. The ACC view drew one SVG `<rect>` per car, inserted and removed every frame inside a clip-path group. That is the pattern PR #12 replaced in the strip after iPad Safari painted SVG car bodies from earlier frames. In Chromium the ACC view's SVG attributes were always correct (0 mismatches in 1,175 frames), but the projection itself had defects (below).

## The three runs

`node scripts/cluster-review/gauge-check.mjs` runs the same scripted drive on each build, at simulated 60 Hz:

1. Full throttle from rest through upshifts.
2. Braking.
3. Throttle reapplied.
4. Coast.
5. Conventional cruise at a set speed (steady input).
6. Manual paddle shifts.

After every drawn frame it reads the value the frame rendered (the scale's `role="meter"` `aria-valuenow`) and the drawn geometry. Errors are in scale units: rpm for the tach, km/h for speed. "Fill end" is where the fill visibly ends, including its stroke cap.

| Run | Needle position | Needle direction | Fill end | Fill vs needle | Needle wobble at steady cruise |
| --- | --- | --- | --- | --- | --- |
| Baseline `3ec9006`, one dashboard | 0 | 0° | +56 rpm (round cap; the needle stops 12 units inside the arc, so the two never meet) | — | 0° |
| Preview, layout held (5 layouts) | ≤ 1.4 rpm | p95 2.6–3.7°, max 3.1° on dials, 21° through the angular bend | +37 to +121 rpm; +2.0 to +8.9 km/h | 40–121 rpm | **5.57°** (dials) |
| Preview, swiping (plain, interrupted, reversed) | ≤ 1.3 rpm | max 2.9° | up to +109 rpm | up to 109 rpm | — |
| Fix, layout held (5 layouts × 60/120/144 Hz × steady/jittered; 2 cars) | ≤ 0.97 rpm | ≤ 0.26° (tach) | ≤ 0.99 rpm; ≤ 0.06 km/h | ≤ 0.18 rpm | ≤ 0.07° |
| Fix, swiping (same displays; 2 cars) | ≤ 0.92 rpm | ≤ 0.34° | ≤ 0.88 rpm | ≤ 0.18 rpm | — |

In every swipe run the live values changed in every frame drawn while the cluster moved (201–630 frames per run). The cluster position followed the finger and then the spring with no jump.

**Where agreement is first lost.** The simulation snapshot, the rendered value and the pointer's position along the scale agree to under 1 rpm in both builds. The first disagreement is in the drawing geometry:

- the needle's direction comes from one polyline segment;
- the fill's visible end includes its round cap.

Neither depends on the frame rate. The baseline computed its needle from the exact angle and kept the needle off the arc. The measurement tool's own resolution is about 0.6° near the ends of small dials, because it reads the track path rounded to 0.1 unit; the unit tests use exact points.

## Fixes

| Defect | Cause | Fix |
| --- | --- | --- |
| Needle points off its value and snaps at vertices, also at steady input | `pointAt` returned the segment's normal | Normal interpolated between the vertices' smooth normals; second-order difference at the scale ends (`geometry.ts`) |
| Fill runs past the needle or marker (IMG_1614, 13-23-43) | `stroke-linecap: round` on the fill | Butt caps; the fill's end is cut along the needle's own line (`valuePath`); the track is butt-capped too |
| Labels crowd at the angular bends (IMG_1613) | Sharp corners: labels on the inside converge | 160-unit rounded bends (legs stay straight); labels placed per tick (`labels.ts`); every second label fades by measured spacing only where a scale would still crowd (EV power to 1500 kW on a dial) — a continuous function, so nothing pops mid-transition |
| ACC cars beside the player that are ahead of it; queues overlapping; horizon pile-up; flashing at 130 m; out-of-range target missing | Player's car drawn ~10 m forward (depth clamped at 0); fixed icons ~10 m deep; hard cut at 130 m; bracket hidden past 130 m; per-car SVG rects | Canvas painted each frame from one scene (`laneView.ts`). Cars span rear to front bumper in their lane; the player's car ends at distance 0; position-based fade over the last 22 m; lead highlighted by id; lane markings move with distance driven; target past the road marked at its far end |
| Set speed competes with actual speed | 56 vs 66 units | 44 units, green while active |
| Blank ACC field saved the 5 m minimum (Codex P2) | `Number('')` is 0 | Empty, whitespace or non-numeric text never saves; blur shows the saved value; steps start from it |

## Adaptive-cruise lane view

`node scripts/cluster-review/acc-lane-check.mjs`: Cadillac, adaptive-cruise layout, Auto Drive, 30 s per run, sampled every 100 ms. Each drawn car is matched to the road strip's scene (the simulation's ids, bumpers and lanes). The preview is measured through its SVG rects (`--legacy`).

| Per run | Stop-and-go | Mid traffic | Mid, custom 250 m | Heavy | Cut-in |
| --- | --- | --- | --- | --- | --- |
| Overlapping bodies (sim cars not overlapping): before → after | 1,403 → 0 | 0 → 0 | 0 → 0 | 0 → 0 | 0 → 0 |
| Car drawn level with the player while ahead of it | 84 → 0 | 13 → 0 | 14 → 0 | 11 → 0 | 0 → 0 |
| Far-end pop-in/out (flashing) | 0 → 0 | 6 → 0 | 6 → 0 | 5 → 0 | 1 → 0 |
| Target beyond the drawn road unmarked (frames) | — | — | 292 → 0 | — | — |
| Fix: unknown / misplaced / missing cars, wrong lead, off road | 0 | 0 | 0 | 0 | 0 |

## Captures (matched: same car, input, traffic seed; ACC on a virtual clock, so both builds show the same simulation state)

Angular layout at 81 km/h, cruise held:

![Angular layout labels](angular-labels.png)

Digital bar marker (IMG_1614) and the large tach's needle:

![Bar marker](bar-marker.png)

![Tach needle](tach-needle.png)

Adaptive cruise, stop-and-go (16 s): queues keep their gaps; the lead at 8 m is beyond the 7 m target, with the measured gap as the band:

![Stop and go](acc-stop-and-go.png)

Adaptive cruise, a truck whose rear is 0.9 m ahead of the player (strip below): before, it was drawn level with the player's car:

![Car just ahead](acc-car-just-ahead.png)

Custom 250 m target (beyond the 130 m road): before, no bracket; after, a dashed bracket with an arrow at the far end:

![Target beyond the road](acc-target-beyond-road.png)

Set speed against actual speed with cruise set:

![Set speed](acc-cruise-set-speed.png)

Baseline single dashboard (`3ec9006`) at the same speed, for reference:

![Baseline](baseline-single-dashboard-3ec9006.png)

Regenerate:

```
npm run build
node scripts/cluster-review/compare-captures.mjs --root <build> --out <dir>
node scripts/cluster-review/acc-captures.mjs --root <build> --out <dir>
```

## Other checks on `adcf612`

- **Transitions.** `node scripts/cluster-review/motion-check.mjs`: 32/32 at simulated 60/120/144 Hz, steady and with ±35 % jitter and 15 % dropped frames, plus reduced motion.
  - Settle times: next 624–652 ms, swipe 579–596 ms, rapid swipes 615–624 ms, reversal 590–608 ms, interrupted 633–659 ms.
  - Jump ratio ≤ 0.5.
- **Viewports.** `node scripts/cluster-review/viewport-check.mjs --car <id>` for the Cadillac and the Lexus: 66/66 each. That covers 5 layouts × Auto Drive off/on × 1024×768, 1133×744, 768×1024, 744×1133, 1280×800 and 1440×900, plus touch:
  - Both paddles are inside the viewport and hit-testable everywhere. Paddle bottoms are at 665 px (1024×768) and 646 px (1133×744).
  - Smallest cluster text is 10.1 px and 9.4 px at those two sizes.
  - A touch swipe switches layout; a vertical drag scrolls the page.
- **Gap settings across cars.** In the browser, these carry over between the Cadillac and the Lexus and across a reload: custom 40 m, preset 3 bars, custom 3.4 s and Default. Reset to Default keeps the saved custom gap, and an emptied field saves nothing.
- **Frame cost.** At 4× CPU throttle, the baseline and the preview both hold 60 fps: layout 3 of 5, the adaptive-cruise layout in heavy and stuck traffic, and while swiping. No render-cost regression was found, so the ~30 Hz repaint in the recordings is not explained here.

## Not verified here

- **Native iPad Safari.** WebKit is not installed in this environment and no device was attached. Everything above is Chromium with touch emulation. In particular, the iPad-only repaint of stale SVG car bodies is inferred from the recordings and the PR #12 precedent; Chromium does not reproduce it. The canvas lane view removes that mechanism; the owner should confirm it on the iPad.
- **Real 120 Hz (ProMotion) and 144 Hz hardware.** These rates were simulated only.
- **Why the iPad repainted at ~30 Hz** in 13-23-43 (Low Power Mode, for example) is not established.
- **PR #18's other Codex findings are untouched here:**
  - P2 `acc_gap_mode_switch_braking_step`, P2 `acc_queued_gap_uses_later_choice`: controller and scheduler, not the dashboard;
  - P3 `acc_default_fingerprints_depend_on_node_runtime`.
