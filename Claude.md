# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/affectionate-bohr-jr15mz (from origin/claude/awesome-davinci-bkozgb a2ee9a1 = PR #19 head; log cleared per Rule 3; PR #19's own log stays on its branch)
pr_base: main (retargeted from claude/awesome-davinci-bkozgb at owner request 2026-12-03 "make it all together when I merge pr20": branch contains PR #18 f71494e + PR #19 a2ee9a1 + this work; merging #20 lands all three; #18/#19 then redundant (owner closes or GitHub marks #18 merged on a merge commit))
scope: Live Drive cluster layout change on iPad (owner report + ScreenRecording_12-03-2026_10-07-42): PC morphs, iPad Safari/Chrome "switch styles without the full geometry animation", parked Skoda 0 km/h, all 5 layouts incl. ACC at 0:01.4-0:03.9, new layout near-instant, sometimes short fade
cause_summary:
  recorded_ipad_path: Reduce Motion path (matchMedia('(prefers-reduced-motion: reduce)') true), not a broken morph; inferred from frames (stage-wide opacity 0.35 -> 1 linear ~150 ms after an instant layout change = Cluster.tsx reduced branch only: jump() + fade; nothing else sets stage opacity); NOT read on device
  full_morph_path: works at 56b2eec on WebKitGTK 2.52.6 and Chromium 158 touch emulation (0/35 fail each, parked + driving); no defect found; unchanged
  reduced_path_defects_at_56b2eec (all fixed):
    - global.css @media reduce `transition-duration: 1ms !important` on * with default transition-property all -> every style change (SVG text font-size, dot background-color, stage opacity) became a 1 ms transition; WebKit paints the start value until its next style update -> new layout drawn with previous layout's speed font size (getBBox stale too) and active dot lagging = recording frames 1.850 s (large 0 in small dial) and 2.417 s (small 0 in digital)
    - flash: setFadeFrom(now) only; opacity 0.35 applied on next rAF tick -> first new-layout frame painted at opacity 1 (32/32 changes, WebKit + Chromium)
    - swipe no fade: `changed` compared target with round(sample(motion).pos) = drag pos (already past half on a swipe; reduced drag never moves the cluster) -> changed=false -> no fade (10/11 swipe changes)
    - usePrefersReducedMotion: new MediaQueryList + listener every render (query in deps)
    - led-flash infinite 140 ms steps(2) -> 1 ms infinite = strobe under reduce
inputs:
  recording: HEVC 1620x2160 display-matrix rotated, 60 fps grid, 5.03 s, creation 2026-12-03T02:07:43Z; address bar car-performance-simulator-bazl5nywx-eason531.vercel.app (Vercel SSO -> not readable); Normal/Sport switch visible -> >= 56b2eec; deployments after (62844c9, a2ee9a1) docs-only -> build code = 56b2eec
  recording_frames: changes at 1.35/1.85/2.42/3.00/3.65 s twin->wing->central->digital->ACC->twin; per change: 1 frame to new layout, 0 intermediate geometry frames; often 1+ frame at opacity 1 with stale speed font size + old active dot; then dim ~0.35 + ramp ~150 ms; battery icon white -> Low Power Mode off
  current_dashboard_branch: claude/awesome-davinci-bkozgb (PR #19, head a2ee9a1, code 56b2eec)
  devices: no attached computer; no iPad; WebKitGTK 2.52.6 installed via apt (MiniBrowser + WebKitWebDriver, Xvfb :99) as desktop WebKit proxy; Chromium 158.0.8127.36 via preinstalled Playwright 1.63.0
commits:
  - 24b1a68: src/components/cluster/Cluster.tsx, src/styles/global.css, src/components/cluster/__tests__/morph.ui.test.tsx (new), scripts/cluster-review/morph-check.mjs (new), docs/cluster-review/ipad-morph/{README.md draft, ipad-recording-frames.png}
  - 846f378: Claude.md, docs/cluster-review/ipad-morph/README.md (complete), 4 before/after PNG, docs/cluster-review/README.md link
  - 2ed79d4 (Codex, not Claude): Codex.md review of 846f378 (P3 cluster_morph_keeps_moving_after_reduce_motion_enabled)
  - (this commit): followup below (Codex.md P3 on this branch + PR #19 Codex.md P2/P3 carried here at owner request)
changes:
  global.css: '@media (prefers-reduced-motion: reduce) *,*::before,*::after': animation-duration 1ms !important (kept), animation-iteration-count 1 !important (new), transition-duration 1ms -> 0s !important, transition-delay 0s !important (new); no transitionend/animationend listeners in src
  Cluster.tsx:
    usePrefersReducedMotion: MediaQueryList in useState initialiser (one per component life); effect re-reads matches on subscribe; change listener add/remove
    FADE_FROM 0.35, FADE_MS 160 exported (were literals); fade tick k=clamp((ts-fadeFrom)/FADE_MS), opacity FADE_FROM+(1-FADE_FROM)k, same rAF timestamp clock (refresh-rate independent)
    shown ref + setPos wrapper: position last sent to screen; reduced `changed` = mod(target,5) != mod(round(shown),5) -> swipe fades like press; out-and-back (target == shown) no fade
    reduced jump: cancelAnimationFrame(raf) + raf=0 before jump (no stale spring frame), setFade(FADE_FROM) in same commit as setPos(target) (no full-opacity frame), then setFadeFrom(now)
    section.cluster data-motion="reduced"|"full" (checks/inspection)
    full-motion path (spring SPRING_OMEGA 13 closed form, drag follow, release, reversal): unchanged
  morph.ui.test.tsx (new, vitest jsdom, 9 tests): stepped clock (performance.now spy, rAF queue, frame(dt)), matchMedia stub w/ listeners; snap() = data-pos/target/layout, stage opacity, speed text, geometry key (speed text x|y|font-size + first .cluster__track d)
    full: arrows every adjacent pair both directions incl 4->0 and 0->4; dots incl 4->0; touch swipe follows finger (pos fractional before release) then completes; expectMorph >= 20 fractional frames, >= 15 distinct intermediate geometries, step < 0.2/frame, opacity 1, final data-layout/data-target/aria-current dot/onLayoutChange; reversal (next then prev mid-way; swipe then swipe back); live speed text changes mid-morph; pos at 200 ms 60 Hz vs 120 Hz |d| < 1e-3
    reduced: first commit opacity == FADE_FROM, monotonic to 1 within FADE_MS, 0 fractional frames; swipe: no move during drag, fade on release; out-and-back no change no fade; setting change followed via listener; CSS guard parses global.css reduced block: transition-duration/delay 0s|0ms|0|none, animation-iteration-count 1 !important
    fails_on_56b2eec: flash + swipe-fade asserts (2 tests w/o data-motion asserts; 5 with), CSS guard
  morph-check.mjs (new): --engine chromium|webkitgtk, --reduced, --drive (W held), --dist, --video (webkitgtk x11grab 60 fps), --out, --raw; node static server; in-page rAF recorder [ts,pos,target,layout,stage opacity,speed x,font-size,speed text]; car skoda-superb-combi-lk-280; 1180x820; 35 scripted changes (arrows next x5/prev x5, dots x5 each way, swipes x5 each way, next+prev@150 ms, swipe+swipe back, drag out/back/hold, drag+flick back -> 4, dot 4->0); ok full: reached && moving >= 5 && (roundtrip || geometry-between >= 3) && maxStep < 0.5 && (swipe -> follow > 0) && min opacity 1; ok reduced: reached && moving 0 && (roundtrip || (min opacity < 1 && first new-layout frame opacity < 1))
verification:
  tested_sha: code 24b1a68 (build-fix = vite build of that tree); before = 56b2eec code (build of a2ee9a1)
  matrix (16 runs, page errors 0 all, reached 35/35 all; matchMedia false full / true reduced):
    56b2eec chromium full park/drive: 0/35, moving min/med 47/47, geo-between min 17/16, follow min 22, maxStep 0.182, speeds during drive >= 2
    56b2eec webkitgtk full park: 0/35, moving 21/32, geo min 5, follow 4, maxStep 0.365; drive: 0/35, 12/15, 3, 2, 0.417
    56b2eec chromium reduced park/drive: 32/35 fail; dimmed 22/32, first-new-frame opacity 1 in 32/32, swipe dimmed 1/11
    56b2eec webkitgtk reduced park/drive: 32/35 fail; same 22/32, 32/32, 1/11
    fix chromium full park: 0/35, 47/47, geo 16, follow 16, 0.182; drive: 0/35, 47/47, 17, 22, 0.182
    fix webkitgtk full park: 0/35, 22/32, geo 4, follow 4, 0.289; drive: 0/35, 12/15, 3, 2, 0.452
    fix chromium reduced park/drive: 0/35; dimmed 32/32, flash 0/32, swipe dimmed 11/11, min opacity 0.35
    fix webkitgtk reduced park/drive: 0/35; dimmed 32/32, flash 0/32, swipe dimmed 11/11, min opacity 0.35
    note: webkitgtk software render under Xvfb ~50 fps parked / ~22 fps driving -> fewer frames than iPad
  painted_frames (webkitgtk parked videos, 60 fps x11grab, brightness gain + shape residual):
    reduced 56b2eec: 33 changes, 33 with full-opacity frame before dim (183 frames), 25 stale-shape (103 frames)
    reduced fix: 34 changes, flash 0, dimmed 34, shape mismatch 2 = next+prev and swipe+back double switches (visually confirmed transition 30)
    full: painted steps per change median 15 both, min 11 before / 8 after
  bbox_probe (webkitgtk reduced, speed text getBBox in click task): 56b2eec font 112 bbox h 79.7 ratio 0.712 stale until opacity change; font-size as CSS style: stale; css-only 0s: ratio ~1.21 sync; fix: ratio ~1.21 sync + stage opacity 0.35 same commit
  captures: docs/cluster-review/ipad-morph/{reduced-arrow-before-after.png (central->digital), reduced-swipe-before-after.png, full-acc-to-first-parked-before-after.png, full-acc-to-first-driving-before-after.png}; same scripted input, matched by onset frame, WebKitGTK
  npm_run_check: PASS on tree == 24b1a68 src (Node 22.23.5): typecheck, lint, vitest 56 files passed + 2 skipped / 1695 tests passed + 2 skipped (62844c9 per Codex.md: 1686 -> +9 morph.ui), vite build (pre-existing chunk-size warning)
  git_diff_check: clean
  motion_check_fix_build (scripts/cluster-review/motion-check.mjs, Chromium, dist from npm run check): 32/32 all passed; settle spread next 779-786, swipe 695-703, rapid 743-766, reversal 698-714, interrupted 765-778 ms over 60/120/144 Hz steady + jitter 0.35/drop 0.15; backwards 0; jump/bound <= 0.501; live true; reduced 60/144 Hz intermediate 0
  viewport_check_fix_build (viewport-check.mjs, Lexus IS 200t default): 66/66 all passed; paddles inside + hit-testable all layouts AD off/on at 1024x768/1133x744/768x1024/744x1133/1280x800/1440x900; no h-scroll; touch swipe 4->0 switches + vertical drag keeps layout and scrolls page at every size
unavailable:
  - native iPad Safari + Chrome, Reduce Motion off and on: not run (no device); all acceptance items on native iPad unverified
  - matchMedia('(prefers-reduced-motion: reduce)') on owner's iPad: not read; inferred true from recording
  - real finger on WebKit: WebKitGTK WebDriver touch actions -> mouse pointer events (pointerType mouse); touch path exercised only in Chromium emulation (pointerType touch) and jsdom
  - 120 Hz ProMotion: not available; refresh independence via jsdom 60 vs 120 Hz + spring closed form
owner_report_2026-12-03 (chat, after PR #20 opened): with iPad Reduce Motion still on, swiping "didn't work" (= low-motion switch); after turning Reduce Motion off the morph/swipe worked ("the reduce motion worked") -> cause confirmed by owner on device; browser (Safari/Chrome), deployed commit and Reduce-Motion-on appearance not reported
owner_decision: if Reduce Motion is on, the morph stays off by design (acceptance keeps low-motion switch); in-app override offered, not requested, not implemented
followup (owner: "fix everything mentioned in codex.md and make it all together when I merge pr20"):
  scope: Codex.md@2ed79d4 P3 cluster_morph_keeps_moving_after_reduce_motion_enabled; PR #19 Codex.md@a2ee9a1 P2 taycan_rolling_full_throttle_kickdown_differs, P3 drive_mode_applies_before_logical_input_time; Codex.md itself untouched (Codex clears it)
  P3_cluster_reduce_toggle:
    cause: pending rAF `frame` kept sampling spring after reduce turned on (reduced only gated later apply() calls); reduced drag kept fractional dragPos on screen
    Cluster.tsx: usePrefersReducedMotion returns [reduced, live ref]; ref set in MQL change listener before React renders; run() frame: if live ref && phase spring -> requestAnimationFrame(frame) without setPos (no travel; resumes if switched off before render); showAt(p, now) = setPos + setFade(FADE_FROM) + setFadeFrom(now) when p !== shown (reused by apply); useLayoutEffect on reduced false->true: spring -> cancel rAF, jump(m, m.target), showAt(target), report; drag -> showAt(dragBase) (release then decides via reduced apply: on -> next w/ fade, back -> unchanged, cancel -> unchanged); onPointerMove also checks live ref
    tests (morph.ui.test.tsx +2, both fail on 24b1a68): in-flight morph arrow 0->1, dot 0->4, arrow prev with MQL event + rAF before React render (same act): first commit integer pos == target, opacity FADE_FROM, 0 fractional frames after, 1 geometry, queue empty, dot aria-current + onLayoutChange == target, next press instant; mid-swipe toggle: pos snaps to 0 dimmed, later moves keep 0, release after swipe on -> 1 faded, back+hold -> 0, pointercancel -> 0; dot + changes agree
    browser: scripts/cluster-review/reduce-toggle-check.mjs (new; Chromium 158 prod build, emulateMedia reduce part-way, CDP touch): 24b1a68 4/4 FAIL fractional-after-reduced 33/53, 36/55, 26/80, 29/84; this tree 4/4 ok 0/53, 0/53, 0/72, 0/88; end layout/target/dot = intended; page errors 0
  P2_taycan_kickdown:
    cause: simulator.ts two-speed Normal 2->1 required timeSinceShift > 0.4; Sport none -> 100% pedal at 36 km/h 0.10 s after shift: Sport 2->1 step 0, Normal step 299
    simulator.ts: Normal deep-pedal (>= TWO_SPEED_FIRST_PEDAL 0.8, speed < 0.6 x upshift speed) -> startShift(1) without cooldown; light-load rules unchanged (start in 2 below 0.8 pedal, back to 2 after 1 s < 0.45, Sport >0.5 first schedule)
    tests (driveMode.test.ts +2): rollingFullThrottle(spec, mode, kmh, sinceShiftS): shared Normal drive-away pedal 0.4 to kmh, then mode, optional timeSinceShift seed, pedal 1; Taycan 36 km/h since 0.1/0.39/0.6/natural: gear 2, first shift '0: 2->1' both, shifts + trace (speed, gear, rpm every 50 ms) identical (fails on old: '299: 2->1'); all 85 playable cars 45 km/h since 0.1/natural 2.5 s: identical (4.3 s runtime)
    stepped/CVT/virtual: no change needed (at pedal 1 every mode-dependent term collapses: upshiftRpm wot >= 0.9, minAfter >= 0.9, eco < ECO_MAX_PEDAL, downshiftRpm WOT, confirmDownshift >= 0.85 immediate; CVT none) -> confirmed by the all-cars test
    unchanged: from-rest WOT identical trace test, cruise Taycan Normal 2 / Sport 1, cruise report test
  P3_drive_mode_timing:
    cause: useDriveSimulation render-time `loop.sim.driveMode = driveMode` (also shiftMode, setVirtualShift) -> applied before owed backlog steps
    useDriveSimulation.ts: render-time writes removed; new loop gets driveMode + setVirtualShift(virtualShift) at creation (shiftMode via constructor) before first step; effects [shiftMode|driveMode|virtualShift, command] -> command(l => ...) = scheduler.command at performance.now() (immediate when no backlog, queued to logical time otherwise), as gap policy; DriveSnapshot + shiftMode, driveMode (in effect in sim)
    tests: driveScheduler.test.ts +1: Lexus pedal 0.3, Sport at 132 s: continuous vs 120 s backlog + queued command: switch 132.000 vs 131.999 s, distance diff 0.027 m (< v x 1.5 ms), speed < 1e-3, gear 7 both; immediate write (old) switched at 17 s -> 3641.6 vs 2911.6 m, gear 6; useDriveSimulation.modes.test.tsx (new, renderHook, stubbed clock/rAF/timers): saved sport from first render (timeS 0), change w/o backlog immediate, new car keeps modes; 120 s backlog + rerender sport/manual + queued command refresh -> snapshot still normal/auto, timeS < 4; one frame drains -> sport/manual, timeS > 120 (fails with old render-time write: 'sport' vs 'normal')
    docs: docs/drive-modes/README.md Taycan paragraph + "When a change applies" + checks list
  verification_followup:
    npm_run_check: PASS (Node 22.23.5): typecheck, lint, vitest 57 files passed + 2 skipped / 1702 tests passed + 2 skipped (+7: morph.ui 2, driveMode 2, driveScheduler 1, modes hook 2), vite build (pre-existing chunk-size warning)
    git_diff_check: clean
    browser_on_new_dist (Chromium 158): reduce-toggle-check 4/4; morph-check full 0/35 fail, reduced 0/35 fail; motion-check all passed (settle next 762-781, swipe 685-706, rapid 726-764, reversal 693-722, interrupted 735-773 ms); viewport-check 66/66 all passed
    not_run: WebKitGTK for the toggle (GTK reduce setting not switchable mid-run here); native iPad (none)
```
