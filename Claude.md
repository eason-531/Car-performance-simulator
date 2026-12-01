# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/awesome-davinci-bkozgb (fast-forwarded to origin/claude/cool-goodall-g1pgbu f71494e = PR #18 head; log cleared per Rule 3; PR #18's own log is on its branch)
pr_base: claude/cool-goodall-g1pgbu (stacked on PR #18, which is open/draft and not on main); merge PR #18 first or retarget to main (then this PR also carries PR #18)
scope: Live Drive dashboard regressions reported from the December 1 preview (iPad Safari): (1) gauge needle/marker vs value fill, (2) angular-layout label crowding, (3) adaptive-cruise lane view traffic rendering; plus ACC page blank-input bug (Codex P2) and out-of-range target (Codex P3) from PR #18's Codex.md
inputs:
  owner_evidence: IMG_1613 (angular layout 83 km/h, labels 160/200 and 3/4 at bends), IMG_1614 (digital bar fill past marker), IMG_1615 (ACC horizon pile-up/overlap/spill), ScreenRecording 13-23-43 (Cadillac layout 2, 0:01.1-0:02.1 needle vs arc, 0:04.6-0:05.6 brake/reapply), 13-26-26 (ACC stop-and-go 0:00-0:02.5), 13-27-08 (ACC following 20-31 km/h 0:04-0:08)
  recordings_format: HEVC 1620x2160 display-matrix -90 deg, VFR pts on 1/60 s grid (avg 50.7-60 fps; not 30 fps); 13-23-43 repaint cadence 17/33/50 ms (~30 Hz); cannot establish panel refresh rate
  preview_commit: deployment car-performance-simulator-124lw5879-eason531.vercel.app behind Vercel SSO (302 to sso-api; nonexistent id -> 404) -> not readable; only branch with 5-layout cluster = PR #18; its Vercel deployments: 6d09157 (DdpMGXoff5c...) and f71494e (5WcWQQFvrqrq...), src identical (f71494e changes Codex.md only; tested code 77b2f61) -> preview = f71494e; build of f71494e reproduces recording screens (ACC view geometry, needle behaviour)
  baseline: 3ec9006 (main, PR #18 base): ArcGauge SVG dials (needle from exact polar angle, needle R-34..R-6 inside value arc R+6, round caps), canvas road strip (PR #12 9d52525 moved strip from SVG because iPad Safari painted SVG car bodies from stale frames)
  devices: no attached computer (list_computer_folders empty); WebKit not installed (Playwright Chromium only; reinstall forbidden) -> native iPad Safari not run
commits:
  - adcf612: code + tests + scripts + README
  - (this commit): Claude.md, docs/cluster-review/dashboard-fixes/{README.md, 8 PNG}, docs/cluster-review/README.md link

evidence_analysis:
  13-23-43_tach (python, circle fit on blue px: centre 299.7,277.7 r 187.2 px in crop; needle = white px annulus 0.52-0.66 r): fill end leads needle centre median 2.4 deg (round cap 5.5 u / r 160 = 2.0 deg); fill +1.9 deg per repaint uniform, needle +3.2,+3.2,-0.5 deg pattern; 5.05 s value +1.2 deg across 50.6 deg (= vertex 9 of 48 x 5.625 deg) -> needle -2.3 deg; steady fill 4.85-5.0 s -> needle steady => segment-normal quantisation
  acc_recordings: 13-27-08 0:00-0:03 boxes beside own car static-ish while 8->18 km/h; strip same frames: no adjacent car within ~9-50 m -> not explainable by projection alone; matches PR #12 stale-SVG-body precedent (one <rect> per car inserted/removed per frame inside clip-path g); Chromium: SVG attrs match formula 0 mismatches / 1175 frames (mid) -> WebKit-only paint staleness inferred, not reproduced here
  three_runs (scripts/cluster-review/gauge-check.mjs, Cadillac, 1133x744, scripted drive: WOT launch+upshifts, brake, reapply, coast, cruise SET steady, paddles e,e,q,q,q):
    baseline_3ec9006: needle pos 0, dir 0 deg, fill end +56.5 rpm (round cap; needle off arc), steady wobble 0
    preview_fixed_layout_60Hz: L0 fill +39.7..40.7 rpm dir p95 2.70 max 3.03 wobble 5.568; L1 fill +105..121 dir max 21.0 (bend) speed fill +5.4..8.9 km/h; L2 fill +51.2..52.1 dir max 2.87 wobble 5.571; L3 fill +73.2..74.0 (IMG_1614: 9 u cap on 860 u bar); L4 ring fill +37..39 speed dir max 3.08
    preview_swipe_60Hz: fill p95 105 max 109 rpm, dir max 2.87, live values 240/240 moving frames, position follows finger (max 0.074 layouts per touch step)
    first_divergence: drawing geometry (segment normal; round cap); sim snapshot -> aria-valuenow -> pointer position agree < 1.4 rpm in both builds; refresh-rate independent
  perf (4x CPU throttle, DPR 2, real rAF): old L2 59.7 fps, new L2 60.0, new L2 swiping 58.6, old heavy 59.2, new ACC heavy 60.0, new ACC stuck 59.8 -> no render-cost regression found; iPad ~30 Hz repaint unexplained (not verifiable here)

changes:
  geometry.ts:
    pointAt: normal = nlerp of vertex tangents (central diff; second-order one-sided -3p0+4p1-p2 / 3pN-4pN-1+pN-2 at ends) between vertices i,i+1 by u; point stays on polyline (fill end); fallback to segment dir if tangents cancel
    valuePath(p,f0,f1): fill path with lead-in/out of min(1, len/3) u along smooth tangent at each end (butt cap square to needle line), interior vertices within lead dropped (no doubling back), 2-decimal coords; '' when |f1-f0| < 1e-5
    poly(corners, radius): optional fillet per interior corner (tangent length min(r tan(theta/2), half legs), arc sampled every 0.05 rad), then equal-arc-length resample (N=49)
  labels.ts (new): placeLabels(g, scale) -> per major: value, text, x/y = pointAt + n*side*label, box w = chars*0.62*size, h = 0.8*size; strides from label nearest 0; sep = max(|dx|-(w1+w2)/2, |dy|-(h1+h2)/2); keep(sep)=smoothstep((sep-0.15em)/(0.25em)); odd labels min(o2,o4), k%4==2 labels o4 (o2 from stride-1 min sep, o4 from stride-2)
  layouts.ts: bar(corners, side, o, radius); wing speed/drive radius WING_BEND 160 (Cadillac 360/40 wing: min sep 6.9 u >= 0.4 em -> all labels shown; before fillet 160/200 sep 4.5 at r120, sharp corner overlapping); ACC set text 56 -> 44 at (850,96)
  Cluster.tsx: ScaleStatic labels from placeLabels (opacity = labelOpacity*l.opacity); ScaleLive fill = valuePath; needle coords 2 decimals; LaneView SVG removed -> LaneCanvas (canvas.cluster__lane inset 0 under main svg, backing = client*dpr (max 3), transform fits 1000x360 like viewBox meet; repaint every render via useLayoutEffect; clear once when lane hidden; canvas.laneScene exposed) + LaneNote (SVG text: Lane clear / Traffic off / Lead N m ahead when gap >= 130); screen rect moved to back svg (.cluster__svg--back) under canvas; ClusterData.acc.distanceM
  laneView.ts (new): LANE_RANGE_M 130, LANE_BEHIND_M 4.7+1.5, LANE_FADE_M 22, z=((d+B)/(R+B))^0.45, y=bottom-(bottom-top)z (top b.y-h/2+34, bottom b.y+h/2-6), sc=1-0.76z, x=b.x+(lat-pLat)*(w/3.1)*sc; bodies = quads rear..front clipped to [-B,R] half widths car .27 van .29 truck .35 own .27 lanes; roof quad 28%..70% length x0.72 width; alpha laneFade(rear)=smoothstep((R-rear)/22), skip <=0.002; sorted far->near, own last; lead role by lead.id (+cutIn); band own front (0) -> lead rear (min R), +-0.2 lane; target bracket at targetM (in force) or dashed + chevron at R when > R; edges -0.5/2.5; dashes period 12 m length 6 m at road positions (distanceM); own lane = round(lat); paintLane(LanePainter) save/clip/restore, setLineDash reset
  global.css: .cluster__value/.cluster__track stroke-linecap butt; .cluster__lane absolute inset 0 pointer-events none; removed SVG lane/car/band/target rules
  DriveView.tsx: acc.distanceM = s.distanceM
  AccView.tsx: parsed = NaN for blank/whitespace (was Number('')=0 -> 5 m saved); invalid = normalised===null; candidate null when invalid; blur with invalid -> setDraft(null) (shows saved); step base = saved when invalid
  README.md: Live drive paragraph (pointer/fill, rounded bends, canvas lane view); commands table (gauge-check, acc-lane-check, compare-captures)
  scripts/cluster-review: gauge-check.mjs (new), acc-lane-check.mjs (new, --legacy for SVG build), compare-captures.mjs (new), acc-captures.mjs (new, Playwright clock install+pauseAt, 1/60 s runFor -> identical sim state across builds), viewport-check.mjs (--car, --port)
  physics/controller: unchanged

verification:
  tested_sha: adcf612 (code); browser runs on production build of the working tree identical to adcf612 except one comment in labels.ts (built by npm run check before commit); final npm run check rerun at adcf612
  npm_ci: done (session start)
  npm_run_check@adcf612: see check_final below
  npm_run_check_pre_commit: PASS 53 files passed + 1 skipped / 1654 tests passed + 1 skipped (PR #18 77b2f61: 50 files / 1630), typecheck, lint, vite build (pre-existing chunk-size warning)
  git_diff_check: clean
  unit_new (24): pointer.test.ts 6 (dial needle radial < 0.05 deg over 4801 values incl. ends [before 2.81]; across every vertex +-1e-4 -> < 0.06 deg [before 5.6]; fill end == pointAt(f) and last segment square to needle normal on all layouts at pos step 0.125 incl. mid-transition, origins 0/0.25 (>500 cases); empty at origin, exact tiny fill, below mid-scale origin; CSS butt caps; wing max turn per segment < 8 deg with straight legs), labels.test.ts 5 (no overlap of shown labels on every layout for speed 280-540, tach 6-10, EV power 200-1500, boost; Cadillac wing all labels opacity 1, 160/200 and 3/4 sep > 0.4 em; label on own tick normal; 1500 kW dial keeps multiples of 200; opacity continuity across all 5000 positions < 0.05), laneView.test.ts 11 (own car [y(-4.7),y(0)], band from y(0) to y(gap); body rear..front centred x(lat,d); dense 3-lane queue 1 m gaps to 160 m no overlap for 4 player lats; bodies inside edges for player lat 0..2 and car lat 0..2 incl. half lanes and trucks; lane change continuity; fade continuity < 0.01 per 5 cm, nothing past 130, far lead -> no body; lead by id only incl. cut-in and changed lane; target in range y(t), 131/250 beyond at y(130); dashes repeat every 12 m of distance; agreement with roadScene ids/lat/front, every in-range body drawn, per-lane order; painter balanced save/restore, dash reset, fill count), Acc.ui 2 (blank/whitespace/abc/- on Enter+blur+navigation keep active custom 40 m distance, step from emptied field 41, Live Drive chip 41 m; inactive custom 2.7 s kept through ' ' + blur and car switch; both fail on f71494e AccView)
  browser (Chromium 158.0.8127.36 headless, Playwright 1.63.0, production build, touch emulation):
    gauge_matrix: 42 runs (Cadillac: 5 layouts + swipe x 60/120/144 Hz x steady / +-35 % jitter 15 % drop; Lexus: 5 layouts 60 Hz + swipe 120 Hz jitter): page errors 0; worst rpm needle pos 0.97, tach dir 0.34 deg, fill end 0.99 rpm, fill-needle 0.18 rpm, steady wobble 0.062 deg, speed fill 0.06 km/h, speed needle 0.06 km/h; speed dir 0.29-0.61 deg = harness resolution (track path rounded to 0.1 u near small-dial ends; unit test exact < 0.05); swipe live values in every moving frame (201-630 frames/run)
    motion_check: 32/32 (settle next 624-652, swipe 579-596, rapid 615-624, reversal 590-608, interrupted 633-659 ms; jump ratio <= 0.5; reduced motion 0 intermediate)
    viewport_check: Cadillac 66/66, Lexus 66/66 (1024x768 paddles 587-665 px, 1133x744 568-646 px, both inside + hit-testable all layouts AD off/on; min text 10.1/9.4/9.3/9.0/11.0/13.0 px; no h-scroll; touch swipe switches, vertical drag scrolls)
    acc_lane_check (30 s each, 100 ms samples; before = f71494e --legacy): stop-and-go overlaps 1403->0, beside-player-while-ahead 84->0; mid 13->0, pops 6->0; mid custom 250 m beside 14->0, pops 6->0, target unmarked 292->0 frames; heavy beside 11->0, pops 5->0; cut-in pops 1->0; fix: unknown/misplaced/missing/lead wrong/off road 0 in all
    gap_persistence: custom 40 m (emptied field kept) -> Live Drive chip 40 m -> Lexus 40 m -> reload 40 m -> 3 bars on Lexus -> Cadillac 3 bars -> custom 3.4 s -> Reset to Default (custom kept) -> Default on both; page errors 0
    captures: docs/cluster-review/dashboard-fixes/*.png (compare-captures at ~82 km/h cruise; acc-captures on virtual clock: identical sim numbers before/after)
  device_coverage: Chromium + emulated touch only; refresh rates simulated; native iPad Safari, ProMotion, desktop Safari/Firefox not run

remaining:
  - native iPad Safari owner check: ACC lane view free of stale/ghost bodies (canvas), needle/fill at steady cruise and through shifts, angular labels, swipe feel; Safari toolbar states
  - iPad ~30 Hz repaint in 13-23-43: cause not established (Chromium 4x throttle holds 60 fps both builds); possible Low Power Mode; not verifiable here
  - real 120/144 Hz hardware: simulated only
  - PR #18 Codex.md findings not in this scope (untouched): P2 acc_gap_mode_switch_braking_step (autoDrive.ts), P2 acc_queued_gap_uses_later_choice (useDriveSimulation/driveScheduler), P3 acc_default_fingerprints_depend_on_node_runtime; fixed here: P2 acc_blank_replaces_saved_gap, P3 acc_cluster_loses_out_of_range_target
  - rim needles on round dials pass over the nearest tick label (e.g. 80 km/h) as on PR #18; unchanged (not in brief)
  - Codex.md left as PR #18's review (Codex clears it)
```
