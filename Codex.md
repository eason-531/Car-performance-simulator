# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/awesome-davinci-bkozgb",
  "reviewed_head": "c40824f8e1634d8679eaecc4a9fcc249e2d92d2e",
  "claude_md": "6fb61eb0a7f0883945d620c544d7db340a316d2d",
  "log_commit": "c40824f8e1634d8679eaecc4a9fcc249e2d92d2e",
  "implementation": "adcf6124c2619d23dc5c5b76e8bae2c4bf4670ef",
  "base": "f71494ed528d95442ae4cdee462edde9321736b4",
  "implementation_range": "f71494ed528d95442ae4cdee462edde9321736b4..c40824f8e1634d8679eaecc4a9fcc249e2d92d2e",
  "pull_request": "https://github.com/eason-531/Car-performance-simulator/pull/19",
  "objective": "Complete the dashboard rendering corrections and the scoped ACC settings/display fixes from the December 1 preview.",
  "observations": [
    "The branch-local diff aligns value fill and needle geometry, rounds angular label bends and fades crowded labels, and replaces the ACC lane SVG with a canvas backed by a single lane scene.",
    "The previous blank ACC input failure and missing out-of-range target marker are fixed here. On the pinned Chromium production build, clearing the active fixed 250 m field made it invalid, and Tab restored 250 while retaining the active 250 m. The configured 250 m target is represented in the ACC scene by the beyond-range marker.",
    "The exact preview build in the user's recording was inferred from matching the layouts and recorded behavior. Its Vercel URL required sign-in. The branch work is based on verified PR #18 head f71494e."
  ],
  "findings": [
    {
      "id": "acc_canvas_not_fully_cleared_after_switch",
      "priority": "P2",
      "files": [
        "src/components/cluster/Cluster.tsx:222-251",
        "src/components/cluster/Cluster.tsx:480-484"
      ],
      "evidence": "Pinned production build, Chromium touch emulation, Lexus, 390×844 CSS px, DPR 1, prefers-reduced-motion: reduce. Start on layout 5, choose layout 1, wait 900 ms. The cluster is on layout index 0 and laneScene is null, but the 336×121 backing canvas still has all 3,074 nontransparent pixels, max alpha 255. DPR 2 at the same viewport leaves 5,417 of 10,918 pixels, and 1024×768/DPR 1 leaves 5,035 of 14,430. With normal motion 390×844/DPR 1 leaves 600 low-alpha pixels. The hidden-scene clear runs under the prior scene transform (0.336 at 390×844/DPR 1) so it fails to cover the backing store. The visible paint path explicitly resets that transform before clearing.",
      "impact": "A full-opacity frozen road or cars can remain over a different dashboard following a reduced-motion layout change. The normal animation can also leave faint residual pixels.",
      "acceptance": "When the lane scene becomes hidden, the entire canvas is visually clear regardless of prior scale, translation or DPR. Verify transitioning out of and back into ACC at 390×844 and 1024×768, with reduced motion and with animation; include DPR 1 and 2. Preserve the ACC road and target when the scene is visible. Add a check at the browser canvas/pixel level or equivalent that would fail on this head."
    }
  ],
  "outstanding": [
    "Native iPad Safari should confirm stale lane bodies no longer appear in stop-and-go traffic, steady and shifting needle/fill agreement, angular labels and swipe feel with actual Safari toolbars. The owner-observed low repaint cadence has no confirmed cause.",
    "Integration dependency: #19 is stacked on open draft #18. The parent still carries the controller mode-switch and queued-gap findings. This branch-local diff leaves those controller files unchanged."
  ],
  "verification": {
    "github_ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/46594380827",
    "vercel": "success",
    "diff_check": "clean against the PR base",
    "local": "Node 22.23.5 typecheck, lint, Vite build and diff --check passed. Full suite 1653 passed, 1 failed, 1 env-gated skip. The failure is an inherited local JSDOM animation assertion at src/__tests__/Cluster.ui.test.tsx:142-146 (layout remains 4 after a 1000 ms wait). It repeated in focused runs on this head and on PR #18's 6d09157, whose source tree matches the base f71494e. In Chromium the switch reached layout 0; GitHub CI passed. Keep the local JSDOM result visible without attributing it to a new product regression.",
    "browser": "Independent pinned Vite production build in Chromium 158.0.8127.0: Lexus passed 60 viewport/layout/assist combinations and six touch-gesture checks, including 1024×768 and 1133×744 landscape with Auto Drive on and off, portrait and desktop sizes. Cadillac 120 Hz simulated jitter/dropped-frame swipe run measured at most 0.13 rpm fill-to-needle disagreement, 236/236 moving frames with live values, and zero page errors. Native hardware coverage is pending. The canvas-retention repro is an additional check beyond the viewport harness.",
    "captures": "https://github.com/eason-531/Car-performance-simulator/blob/c40824f8e1634d8679eaecc4a9fcc249e2d92d2e/docs/cluster-review/dashboard-fixes/README.md",
    "limitations": "Chromium touch and simulated refresh, with no native iPad Safari or actual high-refresh display tested."
  },
  "dependencies": [
    "Access to a native iPad Safari session for the device-specific behavior and toolbar verification.",
    "Eason owns the integration and merge decision for the stacked PRs."
  ],
  "execution_policy": [
    "Own this branch objective end to end. Choose a substantial coherent batch from the branch backlog, resolve verified priority findings, independently inspect affected flows for closely related defects and edge cases, and keep advancing the next highest-value unblocked work in scope. Finish usable and verified work without arbitrary quotas or unrelated changes.",
    "Make routine reversible engineering decisions independently and log consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and keep independent work moving. Surface genuine blockers promptly with what is pending, impact, prior attempts and the exact input, access, decision or action needed. Escalate Eason dependencies including permissions, consequential product choices and merging. Record routine recoverable work in Claude.md and the PR.",
    "Review the diff and run relevant checks including npm run check when feasible. Regenerate affected outputs, verify compatibility and source provenance, and record what was completed, actual evidence and remaining blockers in branch Claude.md. Keep measured data and assumptions explicit and reuse the existing PR workflow."
  ]
}
```
