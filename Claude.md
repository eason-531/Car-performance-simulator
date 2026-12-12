# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/keen-goldberg-o3ruz0 (from origin/main b7a4467 = PR #21 merge; log cleared per Rule 3)
pr_base: main
pull_request: none (not requested)
tested_sha: 7081ef2 (gearing, profile, drag, dyno, ACC, Codex P3s); b870540 (neutral, on top); 6cd2986 (Codex review of 93783eb: 2 P2 + 1 P3 fixed); this file follows in docs-only commits
codex_md: first read = PR #21 (merged) review -> both P3s executed (codex_findings); then Codex review of this branch at 93783eb merged in (41e85c6, merge 7d97f8c) -> 2 P2 + 1 P3 executed in 6cd2986 (codex_review_93783eb); file left as Codex wrote it (Rule 3)
owner_requests (2026-12-12, in order):
  1: gear ratio adjustments in tuning
  2: remember settings (key bindings, gear ratio tunes, and so on)
  3: spec a user profile for later updates
  4: read Codex.md
  5: drag race: cars past the finish line still make sound -> patch; add gradual braking sound and fade far away
  6: dyno: reveal all data a dyno shows after the pull, graph especially, after the in-game pull
  7: ACC settings synced across all cars and saved (custom 0.5 s -> 0.5 s on every visit)
  8: neutral for revving at a standstill; then "make it possible when driving as well"
audit_before_change:
  already_persisted: settings cps:v1:settings (active car, tunings, shiftMode, driveMode, launch, favorites, dragLanes, testCompare, timingBasis, accGap, clusterLayout), controls cps:v1:controls {version 1, slots}, results cps:v1:results
  not_persisted: Live Drive traffic mode/seed/road (reset to off each mount), drag distance, dyno cars/showStock/measure/table, sound on/off
  acc_gap: already global (AppSettings.accGap) + persisted; gaps found: typed custom number with no saved custom saved only via "Use custom gap" button (Enter/blur/steps on a fresh profile did not save; leaving the page lost it); Enter on an unselected custom saved without using it
