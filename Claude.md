# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/gallant-shannon-omm9i4 (from origin/main b7a4467 = PR #21 merge; log cleared per Rule 3)
pr_base: main
pull_request: none opened (owner asked to fix Codex.md findings; PR creation left to Eason)
scope: Codex.md review of PR #21 (branch claude/charming-feynman-iq6guz, reviewed_head 425879d), findings P3 live_drive_audio_harness_mislabels_light_pedal + P3 rev_range_reproduction_drops_historical_baseline_after_merge; closely related: render.mjs/report.mjs/docs reproduction of the PR #15 review (same merge-base default)
codex_md: untouched (Rule 3 is Codex's)
code_under_test: src/ unchanged on this branch; src/ == 2a01235 (git diff --quiet 2a01235 HEAD -- src); no voice, physics, data or app change
changes:
  scripts/audio-review/app-check.mjs:
    telemetry: tapScript window.__read() -> {t (capture clock frames/sampleRate), throttle, brake (% = [role=slider][aria-label=Throttle|Brake] aria-valuenow = loop.applied after PEDAL_RATE smoothing = simulator + sound input), gear (.paddles__gear-value first text node), rpm ([role=meter][aria-label="Engine speed"] aria-valuetext), kmh ([role=meter][aria-label=Speed])}; sampled setInterval 50 ms while recording; marks carry at=__read() and optional expect
    per_phase: gearAtStart/rpmAtStart (mark reading), rpmAtEnd (next mark reading), measured=readouts(from,to) {samples, throttlePct/brakePct {min,max,mean}, gears[], rpm {start,end,min,max,mean}, kmh {start,end}}; expect -> checks[] (throttle [lo,hi] from settleS; gear over whole phase + mark; rpmStart [lo,hi] at mark; rpmEnd reached via max(measured max, rpmAtEnd))
    sameGearComparison (phases expect.band light/full): rpm band lo = max(first readout rpm at from+settleS of each), top = min(max(rpm max, rpmAtEnd) of each); window per roll-on = first readout >= lo after settle .. first readout >= top; ffmeasure LUFS/TP over window; fullMinusLightLu; levels label "app output at the car's loudness trim (not level-matched)"
    setPedal(pct): pct % 10 required; Home, wait applied 0, then per ArrowUp wait applied == step (Pedal.tsx steps from the shown applied value; back-to-back presses read a stale value)
    holdPedal(pct): pointer held at y = top + (1 - (pct/100*0.81 + 0.04)) * height (Pedal.tsx fromEvent inverse), mouse.down kept, waitThrottle(pct, ±1); releasePedal: mouse.up, wait 0; untilRpm(rpm, timeout, dir), untilGear, read
    rev_range_sequence: REV_RANGE += red line (9000/8500/7000); ROLL_ON {gear 3, start 0.25, end 0.37, light 35}; idle; Auto 35 % pointer 3 s; lift; W 6 s; lift-off; setup: Reset, hold 35 % in Auto until gear 3, M (shift mode -> Manual holds 3), q/e correct if needed; approach(rpm0, below=rpm0-0.04*red, 35 %): if rpm > below then release + S until rpm <= below, then hold 35 % until rpm >= rpm0; light roll-on 35 % until rpm1 (12 s cap); approach again; full roll-on W until rpm1; lift; Auto; expectations: throttle [34,36] / [99,100], gear 3, rpmStart [0.97,1.06]*rpm0, rpmEnd rpm1, settleS 0.2
    why_not_paddle_setup: manual E at 0.3*red during DCT launch slip (road speed ~walking pace) -> 2nd lugs below 1.05*idle -> manualStallProtection drops back to 1st (correct app behaviour; first harness draft measured gears 1/2 in the roll-ons and its checks failed)
    report: code {head, srcCommit (git log -1 -- src), srcModified}, distOlderThanSrc (dist/index.html mtime < newest src file; warns), failedChecks[]; JSON written after checks; exitCode 1 on failed check or page error; console prints measured input + check lines per phase
  scripts/audio-review/voices.mjs:
    --base resolved to full sha (default still merge-base HEAD origin/main); --docs default <out>/docs (scratch; was docs/audio-review/rev-range) -> tracked review only rewritten with explicit --docs
    identities: after {srcCommit, head, srcModified}; sameAudio (git diff --quiet base -- src/audio; warns before==after); dataAndPhysicsMatchBase (git diff --quiet base -- src ':(exclude)src/audio'); printed, in voices.json, and measurements.md header ("Before: src/audio at X. After: src/audio at Y | the working tree (src/ modified since Y). Both run on the after's data and physics, which match|differ from X's ...")
  scripts/audio-review/render.mjs: default --base d3bd674 (PRE_REBUILD; harness.ts drives the pre-rebuild voice API; merge-base default became HEAD after merges -> wrong voice API)
  scripts/audio-review/report.mjs: Reproduce template: --base d3bd674, scratch --out/--docs, run from the tested commit (worktree once src/ changed)
  docs/audio-review/README.md: Reproduce block hand-synced: worktree 6714524, npm ci, build, render --base d3bd674, app-check, report --docs scratch --sha 6714524 (documented, not run end to end; render.mjs pinned default smoke-run on HEAD: 24 clips, exit 0)
  docs/audio-review/rev-range/measurements.md: header only (identities); tables byte-identical to committed
  docs/audio-review/rev-range/README.md: header (PR #21, after = 2a01235, follow-up note); level-matching section (clips yes; measurements.md pre-limiter no, own trim; in-app no; within-build light/full trim-independent; offline vs in-app separate measurements); "In the app (Live Drive)" section (method, checks, final-run table, before build, TT RS +2.2 LU contrast, earlier +14.8/+15.4/+12.2 LU withdrawn, click-detector hits); listening check 6 (V10 kickdown tick); Reproduce (pinned before 66cfe71 / after 2a01235, scratch, same-src route + worktree route, encoded MP3/JPEG caveat, in-app command)
results_in_app (headless Chromium 158.0.8127.88, production builds, worklet voices 2, main-thread nodes 0 every run):
  runs: after (srcCommit 2a01235, HEAD b7a4467) 7 = 4 with first window def (light window started ~100 rpm lower) + 3 final; before (worktree 66cfe71, srcCommit ec8a5dd, vite build, same app-check.mjs copied in) 4 = 2 + 2 final; all checks passed, failedChecks 0, page errors 0, dropouts 0
  final_after (3 runs) same gear 3, same band: lfa band ~2369-3336 light -29.8 LUFS (4.65-4.77 s) full -21.3..-21.4 (1.14-1.15 s) delta 8.4-8.5 LU; huracan ~2307-3154 light -29.8 (2.35-2.47 s) full -21.2 (0.63-0.66 s) delta 8.6; ttrs ~1808-2595 light -30.5..-30.6 (3.73-3.77 s) full -21.5..-21.6 (1.28-1.32 s) delta 9.0
  final_before (2 runs): lfa light -30.3..-30.4 full -21.9..-22.0 delta 8.4; huracan -30.1 / -21.5..-21.6 delta 8.5-8.6; ttrs -27.8 / -21.0..-21.1 delta 6.7-6.8
  first_def_runs: after delta lfa 8.3-8.4 huracan 8.5-8.6 ttrs 8.9-9.0; before 8.3-8.4 / 8.5-8.6 / 6.9 (agree with final within 0.2 LU)
  readouts: applied throttle 35-35 % and 100-100 % in every roll-on window; gears {3} in every roll-on; Auto light phase 35 %; idle/lifts 0 %; pull 100 %
  true_peak: after <= -6.3 dBTP (final runs <= -6.8); before <= -6.0
  interpretation: V10 contrast unchanged (howl from 0.45 red, band 0.25-0.37 red), V10 levels +0.3..+0.6 LU (imbalance texture); ttrs light/full contrast +2.2 LU (flap), light -2.8 LU (trim -2.8 dB), full -0.5 LU
  previous_claims_withdrawn: PR #21 in-app light/full +14.8/+15.4/+12.2 LU (old setPedal(35) = 4 back-to-back ArrowUp: re-probed on current build 5 trials settled 10/19/16/18/14 % (Codex: 20 %); gear unrecorded; full roll-on started where light ended)
  click_detector: after 3 single hits / 7 runs (lfa run2 W pull +0.49 s 1st ~2150 rpm ratio 12.1; huracan run3 W pull +0.23 s ratio 12.0; huracan run4 setup braking overrun 3rd ~2900 rpm ratio 12.0); samples smooth steep pulse flanks, no zero runs (<= 2 samples) -> threshold hits, not discontinuities; per-phase peak |step|/local slope rms: after 9.5-12.1, before 10.0-11.7 (0 hits / 4 runs) -> pre-existing pulse steepness; listed as listening check 6
reproduction_checks:
  voices_same_src_route: node scripts/audio-review/voices.mjs --base 66cfe71 --out <scratch> on this branch (src == 2a01235): exit 0, 70 s, page errors 0, prints "before 66cfe71; after 2a01235 (HEAD b7a4467); data and physics identical to 66cfe71"; measurements.md tables identical to committed (diff = header only, then header committed); all 30 MP3 and all spectra JPEG byte-identical to committed (same Chromium 158.0.8127.88 + ffmpeg here); tracked docs untouched (scratch default)
  voices_worktree_route: git worktree 2a01235 + npm ci + its own voices.mjs --base 66cfe71 --out/--docs scratch: exit 0; diff from first '## ' heading vs git show origin/main:docs/audio-review/rev-range/measurements.md: identical
  render_mjs_pinned: render.mjs --only clips --out <scratch> on HEAD: exit 0, 24 clips; wot-upshifts/idle-rev-lift match published table exactly, light-downshift/kickdown/paddle/coast differ (later src changes, e.g. drive modes) -> documented worktree route
verification:
  npm_run_check: PASS (Node 22.23.5): typecheck, lint, vitest 57 files + 2 skipped / 1707 tests passed + 2 skipped, vite build (pre-existing chunk-size warning)
  lint_scripts: eslint scripts/audio-review/{app-check,voices,render,report}.mjs clean
  full_default_app_check: node scripts/audio-review/app-check.mjs --out <scratch> (all default runs + fallback, production build of this branch): exit 0, page errors 0, failed checks 0, dropouts 0; keyboard pedal phases now reach their labels (lexus/skoda 'light pedal 40 %' max 40 mean 38.8 incl. ramp; manual 20 %; civic 40 % / 30 %); clicks: tests-skoda 4x playback 1 (ratio 14.5, upshift blat; same 1 hit as published docs/audio-review/README.md table), all other phases 0; summary print fixed for pages without Live Drive readouts (Tests, Drag) after this run (print-only change)
unavailable_or_pending:
  - human listening: none possible here (no headphones/speakers/device); blocks perceptual sign-off of howl/flap and the V10 kickdown-tick check (README listening checks 1-6); needs Eason ~10 min
  - native iPad Safari playback: not run (no device)
  - PR #15 review exact reproduction (worktree 6714524 full render + app-check + report): documented, not run (long; render.mjs pinned default smoke-tested)
observations_not_changed:
  - Pedal.tsx keyboard ArrowUp/Down step from the rendered applied value: presses faster than renders collapse (human key repeat at 60 fps unaffected); app behaviour kept, harness waits per step
owner_decisions_open:
  - TT RS closed-flap phases 2.8 LU quieter in app (unchanged from PR #21): keep, or softer flap
  - open a PR for this branch / merge: Eason
```
