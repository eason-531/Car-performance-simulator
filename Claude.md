# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/live-drive-input-fixes (created at origin/main d3bd674; log cleared per Rule 3)
scope: Codex follow-up review of PR #13 at 1fac741:Codex.md (reviewed_head 1c6f3e0) — P2 new_pedal_input_replayed_into_background_backlog, P2 held_pedals_reactivate_without_a_fresh_press, P2 unmapped_wheel_inherits_standard_gamepad_defaults, P2 per_action_default_saves_a_duplicate_binding, P3 whitespace_in_integrated_diff
not_in_scope_here: incomplete_work (hybrid axle traction, Prius e-CVT controls + AWD benchmark, E 63 S Wagon benchmark) -> separate catalog branch; powertrain audio -> claude/nice-keller-1fcnrn (PR #15)
inputs:
  owner_brief_2026-11-30: fix Live Drive clock and input regressions first (logical-time input after resume with multi-chunk backlog incl. cruise/Auto Drive vs neutral reference, elapsed time once; fresh press after blur, hide/show, reconnect for keyboard, controller, wheel incl. repeated keydown, partial axes, disconnect, brake cancellation after re-arming; standard defaults only on standard devices, mapped wheels with or without a standard controller; per-action Default through the conflict dialog: Shift Up -> W -> Replace -> Throttle Default, reload, W only its action; EOF whitespace)
commits:
  - 98443b4: implementation + tests
  - (this commit): Claude.md

changes:
  new_pedal_input_replayed_into_background_backlog:
    cause: useDriveSimulation work() read live driver targets for every owed step; after a resume the first wake drained one bounded chunk and the continuation replayed the remaining backlog with input pressed after the resume
    fix: src/hooks/driveScheduler.ts (new) DriveScheduler(clock, step, stepS, setDriver, immediateSteps 250)
      inputs: timeline of pedal changes stamped with performance.now(); each fixed step reads the input in effect at its own wall time (events applied at the step whose interval contains them); a brake tap shorter than one step is kept (peak brake per step and per coalesced instant)
      commands: shift, boost, Auto Drive on/off/toggle, cruise SET/+/-/CANCEL/RESUME, lane change, traffic/seed/road: with <= 250 owed steps the backlog runs first and the command runs at once (result returned as before); otherwise queued and run when the drain reaches its issue time; queued result provisional ({ok:true} / 'queued'); a refusal when it runs is reported via onLateRefusal -> DriveView flash (same messages)
      before each command: loop.setDriverInput(input in effect at the command time) (interlocks such as "release the brake" read it)
      reset / car change: scheduler.restart(): owed time discarded (SimClock.discardedS), queue dropped, inputs carry on from now; no old wall time replayed into a new session
      instant brake cancel in setPedal only without a backlog; with one, the step at the press's logical time cancels
    simClock.ts: cursorMs, discard(), drain(step(wallMs), budgetMs, now, maxSteps)
  held_pedals_reactivate_without_a_fresh_press:
    keyboard: InputRouter.keyDown(key, repeat): auto-repeat of a key not known to be down (held across release()) returns [] and is not added -> pedal stays 0 until a real keydown
    controller/wheel: per-binding edges keyed to the device they read (`${index}|${id}`); a different device (connect, reconnect, another standard pad) disarms that binding only; pedals (throttle/brake from buttons, triggers, calibrated axes) armed like digital actions: 0 until the control is seen at rest (<= 0.05) after connect/release, then live value
    removed the global "any device change disarms everything" (other devices keep driving across a disconnect)
    DriveView: blur and every visibilitychange (hide and show) -> router.release() + releaseInputs(); last pad pedal cache reset
  unmapped_wheel_inherits_standard_gamepad_defaults:
    padFor(): no-deviceId bindings (defaults, standard-pad captures) read only mapping === 'standard' devices (was: else pads[0]); device-bound captures unchanged (ControlsView already stores deviceId for the wheel slot and nonstandard pads)
  per_action_default_saves_a_duplicate_binding:
    ControlsView Default -> commit(slot, action, default) (same conflict dialog as a capture: Replace / Swap / Cancel); no default -> clear
    loadBindings -> withoutDuplicates(): saved data sharing one input keeps the first action in ACTIONS order (key before key2) and clears later uses
  whitespace: src/assist/__tests__/heavyFlow.test.ts trailing blank line removed

tests (new/changed):
  src/hooks/__tests__/driveScheduler.test.ts (new, 6): 120 s hidden backlog (120,000 steps, chunks of 5,000) with cruise and with Auto Drive (Heavy, seed 42): throttle pressed 10 ms after resume vs neutral reference (same events, no backlog): loop time, distance, speed, cruise/Auto Drive state equal (1e-6 m, 1e-9 s and m/s); accruedS = end; loop.time + owedS = accruedS; owed < 1 step; dropped + discarded 0; brake 10 ms after resume: cruise kept through the owed 120 s, cancelled at its logical time, distance = reference (> 3 km first); paddle shift during catch-up queued (returns false, result null) then runs at its time = reference gear/distance; sub-step brake tap cancels cruise; restart discards owed time
  src/input/__tests__/router.test.ts (+4): keyboard repeat after release neutral, real press drives (throttle, brake); RT 100 % + LT 50 % held at connect -> 0; rest arms; 25/50/100 %; RT 60 % across release -> 0 until rest; wheel pedal axis half pressed at connect -> 0; Xbox disconnect while wheel pedal at 50 % -> wheel keeps 0.5; Xbox returns with RT + RB held -> no throttle, no shift until released and pressed; wheel paddle still fires; unmapped wheel (mapping '') buttons 4/5/6/7 -> nothing; standard pad alone -> defaults; both, wheel brake axis mapped to itself + Xbox RT 25 % -> brake 1 from wheel, throttle 0.25 from Xbox, wheel button 7 ignored
  src/__tests__/Controls.ui.test.tsx: Xbox connecting with RT 50 % held -> Throttle 0, then rest, then 50 % (replaces the old expectation of immediate 50 %); conflict test: Default for Change lane right whose X belongs to Shift up -> dialog (Cancel) instead of a silent duplicate; new: Shift up -> W -> Replace -> Throttle Default -> dialog -> Replace -> reload -> Throttle W, Shift up Not set -> Live Drive Manual W -> throttle 100, gear 1; new: saved duplicate bindings load as one action per key; new: LT held across a blur does not cancel Auto Drive, released + pressed again cancels it
  src/__tests__/AutoDrive.ui.test.tsx: unchanged, passes (command interlocks via setDriver at command time)

verification:
  tested_sha: 98443b4 (implementation); this commit adds Claude.md only
  npm_ci: done in worktree
  npm_run_check@98443b4: PASS 42 files / 1,445 tests (main d3bd674: 41 / 1,432), typecheck, lint, vite build (pre-existing chunk-size warning)
  git_diff_check: clean (working tree and vs 564bba8)
  browser (vite preview production build, Chromium 158.0.8127.36 headless, 1180x820; performance.now skew to emulate a 120 s frozen page; Page Visibility emulated):
    A backlog: Lexus, W 6 s, release, SET at 87 km/h, hidden -> +120 s -> visible, W held 2 s at once: branch 87 -> 100 km/h, cruise active; neutral (no W) 87 -> 88; main d3bd674 same script: 88 -> 228 km/h (backlog replayed at full throttle) -> reproduced on main, fixed here
    B Controls: Shift up E -> W -> Replace -> Restore default Throttle -> dialog shown -> Replace -> reload: Throttle W, Shift up Not set; Live Drive Manual, W held 1.5 s: throttle 100 %, gear 1 (no shift); main: no dialog (script times out waiting for Replace) -> reproduced on main, fixed here
    C fresh press: W held -> 100 %; window blur; 5 auto-repeat keydowns -> 0 %; keyup + keydown -> 100 %
    page errors: 0
  not_run: real desktop Chrome OS window/tab switching and platform freeze (emulation only here); real Xbox controller and browser-exposed wheel (Gamepad API fixtures only); native iPad Safari

remaining:
  - real hardware: Xbox controller model + wheel model on desktop Chrome: fresh press after reconnect and focus, trigger/axis rest values (PEDAL_REST 0.05 may need a per-device check for pedals that never rest at exactly 0), nonstandard wheel ignored until mapped
  - real desktop Chrome tab/window switch and page freeze with cruise/Auto Drive and a held pedal (record lifecycle events and the coast comparison)
  - queued commands during a long catch-up report refusals late (flash when the command runs); no "catching up" state in the UI
  - catalog incomplete_work from 564bba8 (hybrid axle traction, Prius e-CVT + exact AWD benchmark, E 63 S Wagon exact benchmark): separate branch
```
