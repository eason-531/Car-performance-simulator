# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/keen-goldberg-o3ruz0",
  "reviewed_head": "93783eb0ddb3d0227cb44e7bd1c54f925620ddf6",
  "claude_md": "a8b33c38fdadf8bdab9b064ad44a7240df3a6975",
  "log_commit": "93783eb0ddb3d0227cb44e7bd1c54f925620ddf6",
  "implementation": "7081ef2d19dc717793068b8208987104a8a77f88",
  "base": "b7a4467e4de53629e17fefa6b381730b8ca5d406",
  "pull_request": null,
  "objective": "Deliver reliable gearing customization and persisted/restorable settings with global ACC gap, post-finish drag audio, and dyno pull/readout support.",
  "observations": [
    "The branch-local log and implementation are two Claude-authored commits after the pinned main merge base. The second commit changes only Claude.md. GitHub has no PR for this branch. The previous Codex review was inherited from main.",
    "The diff adds per-gear/final-drive/motor reduction tuning and a versioned profile, persists traffic/road, drag and dyno choices and sound, saves ACC custom gaps, adds drag braking and distance attenuation, and adds a live dyno sweep and post-pull peak markers and printout.",
    "The keyboard target and the harness fix the earlier under-applied 35% label. Rev-range replay is now documented with explicit commits and scratch output."
  ],
  "findings": [
    {
      "id": "opening_newer_profile_overwrites_unrecognized_data",
      "priority": "P2",
      "files": [
        "src/storage/profile.ts:91-98",
        "src/state/AppState.tsx:122-144",
        "src/storage/settings.ts:149-155",
        "src/storage/results.ts:133-140",
        "docs/user-profile.md:49-58"
      ],
      "evidence": "An isolated AppProvider/Controls Profile mount at the reviewed head, with version-2 metadata and no user action, replaced a future-format results envelope with [] and stripped an unknown field from a known car's saved tune. Metadata still declared version 2. openProfile's early return does not guard the unconditional settings/results persistence effects.",
      "impact": "Opening the older build on a device with a newer profile can permanently destroy newer saved results and tune fields before the user interacts.",
      "acceptance": "Opening a newer on-device profile preserves its raw stored keys. Verify compatible and incompatible newer settings, nested tunes, controls and results through normal app mount, edits and restart. If an older build offers any write or restore path, preserve newer data or clearly prevent the destructive write."
    },
    {
      "id": "individual_gear_reset_can_invert_ratios_and_erase_tune",
      "priority": "P2",
      "files": [
        "src/components/GearingPanel.tsx:103-110",
        "src/components/GearingPanel.tsx:178-180",
        "src/tuning/gearing.ts:111-121",
        "src/tuning/gearing.ts:141-158"
      ],
      "evidence": "In the Lexus IS200t Tuning panel at the pinned head, a valid second/third tune of 3.000/2.790 became stock second 2.724 with third still 2.790 after clicking Reset 2nd gear to stock. The persisted effective ratios were inverted (8.534292 then 8.74107), and the reload sanitizer returned an empty custom gear list.",
      "impact": "A normal reset can produce a physically inverted upshift and silently discard other custom ratios on reload.",
      "acceptance": "Every individual adjustment and reset keeps the overall ratios ordered with the supported minimum gap. When a stored adjacent ratio conflicts with stock, preserve user edits or clearly describe an atomic resolution. Verify tune behavior and persistence after reload, including multi-shaft DCT."
    },
    {
      "id": "full_vs_light_audio_delta_uses_different_rpm_ranges",
      "priority": "P3",
      "files": [
        "scripts/audio-review/app-check.mjs:347-365",
        "docs/audio-review/rev-range/app-check-rev-range.md:58-70"
      ],
      "evidence": "The harness measures two fixed 2.5 s windows and uses full-phase loudness. The committed TT RS tables show 1540–2048 rpm at 35% versus 1548–3077 rpm at full throttle. Matching gear and nominal start does not control RPM across the loudness comparison. Full-phase numbers alone cannot isolate the reported load effect.",
      "impact": "The improved pedal readings support a same-gear driving comparison, but the published delta still mixes RPM-dependent sound with pedal load.",
      "acceptance": "Report measured throttle and gear for valid matched-RPM windows, and reject missing/invalid overlap or audio outside the stated window. Preserve fixed-time figures only when explicitly described as such. Regenerate the evidence and preserve pinned replay commands."
    }
  ],
  "open_items": [
    "Verify the live restore paths against partial persistence failures and newer backup compatibility as part of profile work.",
    "Native iPad Safari saved-sound activation, listening sign-off for braking/fade and rev-range changes, and the chase-camera attenuation trade-off remain open."
  ],
  "dependencies": [
    "Eason owns PR creation and merge approval. An available listener with native iPad Safari can verify first-gesture audio and the sound balance. Eason's product choice is whether to attenuate the trailing drag car before the finish."
  ],
  "execution_policy": [
    "Own the current objective end to end in this work session. Use the handoff and current branch backlog to choose a substantial, coherent batch. Resolve verified priority findings, independently inspect the affected flow for closely related defects and missing edge cases, and continue into the next highest-value unblocked work within the approved branch scope while capacity remains. Complete the work to a usable and verified state. Avoid arbitrary quotas, unrelated changes, and stopping after the first fix when more relevant work can be completed safely.",
    "Do all you can within the approved scope, and escalate to Eason only when you hit a genuine blocker. Make routine, reversible engineering decisions independently and log consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and keep advancing independent work. If an obstacle still prevents a concrete part of the objective from being completed or verified, record what is pending and surface it in the handoff or review summary with what it blocks, what you already tried, and the exact input, access, decision, or action needed. Flag obstacles that require Eason's intervention, including permissions, consequential product choices, and merging, as soon as they are identified and continue independent work while waiting. Keep recoverable setbacks and ordinary progress in the normal Claude.md and PR records.",
    "Before wrapping up, review the diff, run the relevant checks (including npm run check when feasible), regenerate affected outputs, and verify compatibility and source provenance where applicable. Record completed work, evidence, checks actually run, and remaining blockers in the branch's Claude.md under its existing rules. Keep measured data and assumptions explicit. Reuse the existing PR workflow."
  ],
  "verification": {
    "local": "Node 22.23.5 npm run check passed at 93783eb: typecheck, lint, 1755 tests passed and 2 skipped, and production build passed with the existing chunk-size warning. git diff --check clean. Two independent isolated app-level regression probes reproduced the P2 findings.",
    "ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/48974575806 passed npm ci, typecheck, lint, test and Vite build at 93783eb.",
    "drag": "Independent production Chromium 158.0.8127.0 --only drag at 93783eb passed with zero page errors, detector clicks and dropouts in both cases. Dead heat measured -17.2 LUFS through the race and -28.4 LUFS on run-out. Uneven run-out phases measured -31.4 and -33.6 LUFS, followed by silence on both cases.",
    "limits": "The branch's measured rev-range table was audited as committed. Independent browser replay here covered the drag cases. Human listening and native iPad Safari remain unverified."
  }
}
```
