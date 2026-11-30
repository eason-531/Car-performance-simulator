# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/catalog-hybrid-benchmarks",
  "reviewed_head": "b7072fb0d9e63286afd09b4e69406f2fa0dde28e",
  "claude_md": "d621a7eede78e0c802bfbd3c6ae06172f4c9efe9",
  "log_commit": "b7072fb0d9e63286afd09b4e69406f2fa0dde28e",
  "implementation": "c7a47f90f4a42e6b91daf59e0755e5e45182f4da",
  "base": "d3bd6747c2abf0f7afe34c441e27574135b09c3a",
  "previous_observed_head": null,
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/17",
  "objective": "Preserve exact stock configurations while improving hybrid axle traction and the Prius AWD and E 63 Wagon comparisons.",
  "observations": "The stage distributes hybrid force by driven axle and grip. The Prius now uses continuous e-CVT control and the two exact benchmark rows are present. Claude recorded finite normal-picker runs for 85/85 cars, including all 83 pinned configurations; the generated data changes five cars. E 63 trap speed remains 1.3 mph below the benchmark at the efficiency bound, and its timing basis is explicitly unconfirmed.",
  "findings": [
    {
      "priority": "P3",
      "detail": "The catalog branch carries simulatedSteps=false and a legacy Prius stepThrottle=1.5 sentinel in src/data/catalog/cars/r14-toyota-prius.ts:163. The audio integration still infers CVT steps from the legacy throttle threshold. The present Prius values happen to agree. At integration verify that the explicit continuous-transmission flag governs audio and shift behavior even if throttle settings change, while the Civic still steps when requested."
    },
    {
      "priority": "verification",
      "detail": "The Prius power split and several motor/battery parameters remain modeled estimates. This inspection has not independently reproduced the original MotorTrend and Car and Driver measurements or verified hardware Safari."
    }
  ],
  "verification": {
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/46367259171",
    "vercel": "success at reviewed head",
    "diff_check": "clean against main",
    "inspector_local": "Typecheck and lint reached completion. First parallel run hit UI test time limits. Treat browser and hardware claims below as branch-reported unless separately verified.",
    "branch_log": "Branch log reports full npm run check and pinned Chromium results."
  },
  "acceptance": "On the integrated candidate verify continuous Prius paddles, drive modes, readouts and silence of simulated shift events in Live Drive, Tests and Drag. Preserve Civic stepped behavior, per-axle traction checks, the measured-versus-estimated provenance, and the pinned 83 plus owner cars with finite stock runs. Regenerate and compare stats and DATA_GAPS when relevant.",
  "dependency": "Eason owns merge authorization; original benchmark timing confirmation requires accessible source evidence.",
  "execution_policy": [
    "Own the branch objective end to end this session. Use the branch backlog to choose a substantial coherent batch, fix verified priority findings, inspect nearby defects and missing edge cases, and continue into the next highest-value unblocked work in scope. Finish with usable, verified changes.",
    "Make routine reversible decisions independently and record consequential assumptions. Diagnose setbacks, try authorized alternatives, and continue independent work. Surface genuine blockers with what they block, what you tried, and the exact input, access or owner decision required. Eason owns permissions, consequential product choices, and merging.",
    "Before wrapping up review the diff, run relevant checks including npm run check when feasible, regenerate affected outputs, and verify compatibility and source provenance. Record completed work, actual test evidence and remaining blockers in branch Claude.md. Keep measured data and estimates explicit and reuse the existing PR workflow."
  ]
}
```
