# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/cool-goodall-g1pgbu (created at origin/main 3ec9006 = merge of PR #15; log cleared per Rule 3)
base_check: PRs #15 (audio), #16 (Live Drive input), #17 (catalog/hybrid) all merged into main before branching (3ec9006 contains all three); no pending-PR dependency
scope: (1) five Live Drive instrument clusters with swipe/keyboard switching and morphing transitions; (2) ACC following gap: settings page, presets, custom time/distance, per-car Default
codex_md: Codex.md holds the review of claude/nice-keller-1fcnrn (PR #15, merged); its P3 (audio fallback transients) and device items are another branch's scope -> not acted on here; Codex.md left untouched (Codex clears it)
commits:
  - 3fdfda4: assist/accGap.ts, assist/factoryAcc.ts, AutoDriveController gap policy + blend, LiveDriveLoop.setGapPolicy, tests (accDefault golden, accGap)
  - b803916: components/cluster/* (geometry, layouts, motion, Cluster), GapSelector, views/AccView, settings accGap/clusterLayout, hook wiring, CSS, ArcGauge/ShiftLights removed
  - b345cf1: release commit from grab point, velocity floor 30 ms, target in React state; motion/layout/cluster/ACC tests
  - 00a9610: touch capture bug fix, legibility, accReport generator, scripts/cluster-review/*, captures, README
  - 77b2f61: whitespace (git diff --check)
  - (this commit): Claude.md, docs/cluster-review/README.md

acc_gap:
  model (src/assist/accGap.ts): choice default|preset-1..4|custom; custom {mode time|distance, timeS, distanceM} kept for both modes; ranges time 0.6-5.0 s step 0.1, distance 5-250 m step 1; sanitize: missing/invalid -> default, custom choice without custom -> default (untouched save = default)
  presets: 1 bar 1.0 s, 2 bars 1.5 s, 3 bars 2.0 s, 4 bars 2.5 s (time gaps, target = 5 m + T*v)
  presets_note: no gap presets existed on main (brief said "keep"); added as new; assumption recorded in PR
  policy: time -> target = standstill 5 m + T*v (minimum at low speed and stop); distance -> target = D at every speed incl. standstill
  default_resolution (src/assist/factoryAcc.ts): documented factory record for the exact catalog id -> factory policy + label; owner.acc === false -> 'none' (simulator default, label "no factory ACC"); else 'unknown' (simulator default, label "could not be verified"); FACTORY_ACC table empty (no verified record)
  factory_research_2026-11-30: Lexus IS 200t 2016 TW: DRCC fitment and default not found in reachable sources (U-CAR pages give prices/trims only; AU-market 2016 IS200t had ACC, not transferable) -> unknown (matches main's "Lexus ACC unspecified"); Skoda Superb owner data acc:false -> none; 2018 Accord (hondainfocenter: driver selects short/medium/long, no start-up default stated; techinfo.honda.com manual HTTP 503 x2), 2020 Camry (toyota.com 2023 OM excerpt HTTP 403; 2020 OM not located) -> unverified; other cars not researched
  controller (src/assist/autoDrive.ts):
    default_path: when no blend runs and policy kind time, desired/roomDes/roomMin written as before (5 + T*v; s - 5 - T*vL; s - 5 - (minT/T)*(T*vL) == s - 5 - vL for T=2) -> bit-identical to main; proven by FNV-1a fingerprints of speed, distance, throttle, brake every 50 ms over 60 s recorded on main 3ec9006 (Lexus cut-in seed 1 b2651b2adfb4dace, Skoda stuck seed 3 36f34fd9c2adbd92, Nevera mid seed 7 22e9bec2ffc83a2e), with gap omitted and with SIM_DEFAULT_POLICY
    min_gap: approach plan floor = same fraction of target as default (minTimeGapS/timeGapS = 0.5): time 5 + 0.5*T*vL; distance max(5, 0.5*D)
    distance_mode: distancePlanClosingMs 0.5 (time mode keeps planClosingMs 3) -> slow closings planned to stop at D (stop-and-go 30 m: stops 30.0/30.0/30.0 m; before the change 9.1 and 26.2 m)
    collision_avoidance: unchanged (safe decel vs standstill 5 m; inside 5 m and rolling -> -1.5 m/s2)
    mid_follow_change: setGapPolicy(p, v) freezes the mix in force {policy, weight}[] and blends to p with smootherstep weights over clamp(|target_before(v) - target_new(v)| / 2 m/s, 4, 25) s; desired, roomDes, roomMin evaluated as weighted mixes at own/lead speed (continuous at every speed; an earlier metre-offset version stepped the plan when v != vL: found by traffic test, replaced); approach start uses relPlan = rel - d(target(vL))/dt so a shrinking target does not trigger a braking plan; engage() clears the blend
  loop/hook: LiveDriveLoop opts.gap, setGapPolicy, autoDriveView().gap {policy, selectedM, targetM, blending}; useDriveSimulation(…, gap) passes gap to new sessions (car/tuning change) and applies changes as timed commands at logical time
  ui: views/AccView.tsx (nav 'ACC', last: existing test pins Controls between Results and Garage): in-use gap + per-car Default label/reason + target at 0/50/100/130 km/h, radiogroup Default/presets/Custom, custom mode segmented + input (Enter/blur commit, step buttons, clamp/invalid messages) + Use custom gap/Save, Reset to Default (keeps saved custom), factory-default counts; components/GapSelector.tsx in AssistBar (bar) and ACC cluster (cluster, tabbable only when shown); aria labels "Following gap: …" (avoid clash with NPC-limit "Default" button)
  status_text: Auto Drive off hint names the selected gap instead of "2-second"

clusters:
  files: src/components/cluster/{geometry,layouts,motion,Cluster}.tsx|ts; DriveView builds ClusterData; settings.clusterLayout (0-4, sanitized) persisted
  layouts (1000x360 drawing): 0 two round dials (speed L, rpm/power R) + centre screen (mode, gear, aux text, assist, lights); 1 angular mirrored wings (speed outward-left, rpm outward-right, side -1) + central digital speed; 2 large central rpm (EV: motor power) dial + small speed and aux dials; 3 digital: 172-unit speed digits, top horizontal rpm/power bar, speed underline, gear, telemetry rows (boost/power, torque, wheel PS, accel g); 4 ACC: compact speed arc with inner rpm/power ring, perspective 3-lane view (own car, lead, other cars, target bracket at selected target, gap band), set speed (MAX/CRUISE/STANDBY label), assist status, gap buttons (HTML overlay), "Lead x m · t s" and "Target y m · policy" as separate readouts
  no_names: no style/theme/manufacturer names in cluster or switcher (aria "Cluster layout n of 5", "Previous/Next cluster layout"); test checks
  drivetrain: EV single-speed drive=motor power, aux=motor speed, mode EV, gear D; virtual e-Shift drive=simulated rpm, aux=power, gear n; Prius e-CVT mode e-CVT gear D, no shift lights; stepped D/M + gear + shift lights; boost scale origin 0 for ICE
  geometry: scales = 49-point polylines (arc/poly resampled by arc length); ticks, labels, value fill and needle derived from interpolated line each frame (normal * side); needles: dials rim needles 0.55 r no hub, bars short markers crossing the bar
  interpolation: readouts t'=smoothstep(t/0.9); scales smoothstep((t-0.08)/0.92); one-sided elements fade out early/in late; tick labels dip 85 % mid-reshape; ring of 5 (pos continuous, wraps)
  motion (motion.ts): drag pos = dragFrom - dx/(0.55*width); release: moved from grab > 0.18 or vel > 1.1 layouts/s -> base +-1 else base; opposite flick keeps base; cancelled -> base; spring x(t) = (x0 + (v0 + w x0) t) e^(-w t), w = 16 rad/s, sampled at rAF timestamp (closed form, no fps setting); hold-at-target if a flick would overshoot; settle |x| < 5e-4 and |v| < 5e-3; buttons step from current target keeping pos/vel (max 2 ahead); dots shortest way; velocity window 90 ms, dt floor 30 ms
  input: pointer events on stage, touch-action pan-y (vertical scroll native), slop 10 px and |dx| > 1.2|dy|, setPointerCapture on drag; click after a drag suppressed (swipe starting on a gap button does not press it); lostpointercapture handled only when target === stage (bug found in browser: touch implicit capture on child -> bubbling loss cancelled every touch swipe; regression test); window blur cancels drag; second pointer ignored
  reduced_motion: matchMedia listener; jump to target, 160 ms opacity fade (timestamp-driven), no position change while dragging
  a11y: svg aria-hidden; hidden meters Speed / Engine speed|Simulated engine speed|Motor power / Boost pressure|Motor speed|Motor power with value text; hidden list of lights "title: on|off"; gear/mode svg text keep .readout__gear/.readout__mode
  fit: useDriveFit measures .cluster__stage; CSS --cluster-max min(360px, 42svh), short landscape max(170px, min(360px, 100svh - stack)); stage height min(--cluster-max, 36cqw), width = h*1000/360; container query hides tick labels below 520 px
  perf: static ticks/labels memoised on geometry + static scale fields (re-rendered only while moving); live value path + needle per frame

verification:
  tested_sha: 77b2f61 (code); captures from build of 00a9610 (same source except one blank line)
  npm_ci: done (session start)
  npm_run_check@77b2f61: PASS 50 files / 1630 tests (+1 skipped: env-gated report generator) (main 3ec9006 baseline: 1536), typecheck, lint, vite build (pre-existing chunk-size warning)
  git_diff_check: clean vs origin/main and working tree
  unit: accDefault (golden bit-identity x3 cars), accGap (sanitize/resolve/labels; ordered steady gaps for presets on Lexus 80, Superb 120, Nevera 100 km/h; custom 3.2 s and 25 m at 60/120 km/h; 4 mid-follow switches: step < 1e-3, request jerk < 0.5 m/s3, |a| < 0.8, no brake, settles; close cut-in all settings no gap < 4.5 m; lead loss -> full throttle < 2 s no brake; Cut-in traffic ordered follow gaps (>8 m apart); Cut-in completes for 2.0/2.5/3.2 s/70 m; Stuck stops at 5 m (time) / 30 m (distance); traffic switch 1->4 bars while approaching: target continuous, request rate < 2 m/s3, decel < planDecel + 0.3; brake cancels same step with custom gap; cruise identical across gap policies), motion (60/120/144 Hz jitter/drops, interrupts, rapid swipes, reversal, nudge, cancel), layouts (required readouts visible + >= 13 units, five distinct compositions, continuity), Cluster.ui (buttons, swipe, wrap, short/vertical ignored, reload restores, state kept across 12 switches, swipe on gap button, gap in cluster + assist bar, car switch keeps gap, drivetrains, ArrowRight still shifts, touch capture hand-over), Acc.ui (untouched default + labels, custom time -> Live Drive chip, distance + invalid/clamp + steps, presets + reset keeps custom)
  acc_report (docs/cluster-review/acc-gap-runs.md, npm run generate:acc-report): steady Lexus@80: 1.0 s 27.2, 1.5 s 38.3, 2.0 s 49.4, 2.5 s 60.6, 3.2 s 76.1, 30 m 30.0, 70 m 70.0 m (all on target to 0.1 m; same order on Superb@120, Nevera@100); Cut-in test follow gaps 26.9/38.0/49.1/60.3 m; scripted cut-in missed at 1.0 s, 1.5 s, 30 m (NPC merge-safety rules leave no room; unchanged script) -> close cut-in controller run covers all (min gap 5.0 m = standstill floor, settles on target); stop-and-go stops 4.8-5.2 m (time), 30.0 m (30 m), 63.3-69.8 m (70 m); mid-follow switches: step <= 4.3e-8 m/s2, request rate <= 0.19 m/s3, peak accel <= 0.44 m/s2, no brake; brake cancel: same step, reason brake, all settings
  browser (Chromium 158.0.8127.36 headless, Playwright 1.63.0, production build):
    motion-check (scripts/cluster-review/motion-check.mjs, 1133x744): simulated 60/120/144 Hz steady and jitter +-35 % + 15 % dropped; 30 runs (next, swipe, 2 rapid swipes, reversal mid-drag, interrupted) + 2 reduced-motion runs: all pass; settle spread next 647-656, swipe 582-592, rapid 613-645, reversal 590-600, interrupted 640-654 ms; post-release jump ratio <= 0.50; live readings changed in every transition; reduced motion 0 intermediate positions
    viewport-check (scripts/cluster-review/viewport-check.mjs): 1024x768, 1133x744, 768x1024, 744x1133, 1280x800, 1440x900; 5 layouts x Auto Drive off/on on Lexus: both paddles inside viewport at scroll 0 and hit-testable at centre (1024x768: 587-665 px; 1133x744: 568-646 px); smallest cluster text 10.1 / 9.4 / 9.3 / 9.0 / 11.0 / 13.0 px; no horizontal scroll; landscape side nav fits; touch-action pan-y; CDP touch swipe switches layout, vertical touch drag scrolls page and keeps layout (all 6 viewports)
    captures: docs/cluster-review/cluster-transitions.gif (4.3 MB, 640 px, 12 fps), acc-page.gif (1.1 MB)
  device_coverage: actual = headless Chromium on Linux with emulated touch only; refresh rates simulated (rAF scheduler), not real 120/144 Hz panels; native iPad Safari, desktop Safari, Firefox: not run (WebKit not installed here)

remaining:
  - native iPad Safari (WebKit): swipe feel, pointer capture with real touch, svh toolbar states, cqw/container queries, 120 Hz ProMotion; owner check needed
  - factory ACC defaults: no playable car verified (owner manuals unreachable: Toyota 403, Honda 503); mechanism + labels in place; add records to FACTORY_ACC with source per exact configuration
  - gap presets on main did not exist; four time-gap presets (1.0/1.5/2.0/2.5 s) chosen as simulator design values, not any manufacturer's bar timings
  - scripted Cut-in test reports Missed at gaps below ~1.8 s at 80 km/h (NPC merge-safety rules); not changed (baseline reproducibility); short-gap cut-ins covered by controller run and Stuck NPC cut-ins
  - React commits rAF-driven state in a following task (existing app pattern): cluster frames paint one frame after their timestamp; consistent latency, no effect on timing measurements
  - gap cycling key binding (steering-wheel style) not added; gap choice is touch/Tab+Enter
```
