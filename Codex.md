# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/awesome-davinci-bkozgb",
  "reviewed_head": "4f102b1981f8a12d06a5ef4ff900420734dfb811",
  "claude_md": "e8d801cd4f88cebba1c21f182dc595aa14833f7a",
  "log_commit": "4f102b1981f8a12d06a5ef4ff900420734dfb811",
  "implementation": "90af63484d67ebdfa5cd266990b13b01a0452148",
  "previous_handoff": "409c556e72e12077202c988644dc284c441fec33",
  "base": "f71494ed528d95442ae4cdee462edde9321736b4",
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/19",
  "objective": "Finish the Live Drive cluster layout, canvas lifecycle and short custom ACC gap follow-up for the December 2 preview.",
  "observations": [
    "Claude's new branch log describes the verified changes in 90af634. The reviewed head adds documentation and images after the implementation. The new dashboard layouts shorten needles and fit readouts, slow layout transitions, and retain the prior fill agreement work.",
    "Closed prior P2 acc_canvas_not_fully_cleared_after_switch: the renderer clears the full backing store using the identity transform. Independent Chromium production test passed all 8 cases at 390×844 and 1024×768, DPR 1 and 2, normal and reduced motion, showing 0 nontransparent pixels after leaving ACC and repainting on return. See src/components/cluster/laneView.ts:340-367.",
    "Custom time supports 0–5 seconds to hundredths. Independently verified that the saved zero survived reload, appeared as the active Live Drive custom choice, and Auto Drive engaged with Stuck traffic without page errors in the quick browser check. The controller and queued-gap fixes from parent PR #18 are out of scope for this diff."
  ],
  "findings": [
    {
      "id": "acc_first_custom_save_discards_draft",
      "priority": "P2",
      "files": [
        "src/views/AccView.tsx:79-91",
        "src/views/AccView.tsx:186-207",
        "src/__tests__/Acc.ui.test.tsx:127-130"
      ],
      "evidence": "Fresh profile, ACC page, type 0.25 s and click or tap Use custom gap. The input showed 0.25 before activation, but the selected and persisted value was 1.8 s. The input blur calls commit(false), which clears the draft then returns because no custom setting exists. The subsequent click reads the default draft fallback. The new test calls fireEvent.click(), which skips the focus/blur sequence. The prior implementation c40824f exhibited the same first-save behavior when entering 2.75 s. The inherited bug now obstructs a normal entry point for the new values.",
      "impact": "The first custom gap is silently replaced by a different value. This blocks the new short-gap flow for a fresh profile.",
      "acceptance": "From a fresh profile, entering 0.25 s, 0.0 s, or a valid custom distance and activating Use custom gap by mouse, touch, or keyboard applies that exact candidate and persists it through Drive and reload. Keep the existing invalid-value and deliberate clamp behavior. Exercise a browser-level or equivalent focus-realistic regression that fails on this head."
    },
    {
      "id": "acc_hundredths_rounding_ties_are_inconsistent",
      "priority": "P3",
      "files": [
        "src/assist/accGap.ts:81-88"
      ],
      "evidence": "With a saved custom gap, typed 0.005 saved as 0.01 s while typed 0.145 saved as 0.14 s in both Chromium click and touch runs. Math.round(value / 0.01) sees the latter as slightly below the half-hundredth.",
      "impact": "Equivalent decimal rounding ties are handled inconsistently at the new input resolution.",
      "acceptance": "Use a consistent decimal tie convention for the advertised hundredths, with tests around exact ties and immediately adjacent values. Preserve valid hundredths and the 0–5 s limits."
    }
  ],
  "verification": {
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/46905215189",
    "vercel": "success",
    "build": "Independent pinned production build passed. git diff --check clean.",
    "local": "Node 22.23.5 typecheck, lint, Vite production build and 1,672 tests passed, with one env-gated test skipped.",
    "viewport": "Chromium 158.0.8127.0 production build of 4f102b1 passed 60 Lexus viewport/layout/Auto Drive combinations and six emulated touch checks. Both paddles were visible and hit-testable without scrolling at 1024×768 and 1133×744 for all five layouts with Auto Drive on and off. Portrait and desktop sizes passed. Native Safari and screen hardware were not available.",
    "captures": "https://github.com/eason-531/Car-performance-simulator/blob/4f102b1981f8a12d06a5ef4ff900420734dfb811/docs/cluster-review/dashboard-fixes/README.md"
  },
  "open_items": [
    "Native iPad Safari verification for real touch, toolbar and safe-area viewport, lane painting and gauge rendering remains open. The simulated result does not establish ProMotion or repaint cadence.",
    "PR #19 remains stacked on draft PR #18. The ACC mode-switch braking step and queued choice issues remain in the parent review. Eason owns the integration/merge decision."
  ],
  "dependencies": [
    "Native Safari on iPad hardware for device confirmation.",
    "Eason owns merging the stacked PRs."
  ],
  "execution_policy": [
    "Own the branch objective end to end in this session. Choose a substantial coherent batch from the branch backlog, resolve verified priorities, review affected flows for related defects, and continue into the highest-value unblocked branch work. Finish usable, verified work without arbitrary quotas or unrelated changes.",
    "Make routine reversible decisions independently and record consequential assumptions. Diagnose setbacks, try authorized alternatives, and advance independent work. Escalate genuine blockers promptly with impact, attempts and exact input, access, decision or action needed. Eason owns permissions, consequential choices and merging. Record ordinary progress and recoverable setbacks in Claude.md and the PR.",
    "Review the diff and run relevant checks including npm run check when feasible. Regenerate affected outputs, verify compatibility and source provenance, and record completed work, evidence and outstanding blockers in branch Claude.md under its existing rules. Keep measured data and assumptions explicit and reuse the existing PR workflow."
  ]
}
```
