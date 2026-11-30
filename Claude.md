# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/catalog-hybrid-benchmarks (created at origin/main d3bd674; log cleared per Rule 3)
scope: incomplete_work carried from Codex 564bba8:Codex.md and 1fac741:Codex.md -- hybrid_axle_traction (per-axle grip for through-the-road hybrids), prius_stock_ecvt_uses_fictitious_shift_controls (P2), e63_exact_wagon_benchmark_reachable (P3); preserve 83 pinned stock configs; regenerate catalog outputs
not_in_scope_here: powertrain audio -> claude/nice-keller-1fcnrn (PR #15); Live Drive clock/input/controls findings -> claude/live-drive-input-fixes (PR #16)
inputs:
  owner_brief_2026-11-30: carry forward axle-specific hybrid traction, continuous stock Prius e-CVT controls + exact AWD benchmark, exact E 63 S Wagon benchmark; preserve all 83 pinned stock configurations in the normal picker; regenerate catalog outputs if affected
commits:
  - c7a47f9: implementation + tests + regenerated outputs
  - (this commit): Claude.md

changes:
  hybrid_axle_traction:
    data: HybridSpec.engineFrontShare?: [min,max] front share of the engine driveline (engine + input motor); default = drivetrain front-share range
    sim_vehicle: SimHybrid.engineFrontShare = axleMotors.length>0 ? (engineFrontShare ?? frontShareRange(spec)) : null
    forces.ts: axleTractionForce(engine, front, rear, frontMax, rearMax, range) = max over s in range of min(e*s+front, frontMax) + min(e*(1-s)+rear, rearMax); piecewise linear -> evaluated at range bounds + breakpoints (frontMax-front)/e, 1-(rearMax-rear)/e (clamped); negative engine (torque cut drag) carried the same way
    simulator.ts: frontMotorForce tracked (scaled with battery/system k like axleMotorForce); if hy.engineFrontShare && engineForce>0: driveForce = axleTractionForce(engineOnlyForce, frontMotorForce, axleMotorForce-frontMotorForce, mu*TCE*loads.front, mu*TCE*loads.rear, share); overGrip = driveForce < engineForce; else unchanged pooled clamp; accel/tractionLimited use overGrip/underGrip (same expressions as before for the pooled path)
    per_car: NSX engineFrontShare [0,0] (engine+direct-drive motor rear, TMU front); SF90 [0,0]; V60 T8 [1,1] (engine front, ERAD rear); Prius [1,1] (engine+MG2 path front, E-Four rear)
    refits (rollout basis, generator computeStockStats):
      NSX: GRIP 0.85->0.95, EFF 0.81->0.80; sim 3.09 s, 11.19 s @ 125.9 mph vs C/D 3.1, 11.2 @ 126 (basis unconfirmed); score 79.0->78.5 S+
      V60: GRIP 0.9->1.15 (catalog cap; exact needs 1.22), EFF 0.82->0.84; sim 4.47 s (+0.07), 12.93 s @ 107.4 mph vs 4.4, 12.9 @ 107; score 47.2 A (unchanged)
      SF90: GRIP 1.15 (cap) / EFF 0.78 unchanged; sim 2.15 s (+0.05; was 2.10 pooled), 9.54 s @ 146.2 mph vs MT 2.1, 9.6 @ 145.2; score 110.6->110.1 S+
  prius_continuous_ecvt:
    data: CvtSpec.simulatedSteps?: boolean (false = continuous e-CVT); Prius cvt.simulatedSteps=false (stepThrottle kept 1.5: ignored on the continuous path; keeps PR #15 audio profile cvtSteps=false, which tests stepThrottle<=1)
    helper: physics/gearbox.ts isContinuousCvt(t) (catalog or sim transmission)
    simulator: requestShift -> {ok:false, reason:'Continuous e-CVT: no gears to select'}; stepCvtRatio: manual = shiftMode==='manual' && simulatedSteps!==false (Manual runs the automatic ratio control); no Step Shift; part-throttle map spans throttle/1 (was throttle/stepThrottle -> WOT target 3,758 rpm; now 5,900 rpm = partThrottleRpm[1])
    DriveView: continuous -> mode forced 'auto' (saved setting untouched); Auto/Manual Segmented, ShiftLights, paddles hidden (noSteps = singleSpeed || continuous); shift/mode actions (keys, pads) -> flash 'Continuous e-CVT: no gears to select'; gear readout -> 'Continuous e-CVT' + CVT ratio (snapshot.cvtRatio) + 'Power split ≈ CVT model' (title = power-split assumption); tach centre 'e-CVT' / 'D' instead of a step number
    GarageView: continuous -> CVT ratio span row 'continuous (no stepped program, Manual mode or paddles); full throttle holds ≈ 5,900 rpm. Power split approximated by the CVT model'; no Step Shift row; torque converter row -> 'Launch coupling' (soft coupling standing in for the power-split launch; no converter); gearing column 'Reference ratio', no duplicate Top row
    TestsView: live meta 'e-CVT' instead of 'Gear n'; rpm panel subtitle 'Continuous e-CVT (no shifts)'; DragRaceView lane HUD same
  prius_exact_awd_benchmark:
    source_added: toyota = 2023 Prius eBrochure PDF (toyota.com, fetched 2026-11-30, read with pdftotext)
    verified_from_brochure: 150 hp @ 6000; 139 lb-ft @ 4400-5200; hybrid system net power 196 hp AWD (194 FWD); ECVT; MG2 83 kW (111 hp) PM AC synchronous; rear 30 kW (40 hp) IPM; 222 V Li-ion; Limited 195/50R19; Cd 0.27; Limited AWD curb 3,340 lb; 181.1 x 70.2 x 56.3 in, WB 108.3 in; Toyota 0-60 claim 7.0 s AWD (7.2 FWD)
    benchmark mt-awd: MotorTrend first test, exact, rollout-1ft, 7.1 s 0-60, 15.4 s @ 92.1 mph, test mass 3,346 lb 58/42; verification = as read by Codex inspection 564bba8 (motortrend.com refuses this environment's fetch tool); 'cd' and 'mt' FWD rows kept as equivalent
    model_changes: frontWeightFraction 0.60->0.58 (test); aero Cd 0.27 (Toyota; was 0.30 body default); provenance rows re-statused (verified with url) / estimated (motor torque, reductions, battery 45 kW, power split, ratio span); notes added (continuous e-CVT, power-split approximation); dataGaps -> power-split gearing, motor torque/reductions/battery limit, frontal area; factory power/torque/curb from Toyota
    refit: GRIP 1->0.84 (also stands in for power-split launch limits), EFF 0.86->0.80; sim (rollout) 7.07 s, 15.43 s @ 92.3 mph vs 7.1, 15.4 @ 92.1 (-0.03 s, +0.03 s, +0.2 mph); previous -3.7 mph trap residual was the 3,758 rpm WOT hold; score 7.2->8.8 D
  e63_exact_benchmark:
    benchmark cd: Car and Driver 2018, exact, timing 'unconfirmed' (pre-late-2019 convention; both bases shown; calibration on rollout), 3.0 s 0-60, 11.2 s @ 126 mph, topSpeedMph 180 + topSpeedNote (governed, manufacturer claim for test car; not compared; model keeps 250 km/h), conditions testMass 4,697 lb, launch 'Brake-held launch near 3,500 rpm' (= modelled launchClutch 3,500 rpm); verification = as read by Codex inspection 564bba8 (caranddriver.com refuses fetch)
    comparability: listing curb 4,669 lb vs C/D 4,697 lb (+0.6 %) -> listing kept; launch rpm matches model
    refit: GRIP 1->0.97, EFF default 0.85 -> 0.90 (converter-less bound, held; trap fit asks more); sim rollout 3.00 s, 11.16 s @ 124.7 mph (-0.04 s, -1.3 mph trap residual visible); brake-release 3.25 s, 11.41 s; score 75.1 S -> 78.3 S+ (>= 0.5 from 77)
    text: notes/dataGaps/provenance updated (MCT launch rpm matched; shift timing estimated; speed limiter row separates test-car 180 mph from stock assumption)
  generated: stockStats.generated.ts (changed ids: Prius, E 63, V60, NSX, SF90 only; other 80 identical), docs/DATA_GAPS.md

tests (new/changed):
  src/physics/__tests__/hybrid.test.ts (+5): axleTractionForce cases (fixed front share saturating front + rear motor; variable split; [0.5,1] breakpoint; both saturated; motors only; negative engine); V60 with ERAD moved to the front axle -> 60 ft +0.05 s and 0-100 +0.1 s slower than rear (front already saturated), traction-limited launch with drive force > front grip; NSX at grip x0.6 -> drive force > 1.05 x rear grip (TMU on the front); battery/system limits for Prius and SF90; M5 (input motor only) engineFrontShare null. Existing: NSX front motors cut above ~245 km/h, limits for M5/NSX/V60
  src/physics/__tests__/cvt.test.ts (+3): isContinuousCvt (Prius true, Civic false); Prius requestShift refused, Manual == Auto bit-identical over 12 s WOT, never stepping; WOT reaches >= 5,750 rpm, ratio monotonic, > 130 km/h at 15 s
  src/__tests__/ContinuousCvt.ui.test.tsx (new, 2): Prius with Manual saved: no 'Gear-shift mode' radiogroup, no Shift up/down, 'Continuous e-CVT', note title, CVT ratio label, tach 'D'/'e-CVT', key E -> flash, saved mode still 'manual'; Civic keeps radiogroup + paddles
  catalog tests unchanged and passing: 83 pinned configs playable (incl. 9 formerly catalog-only); class boundary >= 0.5

verification:
  tested_sha: c7a47f9 (implementation; this commit adds Claude.md only)
  npm_ci: done in worktree (0 vulnerabilities)
  npm_run_check@c7a47f9: PASS 42 files / 1,442 tests (main d3bd674: 41 / 1,432), typecheck, lint, vite build (pre-existing chunk-size warning)
  git_diff_check: clean
  generators: npm run generate:stats + generate:gaps re-run after the last data edit (no further diff)
  browser (vite preview production build, Chromium headless 1180x820):
    Live Drive Prius with Manual saved: Gear-shift mode 0, paddles 0, shift lights 0, 'Continuous e-CVT' 1, power-split title present, W held 6 s -> ratio 2.60:1 at ~5,600 rpm (~84 km/h), E -> flash 'Continuous e-CVT: no gears to select', saved shiftMode still 'manual', tach 'D'
    Live Drive Civic: Gear-shift mode 1, paddles 2
    Garage Prius: continuous ratio row, no Step Shift, 'Launch coupling' (no 'Torque converter'), exact MotorTrend row 7.10/15.40/92.1 vs sim 7.07/15.43/92.3, Toyota-verified provenance rows; Garage E 63: exact C/D row both bases (BR 3.25/11.41/124.7, 1-ft 3.00/11.16/124.7), 180 mph note, test mass + launch conditions
    normal picker (Tests -> All cars): 85 of 85 listed, 85 runnable, 0 disabled; each chosen by its picker button -> Run test -> Skip: 85 finite 1/4-mile results, range 8.47-16.05 s, page errors 0 (83 pinned + 2 owner cars)
  not_run: native iPad Safari; real controllers (no input changes here)

merge_notes:
  - PR #15 (audio) profile.ts: cvtSteps = type==='cvt' && stepThrottle<=1 -> Prius stays false (stepThrottle 1.5). If the Prius stepThrottle is ever lowered, also test cvt.simulatedSteps!==false there
  - PR #15 DriveView frame cvtStep uses `mode === 'manual'`; here `mode` is already forced 'auto' for a continuous e-CVT
  - PR #16 (Live Drive) also edits DriveView (blur/visibility, onLateRefusal) and useDriveSimulation (scheduler); expected textual conflicts only in DriveView perform/doShift hunks and the snapshot interface (add cvtRatio)

remaining:
  - motor torque (206/84 Nm), reductions (10/10.5) and the 45 kW battery limit stay estimates (not published by Toyota)
  - power-split kinematics, MG1 and charge state not modelled (labelled in Live Drive, Garage and provenance)
  - E 63 trap residual -1.3 mph at the 90 % bound (M177 widely reported above its rating); gearbox shift timing estimated
  - MotorTrend / Car and Driver figures transcribed from the Codex inspection (pages refuse this environment's fetch tool); owner may spot-check the two pages
