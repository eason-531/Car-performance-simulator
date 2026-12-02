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

update_2026-12-02:
  inputs:
    owner_request (PR #19 chat): fix overlapping parts of dial layout 1 (screenshot: twin dials at 0 km/h, Lexus; red-circle annotations did not come through, owner confirmed "you know the overlapping parts"); allow ACC time margin below 0.5 s ("any number", must not crash); transitions "a little bit slower"
    codex_review: Codex.md @409c556 (reviewed c40824f): P2 acc_canvas_not_fully_cleared_after_switch (hidden-scene clear under prior transform; 390x844 DPR1 reduced motion: 3074 px left at alpha 255); note: local jsdom flake Cluster.ui.test 142-146 (fixed 1000 ms wait)
  commits:
    - 90af634: layouts/labels/Cluster/laneView/motion/accGap/AccView/GapSelector/DriveView + tests + lane-clear-check.mjs + README
    - (docs commit): Claude.md, docs/cluster-review/dashboard-fixes (README section, two-dials-at-rest.png, layouts-1-3-after.png), docs/cluster-review/README.md note
  overlaps_found (at c40824f, src/components/cluster/__tests__/overlap.test.ts against HEAD layouts: 7 failing checks):
    twin: speed needle rests on "0" label (rim needle 0.55 r = 80 u crosses label ring at r-36); dial rims (cx 250/750 r 150 +stroke) 9 u under panel (x 394-606); warnings row (y 305.6-330.4) across panel bottom edge (y 321); assist up to 35 chars x 0.68 em x 15 = 357 u > panel 212 (over both dials); EV drive text "478 kW · boost" over power dial 0/500 labels
    wing: panel (y 22-258) lower corners over both scales' "0" tick/label (x 400/600, y 242-270)
    central: aux text 162 u wide > aux dial free space (boost needle at 6-12.5 % and 87.5-94 % crossed it; EV motor-speed label "20" touched it); EV drive text over big-dial 0/500 labels; needles over labels on all three dials
  changes:
    labels.ts: needleLength(g, scale) = lerp(needleLen, min(needleLen, max(10, label - hypot(chars*0.62*size/2, 0.8*size/2) - NEEDLE_LABEL_GAP 3.5 - needleWidth/2 - needleInset)), clamp01(labelOpacity/0.15)) (widest label of the scale; continuous through transitions; ACC speed dial labels hidden -> full length); fitText(text, size, maxW, em): fits -> unchanged; shrink to >= 0.8 size; else 2 lines at the " · " minimising the longest line (size to fit); textWidth
    layouts.ts: Spot.w (max width, mixed in transitions); twin: dials (242,186) / (758,186) r 146, label 48, needleInset 3, needleLen 24; texts speed (242,214,66) unit (242,246) gear (500,192,96) mode (500,102) drive (758,238,16,w150) aux (500,230,w176) assist (500,266,w176); warnings (500,322); shift (500,34); screen (500,178) 196x236 (y 60-296); wing: markers needleLen 24, screen (500,134) 232x208 (y 30-238), gear (500,92) mode (500,48), assist w420; central: speed/aux small dials label 40 needleLen 22, drive dial label 56 needleLen 40, drive text (500,254,w150), aux text (830,220,16,w124), assist w300; digital assist w300; ACC assist w290
    Cluster.tsx: ScaleLive needle length = needleLength; T fits text to s.w (em 0.68 for assist) with 2-line tspans (y - 0.62 size, dy 1.18 size); LaneCanvas -> renderLaneCanvas (laneView.ts): resize when shown, setTransform(1,0,0,1,0,0) + clearRect(full backing store) every call (hidden too), then drawing transform + paintLane; skip only when nothing painted and hidden
    motion.ts: SPRING_OMEGA 16 -> 13 rad/s (settle ~0.7 s; 95 % of the way ~0.37 s); motion-check.mjs constant 13, capture window 1500 ms
    accGap.ts: CUSTOM_TIME_RANGE_S [0.6,5] -> [0,5]; CUSTOM_TIME_RESOLUTION_S 0.01 (normaliseTime rounds to 0.01, -0 -> 0); CUSTOM_TIME_STEP_S 0.1 (buttons); fmtGapS (1 decimal unless hundredths set); policyText uses it; GapSelector/AccView/DriveView status use it
    AccView.tsx: hint for < 0.6 s ("Very short: 5 m plus t s of travel (5 m at every speed at 0). Collision avoidance still brakes ..."); clamp message "range 0-5 s, to 0.01 s"
    controller: unchanged (audit: no division by policy time gap; needMin only when roomMin > 0; roomLag <= 0 guarded; safe uses max(s-5, 0.1); P.minTimeGapS/P.timeGapS are constant params)
  tests_new_or_changed: overlap.test.ts (5 layouts x ICE/EV worst-case content, MARGIN 3; twin dials >= 8 u from panel and lights >= 8 u below it; fitText split); laneView.test.ts + full-clear test (fake ctx tracks transform; every clear == [0,0,w,h] for 336x121/775x279/722x260 at DPR 1/2); accGap.test.ts (range 0, 0.01 rounding, fmtGapS; stuck + cut-in 90 s at 0/0.01/0.25/0.49 s finite and automated, min lead gap > 0; 2.0->0->2.0 s blend no request step < 0.05, near 5 m at 80 km/h; 0 s behind lead braking 6 m/s2 stops, finite); Acc.ui (0.25 s, -3 -> 0.0 s, + -> 0.1 s, Live Drive chip 0.1 s); Cluster.ui (poll until layout 0 and gap buttons hidden, max 4 s, instead of fixed 1000 ms)
  verification (Chromium 158.0.8127.36 headless, Playwright 1.63.0, production build of the 90af634 tree):
    npm_run_check: PASS 54 files + 1 skipped / 1672 tests + 1 skipped, typecheck, lint, build (pre-existing chunk warning); git diff --check clean
    lane_clear_check: before c40824f 6/8 FAIL (390x844 DPR1 reduced 3365 px alpha 255, animated 1662 px alpha 21; DPR2 reduced 5352 / animated 2311 alpha 28; 1024x768 DPR1 reduced 5036 / animated 1511 alpha 14; DPR2 0/0); after 8/8 ok (0 px left, repainted on return)
    motion_check: 32/32; settle next 768-783, swipe 688-710, rapid 739-758, reversal 699-709, interrupted 765-771 ms (16 rad/s: 624-652 / 579-596 / 615-624 / 590-608 / 633-659); jump ratio <= 0.5; reduced motion 0 intermediate
    viewport_check: Cadillac 66/66, Lexus 66/66 (paddles 1024x768 587-665, 1133x744 568-646 px; min text 10.1/9.4/9.3/9.0/11.0/13.0 px)
    acc_lane_check (20 s): stuck, mid, mid custom 250 m: all 0 violations
    gauge_check: L1 120 Hz jitter fill <= 0.46 rpm, fill-needle <= 0.11; L3 60 Hz fill <= 0.43, fill-needle <= 0.11; L1 swipe 144 Hz jitter fill <= 0.92, fill-needle <= 0.15, live 535/535 moving frames; page errors 0
    short_gap_browser (Cadillac, Auto Drive, 25 s each): 0 s stuck (min lead 5 m), 0 s heavy, 0.25 s cut-in (10 m at 80 km/h), 0.05 s mid: page errors 0, NaN/Infinity/undefined on screen 0
    captures: two-dials-at-rest.png (Lexus 0 km/h, 1133x744 DPR 2, c40824f vs now), layouts-1-3-after.png
  remaining: native iPad Safari (unchanged); PR #18 controller findings (unchanged); Codex.md left for Codex
```
