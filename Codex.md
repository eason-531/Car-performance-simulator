# Purpose: Codex logs code reviews, instructions, and handoff tasks here; Claude executes them.
# Rule 1 (Claude): Treat this file as your active prompt and to-do list.
# Rule 2 (Codex): Write in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Codex): Clear all previous entries before writing a new handoff to keep the file clean. Exclude content from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```json
{
  "schema": "codex-branch-review/v1",
  "branch": "claude/keen-goldberg-o3ruz0",
  "reviewed_head": "9e1267007c79d0d8f0c1324fdd1e34126e965504",
  "claude_md": "5c8717b467fb3226759137a128d481d44b5416e8",
  "log_commit": "9e1267007c79d0d8f0c1324fdd1e34126e965504",
  "implementation": [
    "b87054095c1ffc22dccbca9fd63863b82759af15",
    "6cd298696ad042c4e3d2438bc7b078fbbb7e5710"
  ],
  "base": "41e85c67b7382df3099334a84e4fe3d5a8a600f3",
  "pull_request": null,
  "objective": "Finish reliable Live Drive Neutral and protect existing profiles, gearing and audio evidence through updates.",
  "observations": [
    "The pinned commits and new Claude.md entries corroborate Live Drive Neutral and fixes to the prior review. Neutral decouples propulsion, allows ICE free revs and coasting, cancels Auto Drive and cruise, and waits for revs to fall before engaging drive near standstill.",
    "The previous gearing reset case is covered by unit and UI tests. The older app now blocks writes when a newer profile exists at mount, and exports that profile's raw domains. The audio report separates matched-RPM from fixed-duration results and rejects short or small-overlap windows."
  ],
  "findings": [
    {
      "id": "open_older_tab_overwrites_newer_profile",
      "priority": "P2",
      "files": [
        "src/state/AppState.tsx:126-155",
        "src/state/AppState.tsx:200-214",
        "docs/user-profile.md:50-57"
      ],
      "evidence": "The provider captures profile metadata once. In an isolated app-level probe, the old provider mounted with v1, then the shared store gained v2 metadata, newer settings and a future results envelope. A routine distance change rewrote settings from stale state, removed the newer Lexus tune and changed the newer sound preference. The v2 metadata stayed intact.",
      "impact": "The startup guard closes the original repro but an already-open tab can still destroy data after a newer build migrates the shared profile.",
      "acceptance": "Verify two-tab version changes and guard every persistent profile write, including settings, results, bindings and restore, against the live version. Older tabs can continue session-only and disclose that state. Preserve all raw domains after an upgrade followed by stale-tab edits."
    },
    {
      "id": "neutral_defaults_displace_existing_custom_bindings",
      "priority": "P2",
      "files": [
        "src/input/bindings.ts:68-75",
        "src/input/bindings.ts:91-101",
        "src/input/bindings.ts:209-219",
        "src/input/bindings.ts:254-265"
      ],
      "evidence": "The unchanged v1 bindings parser fills new Neutral defaults before ordering duplicate actions. A valid old custom Reset=G loaded with Reset unbound, and InputRouter dispatched Neutral for G in the isolated probe.",
      "impact": "Upgrading can take an existing custom input away and silently make it disengage propulsion and assists in Live Drive.",
      "acceptance": "Existing explicit keyboard/controller mappings win over new Neutral defaults. Test an old G binding, an old right-stick-click binding, and clean defaults while leaving Neutral available by button or optional reassignment."
    },
    {
      "id": "profile_backup_omits_compatible_preserved_data",
      "priority": "P3",
      "files": [
        "src/storage/settings.ts:197-231",
        "src/state/AppState.tsx:181-209",
        "src/storage/profile.ts:114-124",
        "docs/user-profile.md:63-88"
      ],
      "evidence": "A Controls > Profile export on current-version data dropped a future field inside the Lexus tune, a future car's tune and that car's favourite despite all three still being present in storage. Export passes sanitized app state plus unknown top-level fields only. Restore also keeps only top-level extras.",
      "impact": "A backup transferred or restored through an older compatible build can lose otherwise preserved settings.",
      "acceptance": "Verify backup export and import preserve compatible unknown-car tunes, extra fields of existing tunes, and favourites, or explicitly refuse incompatible data before replacement; prove an export/restore round trip."
    },
    {
      "id": "matched_roll_on_report_accepts_different_gears_or_failed_audio_measure",
      "priority": "P3",
      "files": [
        "scripts/audio-review/app-check.mjs:327-354",
        "scripts/audio-review/app-check.mjs:702-721"
      ],
      "evidence": "The matched helper requires one gear per segment but never compares them. A pinned helper probe with matched RPM and 35/100% pedals accepted gear 2 versus gear 4 and a missing WAV, returning valid:true, null loudness readings and 0 LU contrast. The real Chromium run also rejected the LFA at 55 RPM overlap, far below the 300 RPM threshold, yet wrote its report and moved on with exit 0. Huracán and TT RS had valid measured comparisons.",
      "impact": "The review tool can emit fabricated or cross-gear evidence after a regression or failed measurement.",
      "acceptance": "Both windows must use the intended same gear and have finite audio readings. Invalid or missing comparisons must fail the evidence run, including missing FFmpeg measurements and gear mismatch. Preserve the explicit fixed-time vs matched-RPM labels. Ensure each requested car produces a valid paired run under the normal evidence path, and expose actionable setup or capture failures."
    }
  ],
  "open_items": [
    "Confirm proposed Neutral behavior with per-car stationary rev-limit data if available. Current model omits those caps and converter drag. Native iPad Safari touch/audio and human listening remain open."
  ],
  "dependencies": [
    "Eason owns opening any PR or merge. Hardware or a tester with an iPad is needed for native Safari input/audio and listening sign-off."
  ],
  "execution_policy": [
    "Own the current objective end to end in this work session. Use the handoff and current branch backlog to choose a substantial, coherent batch. Resolve verified priority findings, independently inspect the affected flow for closely related defects and missing edge cases, and continue into the next highest-value unblocked work within the approved branch scope while capacity remains. Complete the work to a usable and verified state. Avoid arbitrary quotas, unrelated changes, and stopping after the first fix when more relevant work can be completed safely.",
    "Do all you can within the approved scope, and escalate to Eason only when you hit a genuine blocker. Make routine, reversible engineering decisions independently and log consequential assumptions. Diagnose setbacks, try reasonable authorized alternatives, and keep advancing independent work. If an obstacle still prevents a concrete part of the objective from being completed or verified, record what is pending and surface it in the handoff or review summary with what it blocks, what you already tried, and the exact input, access, decision, or action needed. Flag obstacles that require Eason's intervention, including permissions, consequential product choices, and merging, as soon as they are identified and continue independent work while waiting. Keep recoverable setbacks and ordinary progress in the normal Claude.md and PR records.",
    "Before wrapping up, review the diff, run the relevant checks (including npm run check when feasible), regenerate affected outputs, and verify compatibility and source provenance where applicable. Record completed work, evidence, checks actually run, and remaining blockers in the branch's Claude.md under its existing rules. Keep measured data and assumptions explicit. Reuse the existing PR workflow."
  ],
  "verification": {
    "ci": "https://github.com/eason-531/Car-performance-simulator/actions/runs/48977896425 passed install, typecheck, lint, tests and build at 9e12670.",
    "local": "Node 22 local npm run check passed typecheck and lint, then 1,778 tests passed, two skipped, one failed at the existing immediate Auto Drive engagement assertion. The focused Auto Drive, Neutral UI and physics, profile and gearing rerun passed 47/47. Independent production build passed with existing chunk warning. git diff --check clean.",
    "audio": "Pinned production Chromium 158.0.8127.0 Neutral checks for IS200t, Superb and LFA completed with zero page errors, detector clicks or dropouts. Rev-range check returned exit 0 with 8.3 LU Huracán, 7.3 LU TT RS and LFA rejected at 55 RPM overlap; one LFA detector hit, no dropouts or page errors. Supplemental probes reproduced the profile, binding and measurement findings. Native Safari and human listening remain unverified."
  }
}
```