changes:
  gearing:
    src/tuning/gearing.ts (new): GearingTuning {ratios: (number|null)[] (empty = all stock), finalDrive: number|null (first output shaft; EV: primary motor reductions[0])}; kinds stepped (engine gearbox incl hybrids) | final-drive (cvt incl e-CVT) | reduction (electric); limits ratio 0.6-1.5x stock, final drive 0.7-1.4x, reduction 0.75-1.33x, 3 decimals, overall-ratio min step 1 % (stock min relative step over roster 7.7 %, Chiron); gearRatioBounds uses overall ratios (DCT Superb/Elantra N/Kona N have non-monotonic gear ratios, monotonic overall); withGearRatio/withFinalDrive clamp+round, stock value -> null; sanitizeGearing: clamp each, wrong length -> drop gears keep final drive, out of order -> drop gears, non-stepped -> no gears; describeGearing "Custom gears · Final drive 3.40" / "Reduction x"; speedAtRpmKmh
    src/tuning/tuning.ts: TuningConfig.gearing (required; defaultTuning stockGearing), isStock, describeTuning, sanitizeTuning(r.gearing)
    src/tuning/buildSimVehicle.ts: tunedGearRatios x tunedFinalDrives (every shaft x scale) -> overallRatios, wotUpshiftRpm recomputed (computeWotUpshiftRpms on tuned ratios; CVT step rpm unchanged); electric motors reductions x scale, upshiftMs / scale (two-speed changes at same motor speed); EV display transmission scales via finalDrive; hybrid axle motors unchanged; drivenWheelRadiusM extracted (same formula)
    src/components/GearingPanel.tsx (new) in TuningView after Tires: RatioControl (range step 0.001, -/+ 0.01, reset), final-drive presets -10/-5/0/+5/+10 %, per gear overall ratio, km/h at revLimit on current tyres vs stock, full-throttle upshift rpm; CVT last/first step speeds; EV speed at motor limit; Reset gearing
  remembered_settings (src/storage/settings.ts AppSettings += liveTraffic {mode, seed, road}, dragDistance, dyno {cars<=4, showStock, measure, table}, sound; sanitizers sanitizeRoad/sanitizeLiveTraffic/sanitizeDyno):
    DriveView passes saved traffic as useDriveSimulation initialTraffic (first session only; car changes keep the running one) and persists s.traffic mode/seed/road on change (includes Auto Drive's off->sparse)
    DragRaceView distance, DynoView cars/showStock/measure/table from settings
    PowertrainAudio: toggle() saves the choice; saved true -> one-shot capture listener (click/touchend/keydown) starts sound on the first gesture not on the sound button (browser autoplay rule); failures do not change the saved choice
    AccView: commit() always saves a valid number (blur/Enter/steps/button), Enter = commit(true) (save + use), steps save even before a custom existed
  user_profile:
    src/storage/profile.ts (new): PROFILE_VERSION 1, meta key cps:profile {version, createdAt}; openProfile runs PROFILE_MIGRATIONS (to > stored; 0 = pre-profile) over {settings, controls, results} raw data once, newer stored version -> untouched (newer: true); buildProfileFile {app 'car-performance-simulator', kind 'profile', version, exportedAt, settings (+unknown top-level), controls {version, slots}, results?}; parseProfileFile (5 MB cap, JSON, app check, results-export files accepted as kind results, migrations from file version, newer file -> known parts + extraSettings); mergeResults by id newest first cap 100
    settings.ts: unknownSettingsFields + persistSettings keeps unknown top-level fields (older build never erases newer settings)
    bindings.ts: parseBindings(raw) (loadBindings uses it), bindingsRecord, changedBindings, CONTROLS_VERSION
    AppState: profile meta (openProfile before loading), exportProfile, importProfile (writes settings with extras, controls, merged results; dispatch load)
    src/components/ProfilePanel.tsx (new) as Controls tab "Profile" (#/controls/profile opens it): summary of every remembered area, storage warning when not persistent, export (results optional), restore with confirmation (alertdialog), messages
    docs/user-profile.md (new): what is remembered, layout, versioning, backup format, rules for later updates, migration log
  drag_run_out:
    runners.ts: AccelerationRunOptions.runOutS; after completion lift at 0.2 s, brake from 0.8 s ramped over 1.5 s to 0.3 (MAX_BRAKE_G-scaled ~0.33 g), stop at speed < 0.05 m/s; pedals recorded (TraceSample.throttle/brake; sampleAt interpolates them); metrics end at the line; runDragRace target = distance (was +40 m), DRAG_RUN_OUT_S 40
    src/audio/spatial.ts (new): distanceGainDb (0 within 15 m, -20log10(d/15), floor -42), airCutoffHz (16 kHz -> 1.8 kHz at 600 m, log), tyreRoarLevel (-18 dB at 200 km/h re full-throttle engine, amplitude ~ v^2, cap x2), brakeHissLevel (-22 dB at brake 0.3 and 150 km/h)
    voice.ts: PowertrainVoice option spatial: engine(trim) + roar + hiss -> lowpass(Q 0.5 dB) -> distance gain -> output(fade, 1); noise loops (2 s stereo, one-pole band-limited, RMS normalised: roar 0.077, hiss 0.048 ~ -20 LUFS) cached per context and made before the synth node (keeps two voices created together in one render quantum: first build without cache showed a same-car dead heat 3-4 dB down from phase offset); per-voice loop offsets from seed+pan; direct AudioParam writes per frame
    frames.ts SoundFrame += distanceM, speedKmh, brake, fadeDb; PowertrainSound prop spatial
    src/audio/dragSound.ts (new): dragSoundFrames(traces, distance, t, duration, launch): listener = min(finish, leader position); trace pedals after the line else launchThrottle; end fade -36 dB over last 1 s; DRAG_PLAYBACK_TAIL_S 2.2 (was 1.2)
  dyno:
    src/lib/dynoReport.ts (new): peaks from the sheet's own fields (match peak cards; plateau position decided by computeDyno), chartAxis rpm|speed (mixed EV on motor rpm), power band >= 90 %, torque plateau >= 95 %, band mean, other-measure peak + drivetrain loss, peak boost (null NA/EV), sweep range
    LineChart: peaks (dot, guide, label, overlap nudge, fade-in keyed by peaksKey), sweep cursor with heads at revealX
    DynoView: during pull cards show live reading at sweep (Pulling · x rpm), button "Pulling…", no peaks/sheet; after (and before any pull) peak markers on power/torque/boost and DynoSheetPanel table (peak power PS+kW @, peak torque @, other-measure peak + loss, band, band mean, plateau, boost, PS/t + kg, sweep), "Dyno sheet · pull complete" after a pull
  neutral (commit b870540):
    simulator.ts: neutralOn, driveWanted; setNeutral(on) never refused: on -> shift cleared, coupling slipping (ICE); off -> driveWanted, tryLeaveNeutral each step: engages when speed >= NEUTRAL_ENGAGE_GUARD_MS (2 m/s) or (ICE) rpm <= idle + 800 (EV at once); engagement: gear = gearForSpeed (lowest gear with inputRpm <= 0.85 x wotUpshiftRpm; 1 below 0.8 m/s; virtual gearbox when active), coupling slipping, clutchEngage 0 (driver clutch) / 1 (TCU), timers reset; engagingDrive getter; reset() clears; requestShift refused in N
    combustion step in N: gearbox decisions skipped (CVT ratio control runs with throttle 0), throttle = pedal >= 0.98 ? pedal : min(pedal, clamp((target - rpm)/1200)) with target = idle + (revLimit + 300 - idle) x pedal^1.2 (neutralTargetRpm); while driveWanted throttle 0 (idle control only); speed limiter and manual clutch hold skipped; hybrid input/axle motor demand 0; engine free: omega += engineT/inertia dt, inputTorque 0, coupling slipping
    electric step in N: driveElectric(throttle 0), creep off, engineRpm = motor rpm (virtual idle with e-Shift)
    liveDrive.ts: DisengageReason += 'neutral'; setNeutral(on) disengages assists on N; engage() refused in N; cruiseSet/cruiseResume refused (NEUTRAL_REFUSAL 'In neutral: select drive (N) first'); step() disengages assists if neutral
    useDriveSimulation: snapshot neutral/engagingDrive; setNeutral command at logical time; toggleAutoDrive returns 'neutral'; LateRefusal action 'neutral'
    actions/bindings: DigitalAction 'neutral' (Gears group), defaults key 'g', pad button 11 (right stick press)
    DriveView: N button (aria-pressed, labels Neutral / Neutral on: select drive / Neutral: drive engages when the revs drop), G/pad action, Auto/Manual (chooseMode) and M key also leave N, paddles in N -> flash, cluster mode N or N->D and gear N, no shift lights in N, paddles centre Neutral / Engaging drive… with N; CANCEL texts for neutral
    measured spin-down from the limiter (free engine, friction only): IS 200t 6,257 -> idle ~3.7 s, Superb ~3.2 s, LFA ~3.6 s, GR86 ~3.6 s (wait for idle + 800 ~2.6-3.1 s); steady IS 200t revs 2,008 / 3,162 / 5,062 rpm at 30 / 50 / 80 % pedal
    first in-app run (before the change to "never refused"): selecting D after a limiter rev and pressing W at once kept the car in N (the old guard waited for the pedal) -> redesigned: throttle closed while waiting, engagement independent of the pedal
  pedal: Pedal.tsx arrow keys step from keyTarget (last key-commanded value, cleared by pointer down/blur/hidden), landing on whole tens
codex_review_93783eb (fixed in 6cd2986):
  opening_newer_profile_overwrites_unrecognized_data (P2):
    cause: openProfile returned early for newer meta but AppProvider's mount effects still wrote sanitized settings (nested unknown tune fields stripped) and loadResults' [] over a non-array results format
    fix: AppState readOnly = profile.newer -> no persistSettings, no persistBindings, no persistResults, importProfile refused, export = raw stored keys under the stored version; ProfilePanel and ResultsView notices, Restore disabled; results never written on mount (only after a change, ref to the loaded array) in any mode; persistSettings keeps unknown-car tunes (raw), unknown keys inside saved tunes (mergeUnknownTunings; reset to stock drops them), unknown favourites; docs/user-profile.md updated (read-only mode, compatible additions, results/controls format change needs a version bump)
    tests: __tests__/ProfileNewer.ui.test.tsx (newer meta: mount + edits (Stage 1, saved test result, bindings defaults) + restart -> settings/controls/results/meta strings byte-identical, notice, Restore disabled; export = stored data; same version with newer additions: results not replaced on mount, unknown top-level/favourite/car tune/tune field kept through edit and restart, reset to stock drops the tune incl unknown fields)
  individual_gear_reset_can_invert_ratios_and_erase_tune (P2):
    cause: withGearRatio(null) set stock without bounds; a set neighbour beyond stock inverted the order; sanitize then dropped the whole gear list on reload
    fix: gearing.ts orderedBounds + stockBlockedBy(spec, g, i) -> neighbour index or null; withGearRatio(null) no-op when blocked; GearingPanel reset button disabled with title/aria-label and hint "Stock x would fall below/rise above Nth gear (y): change Nth first, or reset all gearing"; sanitizeGearing fitAroundUserRatios: set ratios kept, conflicting stock gears moved just enough (stored as numbers) within their own range, drop only if set ratios conflict among themselves
    tests: gearing.test.ts (Codex repro 2nd 3.000 / 3rd 2.790: reset 2nd no-op, reload keeps both, 3rd reset then 2nd reset -> stock; sweep of single resets from alternate-limit tunes on IS 200t, Superb, GR86, Elantra N DCT stays ordered and reload-stable; load repair of the inverted save: 3rd 2.790 kept, 2nd 2.818; Superb two-shaft 5th 1.100 vs stock 4th -> 4th raised), __tests__/Gearing.ui.test.tsx (panel: disabled reset with explanation, 3rd then 2nd reset, inverted save loads as 2.818/2.790, edit persists)
  full_vs_light_audio_delta_uses_different_rpm_ranges (P3):
    fix: app-check.mjs matchedRollOns: overlap of light/full rpm, per roll-on first sample >= low to last <= high within its window (20 Hz, +-50 ms), reject overlap < 300 rpm, segment < 0.5 s, pedal off by > 1 % or gear change; ffmeasure only on the segment; run.matchedRollOn in the JSON; samples/file kept out of the written report
    evidence: see rev_range_in_app; report sections "Same gear, same engine speeds" and "Fixed 2.5 s windows (not matched by engine speed)"
codex_findings:
  live_drive_audio_harness_mislabels_light_pedal: fixed in product (Pedal keyTarget) and harness (app-check.mjs): holdPedal(35) pointer at computed height + wait applied 35 +-1; Manual 3rd via toGear, brakeTo(0.25*red) before each roll-on, full marked after applied reads 100; marks at every release so measured windows hold one input; sampler 50 ms (applied pedal/brake aria-valuenow, .readout__gear, Engine speed meter) -> per phase driven {throttlePct, brakePct, gears, rpm}; rmsLeft/RightDb added; --only drag, --dist
  rev_range_reproduction_drops_historical_baseline_after_merge: voices.mjs warns without --base, labels after = HEAD short (+ "with uncommitted changes" for src or scripts/audio-review), default --docs = out/voices/docs (scratch); rev-range README pinned commands (worktree at 2a01235, --base 66cfe71, scratch --docs, diff tail -n +5); measurements.md header label clarified (after = working tree at 2a01235; tables untouched)
evidence (headless Chromium 158.0.8127.88, no human listening):
  rev_range_reproduction: worktree 2a01235, its voices.mjs --base 66cfe71 --docs scratch -> all tables identical to committed measurements.md (diff tail -n +5 empty), exit 0
  rev_range_in_app (docs/audio-review/rev-range/app-check-rev-range.md, regenerated after 6cd2986): 3 cars, page errors 0, clicks 0, dropouts 0 every phase, worklet voices 2, main-thread 0; light windows pedal 35-35 %, full 100-100 %, gear 3 only; matched-rpm contrast (shared range, each roll-on only inside it): lfa 2,056-2,504 rpm +8.1 LU (35 % 2.15 s, full 0.55 s), huracan 1,880-2,683 +8.2 (2.35 / 0.6 s), ttrs 1,582-2,043 +6.7 (2.15 / 0.9 s); fixed 2.5 s windows (labelled, not rpm-matched) +8.2 / +8.5 / +9.8 (earlier run of 7081ef2: +8.1 / +8.6 / +9.7); first report +14.8 / +15.4 / +12.2 with unverified ~20 % pedal
  drag (docs/audio-review/drag-run-out/README.md): before = main b7a4467 built in worktree (--dist), after = this branch; dead heat Lexus vs Lexus: race -17.1 vs -17.1 LUFS (half-second RMS within 0.2 dB), past line -16.9 (before, until cut) vs -28.8 LUFS incl fade, -11 dB within 0.5 s; uneven Lexus (L) vs Chiron SS (R): Chiron after its finish R before -23..-24 dB held 6 s, after -32.8 -> -44.6 -> -46.7; trailing Lexus L ~-29 dB vs -22 before (distance); clicks/dropouts 0, page errors 0 both builds
  neutral_in_app (docs/audio-review/neutral/README.md, app-check --only neutral, IS 200t, Superb, LFA): N idle, blips, 50 % held, floored on the limiter, released, select D with pedal floored (waits, engages 1st, pulls), N while driving coasting and revving, back to D at speed (gears 3-7 chosen/upshifted); clicks 0, dropouts 0, page errors 0 every phase; worklet voices 2, main-thread 0
  drive_layout_neutral (scratch shots 1180x820, 1024x768): N button in the bar, no horizontal overflow (scrollWidth = viewport), cluster N + REV light at standstill
  ui_shots (scratch, not committed): Tuning gearing panel (Lexus stepped, Taycan reduction, Civic CVT), Controls Profile tab, Dyno during/after pull at 1180x820; page errors 0
verification:
  npm_run_check_6cd2986: PASS (68 files + 2 skipped / 1779 tests + 2 skipped; +7: ProfileNewer.ui 3, Gearing.ui 1, gearing.test 3)
  npm_run_check: PASS on 7081ef2 tree (Node 22.23.5): typecheck, lint, vitest 64 files passed + 2 skipped / 1755 tests passed + 2 skipped (main 1720 + 35), vite build (pre-existing chunk-size warning); PASS on b870540 tree: 66 files + 2 skipped / 1772 tests + 2 skipped (+17: physics/__tests__/neutral.test.ts 15, __tests__/Neutral.ui.test.tsx 2)
  git_diff_check: clean
  new_tests: tuning/__tests__/gearing.test.ts (model, stock identity all cars, bounds, order across shafts, sanitize, physics: Superb 0-100 shorter fd faster, Type R vmax lower, Taycan reductions/upshift, CVT/hybrid), storage/__tests__/profile.test.ts (round trip every remembered area, legacy defaults, sanitize, unknown fields kept, migrations once/in order, newer untouched, backup round trip, results export, newer file, damaged file, merge, keys pinned), lib/__tests__/dynoReport.test.ts, audio/__tests__/dragSound.test.ts, runners run-out tests, __tests__/Pedal.test.tsx, Dyno.ui, Profile.ui, Acc.ui (+2: 0.5 s Enter saved and same on 3 cars after reload; fresh-profile step remembered), App.smoke gearing persists across reload
  behaviour_changes_to_existing_tests: Acc.ui fresh-profile test now expects the number saved on blur (shown normalised "0.0" for "0") before the click
decisions_and_assumptions:
  - gear ratios stored absolute (spec-sheet values), null = car's own, so data corrections reach untouched gears
  - DCT final drive: one control = first shaft, all shafts scaled together; CVT steps not tunable (shift program); EV: single reduction scale for every motor
  - profile kept in the existing keys (cps:v1:*) plus a version record instead of one combined key: no data move needed, older builds keep working
  - profile UI as a Controls tab (a tenth nav item would overflow the nav column on a 768 px landscape iPad)
  - N e-Shift not remembered (explicit, off by default by design); catalog filters not remembered
  - drag listener = chase camera (leader, stopped at the finish); trailing cars quieter during the race as a consequence
  - dyno printout also shown before any pull (idle = complete data), hidden during the pull, revealed with a fade after
open_items:
  - human listening (no device): drag run-out levels (tyre roar -18 dB at 200 km/h, brake hiss -22 dB), trailing-car attenuation in very uneven races; rev-range sign-off from PR #21 still open
  - native iPad Safari: sound auto-start on first gesture after a saved "on" (touchend/click) not verified on a device
  - neutral: no per-car stationary/neutral rev limits (some ECUs cap revs in N or P; no data) and no converter drag in N; free-rev spin-down uses the engine data's inertia and friction (the LFA's 0.28 kg m2 makes it fall slower than the real car is known to; engine data not changed here)
  - same-car dead heat: two identical voices sum coherently only if created in one render quantum (pre-existing behaviour; noise cache keeps creation back to back)
owner_decisions_open:
  - whether trailing cars should fade with distance during the race (currently yes, chase-camera model)
  - PR creation and merge (not requested)
```
