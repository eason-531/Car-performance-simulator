# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/cool-goodall-g1pgbu",
  "reviewed_head": "6d091574fbd86de6a70d4dc4b05d2811905b13c6",
  "claude_md": "8051745a7c0f373631e4dea120e2763bd3b5b08a",
  "log_commit": "6d091574fbd86de6a70d4dc4b05d2811905b13c6",
  "implementation": "77b2f619a04be8a8df60839ce21069ed9942c047",
  "implementation_range": "3ec90063104fd8791d16feec467a4cb312621d8d..6d091574fbd86de6a70d4dc4b05d2811905b13c6",
  "base": "3ec90063104fd8791d16feec467a4cb312621d8d",
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/18",
  "objective": "Complete the five Live Drive instrument clusters and global ACC following-gap controls, preserving default driving behavior and smooth gap changes.",
  "observations": [
    "The pinned PR has a substantive branch-specific Claude.md and six branch-local commits from the main merge base. Code and tests cover morphing and swipe switching, saved cluster choice, ACC presets and custom policies, and matching default-following fingerprints. The inherited Codex.md contained the earlier audio review.",
    "Factory default records are empty in src/assist/factoryAcc.ts:39. The simulator fallbacks are deliberate and labeled. The four bar positions are simulator design values. A factory entry needs exact-market documentation of fitment, the startup selection, and the setting's meaning."
  ],
  "findings": [
    {
      "id": "acc_blank_replaces_saved_gap",
      "priority": "P2",
      "files": [
        "src/views/AccView.tsx:60-67",
        "src/views/AccView.tsx:77-88",
        "src/views/AccView.tsx:183-191"
      ],
      "evidence": "Chromium production UI at reviewed_head: save fixed distance 40 m, clear the field, then Tab away. The empty field reports aria-invalid=true, yet the active value and localStorage change to 5 m. Number('') is zero and candidate accepts the clamped minimum despite the invalid field.",
      "impact": "Users can silently replace an active ACC setting with the shortest allowed gap while editing.",
      "acceptance": "Empty, whitespace-only, and non-numeric input must preserve the last valid saved and active setting on Enter, blur and navigation. Valid finite out-of-range input may retain the advertised clamp behavior. Cover active and inactive custom values, distance and time."
    },
    {
      "id": "acc_gap_mode_switch_braking_step",
      "priority": "P2",
      "files": [
        "src/assist/autoDrive.ts:257-263",
        "src/assist/autoDrive.ts:338-377"
      ],
      "evidence": "Independent pinned Lexus controller run, FIXED_DT 0.001 s: ego 20 m/s, lead 18 m/s at 42 m, ego accel 0. Change 2.0 s to fixed 50 m. On the first step targetAccel changes from -0.98 to -2.000000003 m/s² and approaching becomes true while the applied distance remains 45.000000001 m. The approach trigger selects the new policy's 0.5 m/s threshold immediately (prior time threshold 3 m/s).",
      "impact": "The policy switch alone triggers the approach state and changes requested braking before the distance blend takes effect. Pedal slew still limits what is applied to the car.",
      "acceptance": "Add regressions for time-to-distance and distance-to-time transitions while closing on a lead, including closure rates between 0.5 and 3 m/s and interrupting an in-progress blend. No discontinuity attributable only to the settings switch. Preserve normal lead cut-ins, collision-avoidance behavior, and default fingerprints."
    },
    {
      "id": "acc_queued_gap_uses_later_choice",
      "priority": "P2",
      "files": [
        "src/hooks/useDriveSimulation.ts:384-392",
        "src/hooks/driveScheduler.ts:70-99"
      ],
      "evidence": "The queued callback reads gapRef.current at execution. Pinned scheduler/LiveDriveLoop fixture with the hook's closure, a 120 s backlog, and 1.0 s at t=120.010 followed by 2.5 s at t=120.110: both queued commands apply 2.5 s, including at the earlier timestamp.",
      "impact": "The second choice reaches the simulation early, skipping the first and changing the blend path during catch-up.",
      "acceptance": "When two distinct gap selections are queued during a backlog, each policy must take effect at its own logical time in the proper order, with the same result as a foreground reference."
    },
    {
      "id": "acc_cluster_loses_out_of_range_target",
      "priority": "P3",
      "files": [
        "src/components/cluster/Cluster.tsx:195-205",
        "src/components/cluster/Cluster.tsx:240-247",
        "src/assist/accGap.ts:62-66"
      ],
      "evidence": "Chromium production UI at 1133×744 in cluster 5: the target bracket renders at fixed 130 m, vanishes at 131 m and 250 m, and the numeric target remains. The accepted fixed range extends to 250 m; long time gaps can also exceed 130 m.",
      "impact": "The graphic stops representing the target in part of the supported setting range.",
      "acceptance": "Represent out-of-view targets explicitly or scale the road so the target remains identifiable, while keeping measured lead and target distinct. Verify 130/131/250 m and a long time target at speed."
    },
    {
      "id": "acc_default_fingerprints_depend_on_node_runtime",
      "priority": "P3",
      "files": [
        "src/assist/__tests__/accDefault.test.ts:12-36",
        "src/assist/__tests__/accDefault.test.ts:46-54",
        "package.json:8-10"
      ],
      "evidence": "Node 24.22.3 full suite has 2 failing hashes, Lexus and Škoda. The pinned base and reviewed branch reproduce the same speed/distance/throttle/brake samples exactly on Node 24, and also exactly on Node 22.23.5. The Node 22-focused golden file passes all 4 tests. The raw IEEE-754 bytes are runtime-sensitive.",
      "impact": "A declared-compatible local Node runtime can report a default-physics regression despite identical same-runtime branch and base samples.",
      "acceptance": "Keep a reproducible default-behavior check across supported runtimes, with evidence of what sensitivity is retained. Preserve detection of meaningful changes to the default driving traces."
    }
  ],
  "verification": {
    "reviewed_head": "6d091574fbd86de6a70d4dc4b05d2811905b13c6",
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/46440847176",
    "vercel": "success",
    "diff_check": "clean against the main merge base",
    "independent": "At this pinned head, local typecheck, lint, production build and diff check passed. Node 24.22.3 full suite: 1628 passed, 2 runtime-specific golden hashes failed, 1 env-gated generator skipped. The four golden tests passed on Node 22.23.5. Three 60 s default simulations (omitted and explicit simulator default) matched the main merge base sample-for-sample in both Node versions. Branch GitHub CI passed.",
    "browser": "Headless Chromium 158.0.8127.0, production build of this pinned head: all 60 Lexus layout/assist combinations and all six touch-gesture checks passed across two requested landscape, two portrait and two desktop sizes. At 1024×768 and 1133×744 all five layouts fit with both paddle centres hit-testable at scroll 0; lowest labels were 10.1 px and 9.4 px and paddles ended at 665.4 px and 646.4 px respectively. Motion checks at simulated 60/120/144 Hz: 30/32 passed on the first run; 60 Hz jitter next-button and 144 Hz jitter interrupted cases had not settled within the capture window. Both cases passed three isolated reruns apiece. Keep the loaded-run variability visible.",
    "device_gaps": "Native iPad Safari (toolbar/safe area, real touch, ProMotion), Firefox and desktop Safari are unverified. Simulated refresh scheduling is not a hardware refresh check.",
    "prior_layout": "This branch changes the dashboard, so the existing viewport regression was rechecked for this review. The owner directive has already been handed off.",
    "captures": "https://github.com/eason-531/Car-performance-simulator/blob/6d091574fbd86de6a70d4dc4b05d2811905b13c6/docs/cluster-review/README.md"
  },
  "dependencies": [
    "Native iPad Safari (real touch, toolbar and safe-area behavior) and actual high-refresh hardware for device sign-off.",
    "Manufacturer documentation for any factory-default record, starting with the exact Taiwan Lexus configuration if available.",
    "Eason owns merge authorization."
  ],
  "execution_policy": [
    "Own this branch objective end to end. Choose a substantial coherent batch from the branch backlog. Resolve verified priority findings, independently inspect affected flows for closely related defects and missing edge cases, and continue into the next highest-value unblocked work in scope. Complete usable and verified work and avoid arbitrary quotas, unrelated changes, or stopping after one fix when more is safely achievable.",
    "Make routine reversible engineering decisions independently and record consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and continue independent work. If a blocker prevents completion or verification, report what remains, its impact, prior attempts, and the exact input, access, decision or action needed. Escalate genuine Eason dependencies, including permissions, consequential choices and merging, promptly. Use Claude.md and the PR for recoverable setbacks and ordinary progress.",
    "Review the diff and run relevant checks including npm run check when feasible. Regenerate affected outputs, verify compatibility and source provenance, and record completed work, actual evidence and outstanding blockers in branch Claude.md under its current rules. Keep measured data and assumptions explicit. Reuse the existing PR workflow."
  ]
}
```
