# Drive modes: Normal and Sport

One drive mode for every car, chosen in Live Drive's top bar next to Auto / Manual and saved with the
other settings (Normal by default; a save from before this change opens in Normal). For now it changes only
how the automatic picks gears at part throttle. Manual shifting, single-speed electric cars and CVTs are
unaffected. The cluster shows **S** instead of **D** in Sport.

## What each mode does

| | Normal (economy) | Sport |
| --- | --- | --- |
| Steady cruise | Highest gear whose predicted pedal (same wheel torque in that gear) is ≤ 50 % with the engine ≥ max(1,150 rpm, 1.55 × idle) | Part-throttle upshifts from about 3,200 rpm; at least 2,000 rpm after an upshift |
| Upshift hysteresis | New gear's rpm ≥ 1.12 × its downshift line at (load + 0.1) | Schedule only |
| Part-throttle downshift line | 1,100 rpm (or 0.88 × the floor) up to 3,300 rpm by pedal² | 1,800 rpm up to 3,300 rpm by pedal^1.3 |
| Part-throttle downshift must be asked for | 0.6 s | 0.25 s |
| Full throttle, kickdown (pedal ≥ 0.85), coasting downshifts | Same as Sport | Same as Normal |

The economy upshift waits for a light, steady pedal (2–60 %), no brake, and at least 1 s in the current
gear. The predicted pedal comes from the engine model (friction plus pedal × the rest of the full-load
torque), so a car with little torque in hand at low revs stays a gear lower. The N e-Shift virtual gearbox
on the Ioniq 5 N follows the same rules.

**Taycan (two-speed rear axle).** Porsche describes first gear as used mainly in Sport and Sport Plus, with
Normal starting and running in second ([Porsche Newsroom, Taycan powertrain](https://newsroom.porsche.com/en/products/taycan/powertrain-18555.html);
[Motor1, 2020 Taycan debut](https://www.motor1.com/news/368730/2020-porsche-taycan-debut-official/)).
In Normal it uses 2nd unless the pedal is at least 80 % below 60 % of the change speed, returns to 2nd
after 1 s below 45 % pedal, and picks its gear from the pedal at rest. Sport keeps the earlier
first-gear schedule. A deep pedal takes first at once in both modes: Normal used to wait until 0.4 s after
the last change, so a rolling kickdown straight after a shift differed from Sport (Codex P2, fixed on PR #20).

**When a change applies.** Switching Normal/Sport (or Auto/Manual, or the simulated gears) is a command at its
moment, like the paddles and cruise buttons: if the page is catching up on time it owed (a hidden or frozen
tab), the owed steps keep the previous setting (Codex P3, fixed on PR #20).

## Results

[cruise-gears.md](cruise-gears.md) lists every geared car's cruise gear and engine speed at 50, 80 and
110 km/h: before (the single schedule at 3b063f1), Normal and Sport. Summary:

| Speed | Median rpm before / Normal / Sport | In top gear (of 76) | Runs changing gear while held |
| --- | --- | --- | --- |
| 50 km/h | 1538 / 1393 / 2547 | 2 / 6 / 0 | 1 / 0 / 0 |
| 80 km/h | 1733 / 1577 / 2823 | 30 / 53 / 2 | 0 / 0 / 0 |
| 110 km/h | 2033 / 1982 / 2965 | 63 / 75 / 10 | 0 / 0 / 0 |

At 80 km/h, for example: Cadillac CT5-V Blackwing 8th at 1,595 rpm before, 9th at 1,290 in Normal and 5th
at 2,849 in Sport; Lexus IS 200t 7th / 8th / 4th; Taycan 1st at 9,267 rpm before and in Sport, 2nd at 4,877
in Normal.

In the browser (production build, 1024×768, `scripts/drive-modes/browser-check.mjs`): the Cadillac on the
game's cruise control at 80 km/h held 9th at about 1,320 rpm in Normal and 5th at about 2,880 rpm in Sport
with no gear change while held; after a reload Sport was still selected and the cluster showed S; the
Lexus kept Sport (S) and a Tesla kept Sport selected (cluster EV).

## Checks

- `src/physics/__tests__/driveMode.test.ts`: every stepped car at 80 km/h on cruise holds its gear in both
  modes, Normal's gear ≥ Sport's and its rpm ≤ Sport's; Normal below 2,000 rpm unless already in top gear,
  Sport above 1,800; the Cadillac, Lexus and Superb at 50/80/110 km/h; the Ioniq 5 N e-Shift and the
  Taycan; a 12 s full-throttle trace is identical in both modes for all 86 playable cars; so is a rolling
  full-throttle request from a matched state (every playable car, inside and past the shift cooldowns, and the
  Taycan from 2nd at 36 km/h); kickdown from cruise is one shift of two or more gears; the rule-level cases (economy upshift, braking, cooldown, deep
  pedal, load, hysteresis, a brief pedal stab against a held one).
- `src/hooks/__tests__/driveScheduler.test.ts` (a mode change made during a 120 s catch-up matches the run with
  no backlog to one 1 ms step; written at once it drove the owed two minutes in Sport, 730 m further) and
  `src/hooks/__tests__/useDriveSimulation.modes.test.tsx` (the saved mode from the first step, kept across cars;
  a change during catch-up waits for its time).
- `src/storage/__tests__/storage.test.ts` (old saves open in Normal; bad values are dropped) and
  `src/__tests__/Cluster.ui.test.tsx` (the switch, S/D/EV on the cluster, kept across cars and a reload).
- `CRUISE_REPORT=<file.json> npx vitest run src/physics/__tests__/cruiseReport.test.ts` then
  `node scripts/drive-modes/render-cruise-report.mjs <before.json> <after.json> docs/drive-modes/cruise-gears.md`
  regenerates the table.
