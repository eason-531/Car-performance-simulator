# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/awesome-davinci-bkozgb",
  "reviewed_head": "62844c9e7f9e5717fe80cbf13f4c698ba28945f3",
  "claude_md": "6ad6bf4b24a1dba9eed0f3ac6abe4a6204a3ba36",
  "log_commit": "62844c9e7f9e5717fe80cbf13f4c698ba28945f3",
  "implementation": "56b2eeca53671e08db3bebf105b077ab41dbe686",
  "previous_handoff": "3b063f1bc8316d49446cdb3f38111064aa3de935",
  "base": "f71494ed528d95442ae4cdee462edde9321736b4",
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/19",
  "objective": "Finish the global Normal/Sport Live Drive gearbox behavior and preserve the ACC custom-gap and cluster behavior on this branch.",
  "observations": [
    "The new Claude.md entry at the pinned head describes the Normal/Sport gearbox mode, persistent setting, and ACC fixes corroborated by 56b2eec. The pinned report shows 1,577 rpm median Normal versus 2,823 rpm Sport and 1,733 rpm before this change at 80 km/h across 76 geared cars. These are simulator results.",
    "Closed prior P2 acc_first_custom_save_discards_draft. Independent production Chromium run passed all nine fresh-profile cases for 0.25 s, 0 s and 63 m via mouse, emulated touch and keyboard. All nine applied the chosen gap in Live Drive and retained it after reload with zero page errors.",
    "Closed prior P3 acc_hundredths_rounding_ties_are_inconsistent for the reported cases. The exact-head unit tests for 0.005, 0.145 and neighboring values passed."
  ],
  "findings": [
    {
      "id": "taycan_rolling_full_throttle_kickdown_differs",
      "priority": "P2",
      "files": [
        "src/physics/simulator.ts:644-656",
        "src/views/DriveView.tsx:386"
      ],
      "evidence": "Pinned simulator replay on stock 2020 Porsche Taycan Turbo S, Auto, both modes seeded at 36 km/h in 2nd, 0.10 s since shift, 100% pedal. Sport started the 2→1 shift on the first 2 ms step, while Normal stayed in 2nd. Normal adds a 0.4 s cooldown to its downshift path. The from-rest wide-open-throttle trace does not exercise this state.",
      "impact": "The same rolling full-throttle request can deliver different kickdown response even though the Live Drive tooltip promises identical full throttle and kickdown.",
      "acceptance": "Verify rolling full-throttle kickdown from matched second-gear states before and after the shift cooldown. Make the behavior consistent with the stated mode contract and retain the intended light-load Normal/Sport distinction and pinned from-rest performance."
    },
    {
      "id": "drive_mode_applies_before_logical_input_time",
      "priority": "P3",
      "files": [
        "src/hooks/useDriveSimulation.ts:198-202",
        "src/hooks/driveScheduler.ts:65-103"
      ],
      "evidence": "Static review: the render-time write changes the active simulator's drive mode immediately. The scheduler may still owe steps from before that render and will use the new gearbox mode when draining them, although it timestamps other discrete commands. This path has source evidence only. User-visible divergence was not measured.",
      "impact": "Changing gearbox mode while the simulation is catching up can use the new shift calibration on elapsed time and make gear history depend on frame backlog.",
      "acceptance": "For the same timed pedal and mode input, steps before the command keep the previous mode and the final gear and speed agree between continuous and delayed frame delivery. Verify persisted initial mode and vehicle changes still work."
    }
  ],
  "verification": {
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/47004526289",
    "vercel": "success at reviewed head",
    "local": "Node 22.23.5 npm run check passed typecheck, lint, 1,686 tests and production build. Two opt-in tests skipped. git diff --check passed.",
    "browser": "Independent Chromium ACC first-save check 9/9. Claude reports 66/66 viewport cases each for Cadillac and Lexus including the new control. Hardware Safari remains unverified.",
    "report": "https://github.com/eason-531/Car-performance-simulator/blob/62844c9e7f9e5717fe80cbf13f4c698ba28945f3/docs/drive-modes/cruise-gears.md"
  },
  "open_items": [
    "Native iPad Safari for real touch, toolbar, and safe-area behavior remains outstanding.",
    "PR #19 is stacked on draft PR #18. Its integration depends on the parent branch."
  ],
  "dependencies": [
    "Native iPad hardware access for device verification.",
    "Eason owns the merge decision for the stacked PRs."
  ],
  "execution_policy": [
    "Own the current objective end to end this session. Choose a substantial coherent batch from the branch backlog, resolve verified priorities, independently check related defects and edge cases, and continue into the highest-value unblocked branch work while capacity remains. Finish usable, verified work. Avoid arbitrary quotas, unrelated changes, and stopping after the first fix when relevant work remains.",
    "Make routine reversible decisions independently and log consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and advance independent work. Promptly escalate genuine blockers needing Eason for permissions, consequential choices, or merging while independent work continues. For each unresolved obstacle, state the pending work, impact, attempts, and exact input, access, decision or action needed. Record ordinary progress and recoverable setbacks in Claude.md and the PR.",
    "Review the diff, run relevant checks including npm run check when feasible, regenerate affected outputs, and verify compatibility and source provenance where applicable. Record completed work, evidence, actual checks, and outstanding blockers in branch Claude.md under its existing rules. Keep measured data and assumptions explicit and reuse the existing PR workflow."
  ]
}
```
