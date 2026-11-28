# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-review/v1",
  "branch": "claude/car-perf-simulator-handoff-l68phc",
  "reviewed_head": "1c6f3e0a4db579f3da0a88e98dc559b990be7b1b",
  "claude_md_blob": "4f385217cf89dc15f04dba91834c1bf7b4209740",
  "log_commit": "1c6f3e0a4db579f3da0a88e98dc559b990be7b1b",
  "previous_observation": "564bba8c75a53858064efd4f2c5b7376fe973536",
  "implementation": [
    "b3e16c0b39bbd9374e18cda3654c1a2e2803a6e0",
    "3cd76b3ce97cb1180cc2189c605526c045f06064",
    "30ad8fa5d7bc9d3a81bb2d5c62a2a71db9297879",
    "c7cdbc00744e6d61e9df2bfa4318a9bcc336a7f2"
  ],
  "pull_request": 13,
  "status": "follow_up_required_after_merge",
  "objective": "Keep Mid/Heavy Live Drive traffic flowing at low and high manual speeds, preserve background driving with correct time and input semantics, and make keyboard/controller/wheel remapping reliable.",
  "observations": [
    "Substantive Claude.md next_update entry names the three features. The diffs and Claude commit attribution corroborate them. PR #13 was merged as d3bd674 before inspection; that merge and the reviewed head have identical Git trees.",
    "Traffic adds bounded, seeded, relative-speed near-traffic replenishment. The fixed-step regression passed for four Taiwan Heavy vs Sparse seeds at 25 and 195 km/h. Background driving adds shared wall-clock accounting, periodic wakeups and bounded fixed-step catch-up. Controls adds separate persisted bindings, capture, dead-zone/calibration and a device monitor.",
    "PR #14 audio arrived via merge 2066b6b; its codex/powertrain-audio commits are outside the new Claude batch. Generated stock stats and DATA_GAPS.md are byte-identical to the previous branch checkpoint; this branch retains the prior 83 exact report entries."
  ],
  "findings": [
    {
      "priority": "P2",
      "id": "new_pedal_input_replayed_into_background_backlog",
      "paths": [
        "src/hooks/useDriveSimulation.ts:175-190",
        "src/hooks/useDriveSimulation.ts:226-235",
        "src/hooks/simClock.ts:61-71"
      ],
      "evidence": "Pinned hook repro: a synthetic 600 s resume accounts for elapsed time and drains only its first bounded chunk. Press throttle before the queued continuation. The next 5,000 fixed steps (about five seconds of pre-press time) all receive full throttle. The continuation re-reads live driver targets for old debt.",
      "impact": "Inputs on return can change the prior coast, assist behavior, and distance. The foreground-equivalence test passes only when inputs stay unchanged throughout the debt.",
      "acceptance": "Act on new commands at their logical time. Regress throttle and brake immediately after resume with multi-chunk debt, including active cruise or Auto Drive and a neutral reference timeline. Retain prompt input response, bounded chunks and exactly-once elapsed-time accounting. Review adjacent timeline transitions such as reset and vehicle changes."
    },
    {
      "priority": "P2",
      "id": "held_pedals_reactivate_without_a_fresh_press",
      "paths": [
        "src/input/gamepad.ts:138-158",
        "src/input/gamepad.ts:161-208",
        "src/views/DriveView.tsx:133-172"
      ],
      "evidence": "Pinned Live Drive fixtures reached 100% throttle on the first poll of a newly connected Xbox with RT held, and after W was neutralized by blur then delivered only as a repeat keydown. Router re-arming gates digital actions while analog pedals are read directly. Pad polling gates visibility alone and the last-value cache survives clearing targets.",
      "impact": "A stale manual input can reapply throttle or brake and interrupt assistance when a device reconnects or the page regains focus.",
      "acceptance": "Across visible blur, hide/show and reconnect, held input stays neutral until the corresponding physical control returns to neutral and is pressed again. Cover held keyboard repeat, partial trigger/axis input, brake cancellation once re-armed, and standard controller and wheel inputs alongside touch. Check remaining connected devices across a disconnect."
    },
    {
      "priority": "P2",
      "id": "unmapped_wheel_inherits_standard_gamepad_defaults",
      "paths": [
        "src/input/gamepad.ts:35-39",
        "src/input/gamepad.ts:200-216",
        "src/input/bindings.ts:57-62",
        "src/input/bindings.ts:90-108"
      ],
      "evidence": "Pinned Live Drive with only an unmapped nonstandard wheel fixture: buttons 6 and 7 each drove their corresponding brake and throttle to 100%. A standard binding with no device ID falls through to the first available device.",
      "impact": "A directly connected wheel can affect driving before setup, and its button numbering can invoke unrelated actions.",
      "acceptance": "Standard defaults act only on compatible standard devices. Explicit device-bound nonstandard mappings remain usable. Regress wheel-only, standard controller alone, and both connected with independent bindings."
    },
    {
      "priority": "P2",
      "id": "per_action_default_saves_a_duplicate_binding",
      "paths": [
        "src/views/ControlsView.tsx:111-117",
        "src/views/ControlsView.tsx:293-301",
        "src/input/gamepad.ts:122-143"
      ],
      "evidence": "Pinned Controls UI: remap Shift up to W, choose Replace, then press Default for Throttle. Both actions show W, and both W bindings are persisted without a conflict prompt.",
      "impact": "A single press can both accelerate and shift. The existing conflict dialog is bypassed when restoring a single default.",
      "acceptance": "Restoring an occupied default uses consistent conflict handling and persists a single effective action for the input unless sharing is an explicit supported feature. Verify the normal UI sequence, reload and Live Drive behavior."
    },
    {
      "priority": "P3",
      "id": "whitespace_in_integrated_diff",
      "paths": [
        "src/assist/__tests__/heavyFlow.test.ts:136"
      ],
      "evidence": "git diff --check 564bba8..1c6f3e0 flags the added blank line at EOF. The same issue appears in the full PR #13 baseline diff.",
      "impact": "The committed range fails its stated whitespace check.",
      "acceptance": "The full follow-up diff passes git diff --check."
    }
  ],
  "incomplete_work": [
    "Prior branch-local findings at 564bba8: axle-specific hybrid traction, stock Prius continuous e-CVT controls and exact AWD benchmark, and matching E 63 S Wagon benchmark. The new implementation leaves those paths unchanged. Preserve exact catalog identity, provenance, appropriate powertrain behavior, existing owner-car calibrations and generated outputs."
  ],
  "needs_from_eason": [
    "No owner decision is needed to fix the reproduced defects. Only hardware verification requires access to native iPad Safari, a real Xbox controller and a browser-exposed wheel, or test results from someone with those devices.",
    "Real desktop Chrome OS-window/tab switching and platform freeze validation remain open. Record observed visibility/lifecycle behavior and foreground-vs-background coast results. Eason retains any follow-up merge decision."
  ],
  "checks": {
    "local": "npm ci; npm run check passed at reviewed_head: 41 files, 1,432 tests, typecheck, lint and production build; large bundle warning. Five separate scratch reproductions confirmed the reported input and clock behaviors. git diff --check over the committed change flags one added EOF blank line.",
    "ci": [
      "https://github.com/eason-531/Car-performance-simulator/actions/runs/46154999427/job/141009604468",
      "https://github.com/eason-531/Car-performance-simulator/actions/runs/46149548323/job/140992966034 (merged audio PR head)"
    ],
    "catalog": "The exact roster report and generated stats are unchanged. The earlier UI stock run evidence is recorded at 564bba8:Codex.md. This pass did not repeat 83 full UI runs.",
    "layout": "Independent production build at reviewed_head, Chromium 158.0.8127.0 touch emulation, default paddle-equipped Lexus: 1024x768 Auto Drive off/on paddles bottom y=646/641, 1133x744 y=644/644, shorter 1133x670 y=585/585. Three gauges and both paddles fully within visualViewport at scrollY=0, center and interior target points unobstructed. At 1133x744 actual touch taps shifted 3/8 -> 4/8 -> 3/8. Rotated portrait 744x1133 and desktop-sized 1440x900 also fit with Auto Drive off/on, no horizontal overflow. This reproduces geometry and touch behavior; native Safari chrome/safe areas and rendered label appearance are outside this measurement."
  },
  "verification_limits": [
    "Independent input and resume reproductions used jsdom with fake devices or simulated clock. They are separate from Claude's Chromium reports. Native iPad Safari, real Xbox/wheel hardware and a real desktop Chrome tab/window freeze remain unverified."
  ],
  "execution_policy": [
    "Own the current objective end to end in this work session. Use the handoff and current branch backlog to choose a substantial, coherent batch. Resolve verified priority findings, independently inspect the affected flow for closely related defects and missing edge cases, and continue into the next highest-value unblocked work within the approved branch scope while capacity remains. Complete the work to a usable and verified state. Avoid arbitrary quotas, unrelated changes, and stopping after the first fix when more relevant work can be completed safely.",
    "Do all you can within the approved scope, and escalate to Eason only when you hit a genuine blocker. Make routine, reversible engineering decisions independently and log consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and keep advancing independent work. If an obstacle still prevents a concrete part of the objective from being completed or verified, record what is pending and surface it in the handoff or review summary with what it blocks, what you already tried, and the exact input, access, decision, or action needed. Flag obstacles that require Eason's intervention, including permissions, consequential product choices, and merging, as soon as they are identified and continue independent work while waiting. Keep recoverable setbacks and ordinary progress in the normal Claude.md and PR records.",
    "Before wrapping up, review the diff, run the relevant checks (including npm run check when feasible), regenerate affected outputs, and verify compatibility and source provenance where applicable. Record completed work, evidence, checks actually run, and remaining blockers in the branch's Claude.md under its existing rules. Keep measured data and assumptions explicit. Reuse the existing PR workflow."
  ]
}
```
