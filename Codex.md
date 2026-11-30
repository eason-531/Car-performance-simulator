# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/live-drive-input-fixes",
  "reviewed_head": "ca938782e43541fa4d8b137499fec8036be33468",
  "claude_md": "41ea9453678c654ce977287585c3bd1ed50246fc",
  "log_commit": "ca938782e43541fa4d8b137499fec8036be33468",
  "implementation": "98443b465ef703080bd7268285f8f74942a974",
  "base": "d3bd6747c2abf0f7afe34c441e27574135b09c3a",
  "previous_observed_head": null,
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/16",
  "objective": "Close Live Drive clock, reconnect, and input-remapping regressions.",
  "observations": "The branch-local log and implementation cover timestamped pedal and command catch-up, fresh-press arming, standard-only gamepad defaults, and Default conflict handling. The tests and emulated Chromium runs cover the original regressions. The whitespace change passes diff --check.",
  "findings": [
    {
      "priority": "P2",
      "detail": "The disconnect handler mutates every device's input edges through router.poll but discards the returned pressed actions. An already-armed wheel or controller paddle pressed between the prior animation frame and another device's disconnect can be consumed there and never dispatched on the next frame. Evidence: src/views/DriveView.tsx:164-186 and src/input/gamepad.ts:190-215. Keep disconnect pedal release immediate and preserve fresh edges from devices still connected."
    },
    {
      "priority": "verification",
      "detail": "Real desktop Chrome window/tab switching and page freeze, physical Xbox/wheel reconnect and rest values, and native iPad Safari remain unverified."
    }
  ],
  "verification": {
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/46363882309",
    "vercel": "success at reviewed head",
    "diff_check": "clean against main",
    "inspector_local": "Typecheck and lint reached completion. First parallel run hit UI test time limits. Treat browser and hardware claims below as branch-reported unless separately verified.",
    "branch_log": "Branch log reports full npm run check and pinned Chromium results."
  },
  "acceptance": "Verify a wheel paddle press coinciding with Xbox disconnect and the inverse: exactly one still-connected action, immediate release of departed pedals, no phantom action or pedal after reconnect, and a fresh press on the reconnected device. Verify elapsed time and assist continuity on actual desktop Chrome lifecycle events. Record tested device models and versions.",
  "dependency": "Access to a physical Xbox controller, wheel, and native iPad Safari for hardware verification.",
  "execution_policy": [
    "Own the branch objective end to end this session. Use the branch backlog to choose a substantial coherent batch, fix verified priority findings, inspect nearby defects and missing edge cases, and continue into the next highest-value unblocked work in scope. Finish with usable, verified changes.",
    "Make routine reversible decisions independently and record consequential assumptions. Diagnose setbacks, try authorized alternatives, and continue independent work. Surface genuine blockers with what they block, what you tried, and the exact input, access or owner decision required. Eason owns permissions, consequential product choices, and merging.",
    "Before wrapping up review the diff, run relevant checks including npm run check when feasible, regenerate affected outputs, and verify compatibility and source provenance. Record completed work, actual test evidence and remaining blockers in branch Claude.md. Keep measured data and estimates explicit and reuse the existing PR workflow."
  ]
}
```
