# Car Performance Simulator

An interactive, physics-based performance simulator built with React,
TypeScript and Vite. It centres on the owner's two cars (**My Garage**) and adds
a researched catalog of 73 stock configurations, 64 of which can be driven,
tested, raced and tuned, plus a growing set of playable hypercars (10 so far). It runs entirely in the browser (no backend, no paid
APIs) and is designed for iPad Safari.

*This project is held by Eason and built mainly with Claude and ChatGPT.*

| Live drive | Acceleration tests |
|---|---|
| ![Live drive](docs/screenshots/drive.jpg) | ![Tests](docs/screenshots/tests.jpg) |
| **Drag race** | **Dyno** |
| ![Drag race](docs/screenshots/drag-race.jpg) | ![Dyno](docs/screenshots/dyno.jpg) |

## Features

- **Live drive.** A real-time cockpit with five instrument-cluster layouts:
  two large round dials with a compact centre display; a wide angular layout
  with mirrored scales and a central digital speed; one large central rpm dial
  (motor power on an electric car) with compact supporting dials; a digital
  layout with oversized speed, a horizontal rpm or power bar and compact
  telemetry; and an adaptive-cruise layout with the lead car and lanes, the
  set speed, the gap choice and the lead and target distances. Every layout
  keeps the speed, rpm or power, the gear or drive state (gear and D/M, EV and
  D on a single-speed drive, e-CVT and D on the Prius), the warning lights
  (traction control, speed limiter, rev limiter, Auto Hold, lock-up/clutch,
  boost and launch control) and the assist status in view. Swipe the cluster
  sideways to switch (or use the small ‹ · · · · › buttons under it, also with
  the keyboard); the cluster transforms from one layout into the next while
  the readings stay live, and the choice is remembered. On every layout, and
  mid-transition, a needle or bar marker and its value fill show the same
  value and meet exactly: the fill ends square on the needle's line (no
  rounded end running past it), and needles turn smoothly with the value. A
  needle never reaches its numbers (one resting on 0 km/h no longer covers the
  "0"), and the dials, the centre display, the warning lights and long status
  texts (set smaller, then on two lines) keep clear of each other. A change of
  layout takes about 0.7 s. The
  angular layout's scales turn through rounded bends so the labels either side
  stay apart. The adaptive-cruise layout draws the road ahead in perspective on
  a canvas each frame, from the same simulated cars as the road strip: each
  car from its rear to its front bumper in its lane, the lead highlighted by
  identity, distant cars fading out by distance, and a target beyond the
  drawn road marked at its far end. The Hyundai Ioniq 5 N
  offers N e-Shift (a simulated 8-speed with a hard limiter and a shift jolt)
  as an explicit switch, off by default and never used by the tests.
  - Touch pedals: press higher for more pedal, and both pedals can be used at
    once for left-foot braking. Shift paddles sit between them, with cruise
    control under the paddles.
  - Layout on a landscape iPad (and any landscape screen up to 900 px tall):
    the cluster, both shift paddles and the pedals fit on one screen with the
    browser toolbars shown. The cluster takes what height is left (up to
    360 px, down to 170 px), the lane buttons and the Auto Drive switch share
    one row under the road, and the traffic / road settings, the following-gap
    choice and the performance timer sit below the driving controls.
  - Automatic or manual shifting.
  - **Neutral (N)**, at a standstill or while driving: the **N** button (or
    `G`, or the controller's right-stick press) disconnects the drive, so the
    car coasts and the accelerator revs the engine freely: a part pedal holds
    the revs (about 2,000 rpm at 30 % and 3,150 at 50 % on the IS 200t), a
    floored pedal bounces it on the rev limiter, and the sound follows.
    Selecting drive again (N, Auto or Manual) works at any speed and picks the
    gear for the road speed; near standstill it waits, throttle closed, until
    the engine is back near idle (the cluster shows N→D), so a revved engine is
    never dropped into gear. Auto Drive and cruise switch off in N. Details
    and in-app measurements:
    [`docs/audio-review/neutral`](docs/audio-review/neutral/README.md).
  - **Drive mode: Normal or Sport** (one setting for every car, remembered;
    Normal by default). For now it changes only how the automatic picks gears.
    **Normal** behaves like a modern economy-minded automatic: holding a steady
    speed that needs little power, it settles in the highest gear that keeps
    the engine above about 1,150 rpm with at least half its torque in reserve
    (a Cadillac CT5-V Blackwing cruises at 80 km/h in 9th at about 1,300 rpm),
    and a part-throttle downshift must be asked for for 0.6 s, so it does not
    hunt. **Sport** holds lower gears and keeps the engine above about
    2,000 rpm (the same car runs 5th at about 2,850 rpm) and downshifts after
    0.25 s. Full throttle and kickdown are identical in both, so benchmarks,
    tests and drag runs do not change. The Ioniq 5 N's N e-Shift follows the
    same rules; the Taycan's two-speed axle starts and cruises in 2nd in Normal
    unless the pedal is pressed hard (as Porsche describes) and keeps the
    earlier first-gear schedule in Sport. The cluster shows S instead of D in
    Sport. Manual shifting, single-speed electric cars and CVTs are unaffected.
    `docs/drive-modes/cruise-gears.md` lists every geared car's cruise gear and
    engine speed at 50, 80 and 110 km/h before and in both modes.
  - A GPS-style performance timer records 0–100, 0–200 and ¼ mile while you drive.
  - **Auto Drive** (off by default): a simulator aid that works the accelerator
    and brake for you in any playable car. It holds 100 % throttle while the
    lane is clear (or the cruise set speed, if you set one as a cap), lifts and
    brakes for slower traffic, follows at the chosen gap (by default a
    2-second gap) and eases back when the lane clears.
  - **ACC settings** (ACC page): the following gap for Auto Drive on every
    car: Default, four quick presets, or your own time gap in seconds or
    distance in metres. See [Following gap](#following-gap-acc-settings).
  - **Cruise control**: SET, +, −, CANCEL and RESUME hold a speed with the
    accelerator only; you brake for traffic.
  - **Traffic and lanes**: a three-lane road across the full width, with seeded
    traffic from *Very sparse* to *Heavy*, a stop-and-go *Stuck* queue, an
    *Auto* mix that changes over time, and two repeatable tests. *Taiwan* and
    *Autobahn* presets set how traffic behaves, with an adjustable limit for
    traffic. You change lanes yourself with the lane buttons. The density or
    test, its seed, the road preset and the limit are remembered for the next
    drive. See [Auto Drive and traffic](#auto-drive-and-traffic).
- **Acceleration tests.** 0–100 and 0–200 km/h, 100–200, 0–60 mph, 60 ft, ⅛ and
  ¼ mile with trap speeds, and 1 km. Choose a brake-boost or a standard launch.
  - Speed, rpm (shift pattern) and boost traces share one crosshair.
  - Optional overlay of the other car's run.
  - Published reference figures are shown alongside for comparison.
- **Drag race.** Lexus against Škoda, or any car against itself stock vs tuned,
  over ⅛ mile, ¼ mile, ½ mile or 1 km (the lanes and the distance are
  remembered). A Christmas-tree countdown is followed by a chase camera, a
  minimap and a results card with winner, margin, ET and trap. Past the line
  each driver lifts and brakes gently to a stop (simulated, so the engine falls
  away through its coasting downshifts), and the sound follows: the engine goes
  off load, tyre roar and brake hiss remain, and the car fades and dulls with
  distance from the camera, which follows the leader and stops at the finish
  line. A car far behind the leader is quieter too, and the sound fades out at
  the end of the playback. Before, a finished car kept sounding at full
  throttle until the race ended.
- **Powertrain sound** (speaker button in Live Drive, Tests and Drag Race; off
  until you tap it; the choice is remembered, and a saved "on" starts with the
  first tap or key press, since browsers only start audio from one). Every playable car has an engine or motor voice driven by
  the simulation: rpm, pedal, boost, rev limiter and the gearbox's own shifts.
  Voices are level-matched so cars sound equally loud at comparable load, while
  idle, part load and lift-off keep their contrast. See
  [Powertrain sound](#powertrain-sound).
- **Dyno.** Power, torque and boost against rpm, at the crank or at the wheel.
  Tuned and stock curves overlay each other, with a synced crosshair, an
  animated "dyno pull" and a table view. During a pull a cursor sweeps the
  graphs and the cards show the live reading at the cursor; when it ends the
  printout is revealed: peak power, torque and boost marked on the graphs
  (value @ rpm) and a **dyno sheet** with, per car, peak power (PS and kW) and
  torque with their rpm, the other measuring point's peak and the drivetrain
  loss, the power band (≥ 90 % of peak) and its mean power, the torque plateau
  (≥ 95 % of peak), peak boost, power-to-weight and the sweep. Cars, crank or
  wheel, stock baseline and table view are remembered.
- **Tuning.**
  - Stage 1 ECU remap and a −30 % to +50 % power adjustment.
  - Tire sizes per car and five tire compounds.
  - Weight changes, with passenger presets.
  - **Gearing**: every gear's ratio and the final drive (both output shafts of a
    dual-clutch box scale together), with − / + steps of 0.01, quick ±5 / ±10 %
    final-drive choices and, for each gear, its overall ratio, the road speed
    at the rev limit on the chosen tyres (and stock's) and the recomputed
    full-throttle upshift point. Each gear's range keeps it clear of its
    neighbours, so the gears can never be put out of order. A CVT offers the
    final drive only (its steps are a shift program), an electric car its motor
    reduction (every motor and both speeds of a two-speed axle scale together,
    the change speed moving with them); a hybrid's axle motors keep their own.
    The automatic's shift points, the shift lights, the sound and every test
    follow the new ratios.
  - Speed limiter on/off.
  - Overrides for every estimated model parameter: Cd, frontal area and
    drivetrain efficiency.
  - Predicted performance against stock updates live.
  - Every tune is saved per car and restored the next time.
- **Results.** Save tests, drag runs and live drives on the device. Compare up
  to four runs side by side with best values marked and a speed-vs-time overlay,
  or export them as JSON.
- **Your profile** (Controls → Profile). Everything you set is remembered on the
  device as you change it and comes back next time, also after an update: the
  active car, every car's tune (gearing included), key, controller and wheel
  bindings, Auto / Manual and Normal / Sport, the cluster layout, traffic, road
  and seed, sound on or off, the ACC gap (one choice for every car, e.g. a
  custom 0.5 s), test, drag and dyno choices, favourites and saved results. The
  Profile tab lists what is saved, exports it as one backup file (results
  optional) and restores one after a confirmation. The stored profile is
  versioned with migrations, so later updates convert old data instead of
  dropping it; the rules for that are in
  [`docs/user-profile.md`](docs/user-profile.md).
- **Garage.** *My Garage* holds the owner's cars; *All Cars* browses the
  catalog with search (case- and accent-insensitive), filters (brand, origin,
  market, class, body, use, era, drivetrain, transmission, powertrain),
  labelled sorts and favourites. Each car page shows specifications, gearing,
  measured benchmarks next to the simulation (with residuals), its stock class
  and a source/confidence rating for every parameter.
- **One car picker everywhere.** The same searchable picker chooses the active
  car, the test comparison and each drag lane; a car can race itself stock vs
  tuned. Favourites come first.

## My Garage: the owner's cars

| | 2016 Lexus IS 200t (Taiwan) | Škoda Superb Combi L&K 2.0 TSI 280 4x4 |
|---|---|---|
| Engine | 8AR-FTS 2.0 turbo I4 | EA888 Gen 3 2.0 TSI I4 |
| Output | 245 PS @ 5,800 · 350 Nm @ 1,650–4,400 | 280 PS @ 5,600–6,500 · 350 Nm @ 1,700–5,600 |
| Driveline | RWD, 8-speed torque-converter automatic | AWD (Haldex), 6-speed wet DSG (DQ250) |
| Curb mass | 1,680 kg (Taiwan spec sheet) | 1,560 kg (EU 1,635 kg incl. driver) |
| Factory 0–100 | 7.0 s | 5.8 s |

Every parameter has a status: **Verified**, **Reported** or **Estimated**. These
are listed in the Garage view and in the data files. For example, the Superb's
exact DQ250 ratios are not published, so the simulator uses the MQB
high-output DQ250 set and marks it as estimated.

### Calibration against real-world data (stock)

| Measurement | Simulation | Published |
|---|---|---|
| Škoda 0–100 / 0–160 / 0–180 km/h (standard launch) | 6.1 / 14.4 / 18.7 s | 6.0 / 14.1 / 18.6 s (Automobil Revue road test) |
| Škoda 0–100 km/h (brake-boost launch) | 5.7 s | 5.8 s factory claim |
| Lexus 0–100 km/h (brake-boost launch) | 7.1 s | 7.0 s factory claim (7.76 s Taiwan P-Box test) |
| Lexus ¼ mile | 15.2 s | ≈ 15.3 s (US press test) |

These comparisons are enforced by unit tests, so a change that breaks realism
fails CI. The owner cars keep their IDs, saved results, calibration and colours,
and remain the default drag matchup on a fresh install.

## The catalog

73 stock configurations (`src/data/catalog/cars/rNN-*.ts`, one file each) carry
an identity (year, make, model, trim, market, body, drivetrain, gearbox),
factory claims, sources, measured benchmarks and the data gaps still open.
Playable hypercars added after the original roster live in
`src/data/catalog/cars/hNN-*.ts`, numbered by their place in the hypercar
handoff, and carry the **Hypercar** tag (a quick filter in the car browser).

- **Playable (64).** Torque-converter automatics, dual-clutch, single-clutch
  automated manual (the Lexus LFA's ASG: clutch-open shifts, no idle creep),
  manual gearboxes and the Honda Civic's LL-CVT, front, rear and all-wheel
  drive, plus seven battery-electric cars (Taycan Turbo S, Ioniq 5 N, Model S
  Plaid, Air Sapphire, Model 3 Performance, EV6 GT and R1T). Their physics input is built by
  `buildSpec()` from rated peaks (the curves never exceed the published power or
  torque), and every value that is not sourced is labelled *estimated* with a
  reason.
- **Hypercars (10).** Bugatti Veyron 16.4 and Veyron Super Sport, Chiron,
  Chiron Sport, Chiron Super Sport and Chiron Pur Sport, Koenigsegg CCX
  (6-speed manual), Porsche Carrera GT, McLaren F1 and the electric Rimac
  Nevera, built from Bugatti, Koenigsegg, Porsche, McLaren and Rimac technical
  data and the Veyron EPA filing, with Car and Driver results where a test
  exists.
- **Formerly catalog-only (9), now playable on bounded estimates.** The
  Audi RS 3 (per-gear outputs from the TT RS DQ500 mapping), Porsche Macan GTS
  (EU 4.67 axle, US 4.13 recorded as the other bound), Ford F-150 Raptor 37
  (both axles driven, as 4A/4H), Mercedes-AMG E 63 S Wagon (AMG MCT), and five
  hybrids: Acura NSX, Ferrari SF90 Stradale Assetto Fiorano, BMW M5 Touring,
  Volvo V60 T8 Polestar Engineered and Toyota Prius Limited AWD. Their
  disputed or unpublished inputs are labelled *estimated* with the evidence
  and the sensitivity, and they stay listed in `docs/DATA_GAPS.md`. No
  catalog car is catalog-only any more.
- **Benchmarks.** Each result records the publication, the timing basis
  (from brake release, or 1-ft rollout as Car and Driver has used since late
  2019 and MotorTrend uses), test conditions, and whether the tested car is the
  exact configuration or an *equivalent* (with the deviation stated). 0–60 mph
  figures are never converted to 0–100 km/h. The Tests view can show both
  timing bases.
- **Calibration.** Only two declared estimates are fitted, and only against
  defensible tests: tire grip (×1.00–1.30) and drivetrain efficiency (within
  plausible bounds for the layout and gearbox). Where a fit hits a bound, the
  residual is left visible. Cars without a usable launch benchmark take the
  median fitted grip of their layout (front drive 1.15, rear drive 1.30).
- **Manual gearboxes** are driven by a deterministic test driver: no creep,
  a pre-revved launch at the peak-torque rpm (4,000 rpm minimum, 75 % of the
  redline maximum), a 0.3 s clutch engagement and 0.3 s shifts with the drive
  interrupted.
- **Stock classes D, C, B, A, S and S+** come from one standardized stock run
  per car (formula SLC-5: 45 % quarter-mile ET, 40 % trap speed, 15 % 0–100
  km/h). They ignore your tuning. The thresholds (20/36.4/46.5/64/77) sit in wide
  gaps of the score distribution and are checked against slow, middle and
  fast reference fixtures. The table is generated offline into
  `stockStats.generated.ts` (`npm run generate:stats`), and a test fails if it
  goes stale.
- **Open data.** [`docs/DATA_GAPS.md`](docs/DATA_GAPS.md) lists every car's
  missing or unconfirmed inputs with the sources already consulted
  (`npm run generate:gaps`). Spec sheets for those cars can be dropped into the
  car files to confirm values or make catalog-only cars playable; the first
  owner-supplied follow-up is kept in [`docs/spec-sheets/`](docs/spec-sheets/).

## The physics model

All physics lives in `src/physics/` and is plain TypeScript with no React. It
advances in **fixed 1 ms steps**. The live view uses a time accumulator on top
of `requestAnimationFrame`, so results are identical at any frame rate, and the
headless tests run the same code.

- **Engine.** A full-load torque curve (monotone cubic interpolation). Torque is
  driven by manifold pressure, and boost builds through an rpm-dependent
  turbo-spool time constant, so turbo lag emerges naturally. The model also
  covers friction and pumping losses, an idle controller and a rev limiter.
- **Torque converter (Lexus).** A capacity-factor (K-factor) model with torque
  multiplication up to the coupling point, plus lock-up from 2nd gear.
- **Dual-clutch launch (Škoda).** The launch clutch is controlled to hold a
  target launch rpm until it synchronises. There is creep at idle and brake-hold
  boosting.
- **Electric drive.** Each motor holds its peak torque to base speed, then its
  peak power (optionally falling above a published peak-power band) and fades
  at its maximum speed, through its own single or two-speed reduction. Shared
  battery/inverter power and torque limits apply across motors, with a
  published boost (launch-control overboost or a driver-armed boost). Each
  axle is limited by its own grip under weight transfer. EVs creep off the
  brake, and the dyno measures them over road speed: motor-side figures are
  the motor shaft torque and power, wheel-side torque is taken at the wheels
  through each motor's reduction.
- **CVT (Honda LL-CVT).** A torque converter launches and locks up; the
  pulley ratio moves continuously within the published span at a limited
  rate, toward a part-throttle engine-speed target. Under hard acceleration a
  Step Shift program holds simulated steps and changes at a set rpm, then
  holds the engine speed past the last step; paddles select the steps. Quick
  repeated presses step on from the last commanded step while the pulleys
  catch up (the first press after Auto starts from the step nearest the actual
  ratio), with over-rev protection on each downshift.
- **AMG MCT (multi-clutch).** A planetary automatic that launches on a wet
  start-off clutch instead of a converter: clutch-slip launch and creep like a
  dual-clutch, power-on clutch-to-clutch shifts like an automatic.
- **Hybrid drive.** Added to the engine path: an input motor (P2 or crank)
  whose torque joins the engine's ahead of the converter or clutch, and axle
  motors through fixed reductions that cut out above their maximum speed. Both
  follow the accelerator; their output is held to the battery's discharge
  limit and engine plus motors to the manufacturer's system rating. Charge
  state, temperature, regeneration and each maker's deployment strategy are
  not modelled (full deployment on demand), and the Dyno shows the engine
  alone. A front axle driven only by motors shares one traction limit with
  the rear, with its share capped.
- **Gearbox.** Per-gear final drives and shift times with a torque dip and a
  ratio blend. The automatic shift schedule computes optimal full-throttle
  upshift points and handles multi-gear kickdown and coasting downshifts. At
  part throttle it follows the drive mode: Normal upshifts early into the
  highest gear whose predicted pedal (the same wheel torque in that gear, from
  the engine's torque and friction curves) stays at or below 50 % with the
  engine at or above max(1,150 rpm, 1.55 × idle), with 12 % rpm hysteresis
  against its downshift line; Sport upshifts from about 3,200 rpm and keeps
  2,000 rpm after an upshift. Part-throttle downshifts wait for the request to
  hold (0.6 s Normal, 0.25 s Sport); kickdown and coasting downshifts do not.
  Manual mode has over-rev protection and stall protection.
- **Traction.** Tire μ by compound and width, with longitudinal weight transfer
  from CG height and wheelbase. Limits are modelled separately for RWD, FWD and
  AWD (the Haldex rear share is limited), with a traction-control slip margin.
- **Road load.** Aerodynamic drag (½ρCdAv²), speed-dependent rolling resistance
  and brakes. Rotating inertia (wheels, plus the engine reflected through the
  gearing) adds to the effective mass.

## Powertrain sound

The sound is synthesized live in an AudioWorklet (a main-thread fallback covers
browsers without one) from the same values the gauges show.

- **Combustion cars.** Each cylinder's exhaust pulse is generated in firing
  order, routed to its exhaust bank and shaped by load, with small
  cycle-to-cycle variation. The pulses pass through header and pipe
  resonances, a muffler that opens with load, and the tailpipe, with flow rasp,
  induction roar, mechanical and injector noise, turbo whistle and diverter
  valve, supercharger whine and overrun pops where the car has them. The pipe
  and muffler resonances stay fixed while the harmonics follow rpm. Before this
  model, the whole spectrum moved with rpm, so downshifts sounded like a pitched
  glide.
- **Shifts.** Shifts follow the simulator's timing and sound different by
  gearbox and pedal. A torque-converter automatic dips smoothly on upshifts,
  takes light-pedal and coasting downshifts quietly, and flares under load on a
  kickdown. A dual-clutch cuts and blats through loaded upshifts, blips its
  downshifts and engages with a short, tight handoff. Manual cars lift
  (blow-off on turbo cars), and an automated manual cracks on re-engagement.
- **Electric cars.** Motor-order whine with rotor sidebands, gear mesh,
  inverter tone and magnetic noise. They are silent at rest and have a softer
  regeneration whine when coasting. The Ioniq 5 N's N e-Shift switches to its
  simulated engine.
- **Voices.** No licensed recordings exist for this roster, so every car uses
  an engine-family model: firing order and bank layout, induction, exhaust
  character and gearbox handoff. The Lexus IS 200t (8AR-FTS, Aisin 8AT) and
  Škoda Superb 280 (EA888 Gen 3, DQ250 DSG) are voiced individually. Exhaust
  dimensions are estimates, not published data.
- **Rev range.** Three voices are tuned against stock-car recordings. Near the
  red line, under load, the Lexus LFA and Lamborghini Huracán Performante howl:
  their low firing orders sweep into a fixed induction/collector resonance and
  flow noise gives way to the tonal pulses. The Audi TT RS's exhaust flap opens
  under load at any rpm and adds its resonance, so a low-rpm full-throttle
  roll-on sounds different from a light one in the same gear, while cruising
  stays quiet. References, measurements, spectrograms and level-matched clips
  are in [`docs/audio-review/rev-range`](docs/audio-review/rev-range/README.md).
- **Drag Race.** Each car is heard from the chase camera: a car far behind
  the leader is quieter, and past the line a car lifts, brakes gently (tyre
  roar and brake hiss under the engine's overrun) and fades and dulls with
  distance. Measurements before and after are in
  [`docs/audio-review/drag-run-out`](docs/audio-review/drag-run-out/README.md).
- **Level matching.** Each voice gets a gain so that a full-throttle sweep
  measures the same ITU-R BS.1770 loudness for every car; the gains are
  generated (`npm run generate:audio`) and a test fails if they go stale.
  Before/after clips and the full-roster loudness table are in
  [`docs/audio-review`](docs/audio-review/README.md).

## Auto Drive and traffic

Auto Drive, cruise control and the traffic live in `src/assist/` and are plain
TypeScript like the physics, advanced in the same fixed 1 ms steps. They are
simulator aids and simulator design assumptions, not models of any
manufacturer's driver assistance: they never read or infer a car's factory
ACC data (the Škoda's catalog entry still says `acc: false`, and the Lexus
leaves it unspecified), and one set of defaults is shared by every car.

### Auto Drive (accelerator and brake)

- **What it controls.** Only the two pedal requests. They go through the same
  pedal smoothing, Auto Hold, gearbox, traction, torque and speed-limiter model
  as your own feet, so each car keeps its own launch, shifts and top speed.
  Paddles, the Auto/Manual switch and lane changes stay yours: Auto Drive never
  changes lanes.
- **Lane clear:** 100 % requested throttle, or the cruise set speed when it is
  active as a cap.
- **Closing on a slower car:** full throttle until the constant deceleration
  needed to arrive at the target gap (at the lead's speed; by default the
  2-second gap) reaches 1.5 m/s², then that plan: lift first (slower on very
  powerful cars so the lift stays smooth), brake only if lifting is not
  enough. If arriving exactly at the target would need more than 2.5 m/s², it
  settles for 2.5 m/s² as long as at least half the target gap (1 s by
  default) remains.
- **Following:** by default a constant-time-gap law,
  a = 0.06·(gap − 5 m − 2 s·v) + 0.4·(v_lead − v), with the gap term floored at
  −1.2 m/s² so a cut-in opens the gap gently, and at most −3 m/s² unless a
  collision has to be avoided. Standstill gap 5 m; at walking pace it brakes
  against idle creep, holds a stopped lead on the brake, and pulls away again
  when the queue moves. The target term is the selected following gap (below);
  collision avoidance (never planning inside the 5 m standstill gap) is the
  same for every choice.
- **Pedals.** A feedforward throttle from a rough estimate of the car's
  throttle authority (peak power ÷ mass ÷ speed, capped by grip) plus an
  integral trim; a brake request from the car's brake capacity plus a trim.
  The two are never requested together. Braking starts 0.4 m/s² below the
  coasting deceleration and ends within 0.1 m/s² of it, with a 0.4 s coast
  before the throttle returns, so it does not cycle. Back on the throttle it
  rises at 60 % per second up to 100 %.
- **Which car it follows.** The nearest car in your path: a car counts once it
  is within 0.6 lanes of your own lateral position and stops counting beyond
  0.75 lanes. The same boundary applies to cut-ins, cut-outs and your own lane
  changes (mid-change, cars in both lanes count).

### Following gap (ACC settings)

Auto Drive's lead following is the simulator's adaptive cruise control, and
its following gap is one global choice, saved on the device and applied to
every playable car, also when you switch cars mid-drive:

- **Default** (until you choose something else): the exact car's documented
  factory ACC default when the manufacturer's documentation for that
  configuration could be verified, otherwise the simulator's own default, a
  2.0 s time gap with 5 m at a stop (the behaviour before this setting
  existed, kept bit for bit). The ACC page and the gap buttons say which
  default is active and why (*not verified*, or *no factory ACC* as on the
  Škoda, whose owner data says it has none). No playable car has a verified
  factory default yet (see `src/assist/factoryAcc.ts`), so Default is the
  simulator's on every car for now. Factory ACC data never gates Auto Drive.
- **Four quick presets**: 1 bar 1.0 s, 2 bars 1.5 s, 3 bars 2.0 s, 4 bars
  2.5 s (time gaps: 5 m at a stop plus that many seconds of travel).
- **Custom** (ACC page): your own number is saved as soon as you enter it
  (leaving the field, Enter, − / + or *Use custom gap*), so it is the same on
  every car and on every visit; Enter also puts it in use. Your own time gap, anything from 0 s to 5.0 s to the
  hundredth of a second (the − / + buttons step 0.1 s; it grows with speed,
  5 m minimum at a stop, so 0 s follows at 5 m at every speed, and collision
  avoidance works the same at every setting), or a fixed distance, 5–250 m in 1 m
  steps, held at every speed including at a stop. A fixed distance also plans
  slow closings (a queue braking to a stop), since its target does not shrink
  as the car slows.
- **Where:** the ACC page (with *Reset to Default*), the *Gap* row under Live
  Drive and the buttons on the adaptive-cruise cluster, which shows the
  selected target separately from the measured distance to the lead.
- **Changing it mid-follow** blends the old gap law into the new one over 4–25 s
  (smootherstep weights, about 2 m/s on average), continuous at every speed,
  so the change alone never makes a step in the requested acceleration;
  brake cancellation, cut-ins and conventional cruise (which does not follow
  traffic) are unaffected. Reproducible runs for every setting are in
  [docs/cluster-review/acc-gap-runs.md](docs/cluster-review/acc-gap-runs.md).

### Cruise control and the Auto Drive speed cap

- **SET** stores the current road speed (above 20 km/h; not while braking); **+** and **−** change
  it by 1 km/h per tap (hold to repeat); **CANCEL** stops using it and keeps it
  stored; **RES** uses it again. The panel shows the speed and whether it is
  active as *Cruise*, as the *Auto Drive cap*, or in *Standby*.
- **Auto Drive off:** cruise holds the set speed with the accelerator only,
  coasts down if you are faster, and returns to it after you let go of the
  accelerator. You brake for traffic.
- **Auto Drive on:** an active set speed is the most Auto Drive will aim for:
  it does whichever of the cap and the lead calls for less acceleration or more
  deceleration, so it slows for a slower lead and returns to the set speed when
  the lane clears. CANCEL removes only the cap (back to 100 % on a clear road);
  SET or RES restore it without turning Auto Drive off. Turning Auto Drive on
  while cruise is active carries the speed over as the cap; turning Auto Drive
  off leaves it in standby for a deliberate RES.
- **Taking over.** Any touch of the brake pedal (or `S`/`↓`), even a quick tap,
  cancels Auto Drive and cruise at once and the brake has priority; the
  automatic throttle is dropped immediately. Pressing the accelerator harder
  overrides without cancelling. Auto Drive, SET and RES are refused while the
  brake is held, however quickly they follow it. Losing focus or switching to
  another tab or window releases every held control (keys, touch, the pedals'
  own keys, controllers and wheels) but leaves Auto Drive and cruise as they
  were: the drive keeps going in the background. Leaving Live Drive, Reset or
  a car or tuning change stops both, and Reset or a car or tuning change also
  clears the stored speed. Cruise is independent of the road preset and its
  limit.
- **In the background.** The simulation runs on the wall clock, not on
  animation frames: a hidden, throttled or frozen tab still advances by
  exactly the time that passed (fixed 1 ms steps, caught up in short chunks
  when the page runs again, at most 30 minutes), so a ten-minute coast in
  another tab ends where the same coast would in the foreground.

### Traffic, roads and lanes

- **Density** (Traffic menu): *Very sparse* (long clear stretches),
  *Sparse* (one encounter every 12–25 s of driving, the original baseline),
  *Mid* (small groups in several lanes), *Heavy* (frequent groups and slower
  flow), *Stuck* (a nearby queue in every lane whose head alternates stops and
  crawls, so stop-and-go waves start and clear even while you stand still) and
  *Auto* (seeded patterns held for 40–110 s, from very sparse to congestion,
  with a varying share of trucks and less courteous drivers; congestion forms
  ahead and clears by changing the flow). *Cut-in test* and *Driver test* are
  fixed scripts. *Mid* and *Heavy* keep traffic around you at any speed (5 and
  10 cars within about 650 m): when you are faster than the traffic, new cars
  appear out of sight ahead; when you are slower, they come from behind in the
  free lanes and pass. Cars that have pulled far ahead and away are released
  so they never use up the traffic that should reach you.
- **Road presets.** *Taiwan* (110 km/h by default, 100 or 110 in one tap): most
  traffic aims at or a little below the limit and follows the car ahead; a
  seeded minority of less courteous drivers (about 5–20 %) merges late or
  without signalling, accepts tighter gaps and makes short acceleration bursts,
  always with room for a firm but playable response. *Autobahn* (no limit by
  default): varied speeds from 80 km/h trucks to 230 km/h cars; traffic keeps
  right, passes on the left, finishes a pass before returning, and makes way
  for faster cars and for you when a safe opening exists; a few drivers are
  slower to return right. The numeric limit (− / + in 10 km/h steps, Default)
  sets traffic target speeds under either preset; drivers react after a short
  delay and slow down gently. It never changes your car, Auto Drive or cruise.
- **Driver variation** is sampled per vehicle from the seed (target speed,
  time gap, acceleration, signalling, lane-change speed, accepted gaps,
  keep-right habit, reaction time). Traffic follows the car ahead (or you) with
  the Intelligent Driver Model, checks for room before changing lanes and
  abandons a move into your path that would need more than a firm brake
  (2.5 m/s², 3.5 m/s² for the less courteous).
- **Your lane.** ◀ Lane / Lane ▶ (or `Z` / `X`) move you one lane over 2.5 s
  along a minimum-jerk path (no sudden start or stop sideways). Edges, a car
  beside you and a second press in the same direction are refused with a
  message; the opposite direction mid-change eases out of the sideways motion
  and back. Traffic changes lanes the same way, and a car abandons a move if
  the gap it was taking closes before it is across the line.
- **The road strip** is painted on one canvas per frame (cars, gap line and
  labels together, so nothing is left behind from an earlier frame) across
  the full width at one fixed scale (about 170 m ahead on an iPad in
  landscape) with evenly spaced lane markings. The road ends at a narrow
  horizon strip on the right: the nearest car per lane beyond it shows there
  as a distance cue until it drives into view; faster traffic approaching from
  behind gets a cue at the left edge. The gap line runs from your front bumper
  to the lead's rear bumper as drawn, also during lane changes, with its label
  on the line (or just beside it, never over another car), and becomes a red
  marker when very short.
- **Settings, Reset and seeds.** Density, road and limit can be changed at any
  time: cars already on the road stay where they are and the change applies
  from then on. Changing to or from *Off*, or to a scripted test, starts that
  traffic afresh; the ↻ button picks a new seed for future traffic. **Reset**
  restarts from a standing start in the middle lane with the current seed and
  settings, so the same inputs replay the same traffic, lead changes and
  Auto Drive behaviour (mid-drive setting changes are part of those inputs).
  A scripted test that can no longer run as designed (you passed its car or
  left its lane) ends as *missed*; Reset runs it again.
- **Limits.** There is no collision model (an overlap is only flagged), no
  steering model beyond lane changes, and no curves; the road is the existing
  flat, dry road. A live run saved while Auto Drive or cruise was on is
  labelled *· Auto Drive* or *· Cruise*; its timing basis is the usual live
  timer (first motion).

### Try it on an iPad

1. Open the app in Safari and stay on **Drive**. Pick a car with the car
   buttons or **All cars**.
2. **Traffic and road:** in the row under the pedals choose a density (for
   example *Heavy*), then *Taiwan* or *Autobahn*, and a limit (100 / 110, − / +,
   or *Default*). The seed (#n ↻) rerolls future traffic.
3. **Auto Drive:** tap **Auto Drive** (under the road). The status beside it shows
   *Accelerating*, *Following* or *Braking*, the lead's speed, distance and time
   gap, and the requested pedal; the lead gets an amber (following) or red
   (braking) outline.
4. **Lanes:** tap **◀ Lane** or **Lane ▶** at the ends of the row under the road. Auto Drive keeps
   only the pedals and follows whatever is ahead in your new lane.
5. **Cruise:** with Auto Drive off, drive above 20 km/h, tap **SET**, use **+**
   and **−**, press the accelerator to go faster and let go to come back, tap
   the brake to cancel and **RES** to resume. With Auto Drive on, SET makes the
   speed its cap and CANCEL removes the cap.
6. Touch the **brake** pedal at any time to cancel (*Cancelled — brake
   pressed*). For a repeatable run choose *Cut-in test*, *Driver test* or a
   seed, then tap **Reset**.

## Project structure

```
src/
  physics/        Pure simulation: engine, torque converter, gearbox, forces,
                  simulator, metrics, test runners, dyno, live timer (+ tests)
  assist/         Auto Drive and cruise controller, following-gap settings
                  and factory ACC defaults, road presets, seeded traffic and
                  the Live Drive session loop (+ tests)
  data/           Owner-car specs, tire compounds (+ tests)
  data/catalog/   Catalog types, spec builder, classes, generated stock stats,
                  filters/sorting, gaps report, and cars/ (one file per row)
  tuning/         Tuning config, validation, and SimVehicle builder (+ tests)
  storage/        localStorage persistence with validation, the versioned
                  user profile (migrations, backup and restore) (+ tests)
  state/          React context: settings, tunings, saved results, toasts
  audio/          Powertrain sound: synthesizers (dsp/), per-car voicings,
                  AudioWorklet, loudness meter and calibration (+ tests)
  hooks/          Fixed-step real-time loop, playback, element size
  components/     Instrument cluster (cluster/: layouts, geometry, motion),
                  charts, pedals, gap choice, UI primitives
  views/          Drive, Tests, Drag Race, Dyno, Tuning, Results, Controls,
                  Garage, ACC
  __tests__/      UI smoke tests (jsdom)
```

### Adding or completing a catalog car

1. Open (or copy) a file in `src/data/catalog/cars/` and fill in the identity,
   factory claims, sources and benchmarks.
2. To make it playable, add `sim: buildSpec(identity, { engine, transmission,
   drivetrain, chassis, aero, tires, provenance })` with sourced values; any
   omitted input falls back to a labelled estimate.
3. Run `npm run generate:stats` and `npm run generate:gaps`, then
   `npm run check`. The data tests check that the curves reproduce the rated
   power and torque, that the gearing is valid and that the provenance is
   complete.

Chart colours are allocated per chart, so new cars need no colour slot. Every
screen picks up new cars automatically.

## Working entirely from an iPad

Everything below works from Safari on an iPad. No local installation is needed.

### Develop in GitHub Codespaces (recommended)

1. Open the repository on github.com in Safari.
2. Tap **Code**, then the **Codespaces** tab, then **Create codespace on `main`**
   (or on your branch). A full VS Code editor and terminal open in the browser.
3. In the terminal, run:
   ```bash
   npm install
   npm run dev -- --host
   ```
4. When Codespaces offers the forwarded port **5173**, tap **Open in Browser**.
   The app opens in a new Safari tab and reloads as you edit.
5. Before committing, run:
   ```bash
   npm run check   # typecheck + lint + tests + production build
   ```
6. Commit and push from the **Source Control** panel. Stop the codespace from
   github.com → Codespaces when you are done.

For quick edits, open the repo on github.com and press <kbd>.</kbd> (or change
`github.com` to `github.dev` in the URL) for a lightweight editor. Pushes are
still checked by CI.

### Tests and CI

- `npm test` runs all Vitest suites: physics, vehicle data, tuning, storage and
  UI smoke tests.
- GitHub Actions (`.github/workflows/ci.yml`) runs typecheck, lint, tests and
  build on every push and pull request. Results appear in the PR's **Checks**
  tab and under **Actions**.

### Deploy to Vercel (web UI only)

1. Go to [vercel.com](https://vercel.com) and **Sign up / Log in with GitHub**.
2. Tap **Add New… → Project**, find this repository and tap **Import**.
3. Vercel detects **Vite** automatically. `vercel.json` already sets the
   install command (`npm ci`), build command (`npm run build`) and output
   directory (`dist`). Tap **Deploy**.
4. When it finishes you get a public URL such as `car-performance-simulator.vercel.app`.
   - Every push to `main` redeploys production.
   - Every pull request gets its own preview URL, posted on the PR.
5. In Safari on the iPad, open the URL and choose **Share → Add to Home Screen**
   for a full-screen, app-like experience.

No environment variables or secrets are needed.

## Controls

Every driving action can be remapped on the **Controls** page (between
Results and Garage; the **ACC** page with the following gap is last), separately for the keyboard (a key and an alternate
key), a controller and a wheel. Click a binding and press the new key or
button or move the axis (Esc cancels); a binding already in use asks whether
to replace or swap it. The page lists connected controllers and wheels with
every axis and button value, so you can see what a wheel exposes, and shows
live pedal and steering values with dead zone, invert and calibration.
Controllers with the standard layout (e.g. Xbox) work out of the box: RT / LT
throttle and brake (analog), RB / LB shift, left stick steering (previewed for
future steering features), D-pad lanes and cruise ±, Y Auto Drive, X SET, A
RESUME, B CANCEL. A wheel is mapped once there (pedals and steering are
calibrated axes; paddles can be buttons or axis directions). Each press acts
once; a control held while its device connects or the app regains focus has
to be released first. Bindings are stored on the device.

The defaults:

| Action | Touch | Keyboard |
|---|---|---|
| Throttle | Press the right pedal; higher = more | `W` / `↑` |
| Brake | Press the left pedal | `S` / `↓` |
| Shift up / down | `+ Up` / `− Down` paddles | `E` / `→`, `Q` / `←` |
| Auto ↔ manual | Mode switch | `M` |
| Auto Drive on / off | Auto Drive button | `A` |
| Cancel Auto Drive and cruise | Touch the brake pedal | `S` / `↓` |
| Change lane left / right | ◀ Lane / Lane ▶ buttons | `Z` / `X` |
| Cruise SET / RESUME / CANCEL | SET / RES / CANCEL buttons | `C` / `V` / `B` |
| Cruise set speed ± 1 km/h | + / − buttons (hold to repeat) | `+` / `-` |
| Traffic density and seed | Traffic menu; #seed ↻ for a new seed | — |
| Road preset and traffic limit | Road menu; − / +, quick limits, Default | — |
| Boost button (Ioniq 5 N N Grin Boost) | N Grin Boost button | `N` |
| Reset | Reset button | `R` |
| Instrument cluster layout | Swipe the cluster sideways; ‹ / › and the dots under it | `Tab` to ‹ / › or a dot, then `Enter` / `Space` |
| Following gap | Gap row under Live Drive, gap buttons on the adaptive-cruise cluster, ACC page | `Tab` to a gap button, then `Enter` / `Space` |

Auto Hold keeps the car still at rest until you press the throttle, so every
live run is a true standing start. Hold the brake and the throttle together,
then release the brake, to brake-boost. On electric cars with launch control
this primes it (the `LC` light): lifting the accelerator cancels it, and
releasing the brake launches with any published launch boost. The Taycan's
Overboost fires on every launch-control start; the Ioniq 5 N's N Grin Boost
runs 10 s from its button, needs 10 s to recover, pauses N e-Shift while it
runs, and joins brake-held launches only when linked in Tuning (N Launch
Control with the boost link, MEDIUM or HIGH grip; at most one linked launch per 2 minutes).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server (add `-- --host` in Codespaces) |
| `npm run build` | Typecheck and build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Run all tests once |
| `npm run lint` | ESLint |
| `npm run check` | Typecheck + lint + tests + build |
| `npm run generate:stats` | Regenerate the stock benchmark and class table |
| `npm run generate:gaps` | Regenerate `docs/DATA_GAPS.md` |
| `npm run generate:audio` | Regenerate the per-car sound loudness trims |
| `npm run generate:acc-report` | Regenerate `docs/cluster-review/acc-gap-runs.md` (ACC gap runs) |
| `node scripts/cluster-review/motion-check.mjs` | Cluster transitions at simulated 60/120/144 Hz, jitter, dropped frames, reduced motion (after `npm run build`) |
| `node scripts/cluster-review/viewport-check.mjs` | Cluster, paddles and touch at iPad, portrait and desktop sizes (after `npm run build`) |
| `node scripts/cluster-review/capture.mjs` | Record the cluster and ACC captures in `docs/cluster-review/` (after `npm run build`) |
| `node scripts/cluster-review/gauge-check.mjs` | Needle and value fill against the displayed value on each layout, held or while swiping, at simulated refresh rates (after `npm run build`; `--root` compares another build) |
| `node scripts/cluster-review/acc-lane-check.mjs` | Adaptive-cruise lane view against the road strip and the simulated cars by id (after `npm run build`) |
| `node scripts/cluster-review/lane-clear-check.mjs` | The adaptive-cruise lane canvas is fully cleared when another layout is shown (pixels; phone and iPad sizes, DPR 1 and 2, reduced motion) (after `npm run build`) |
| `CRUISE_REPORT=<file.json> npx vitest run src/physics/__tests__/cruiseReport.test.ts` | Cruise gear, engine speed and pedal of every geared car at 50/80/110 km/h in Normal and Sport; `node scripts/drive-modes/render-cruise-report.mjs <before.json> <after.json> docs/drive-modes/cruise-gears.md` writes the comparison |
| `node scripts/drive-modes/browser-check.mjs` | Drive mode in the browser: Cadillac cruise at 80 km/h in Normal and Sport, then the setting after a reload and on other cars (after `npm run build`) |
| `node scripts/cluster-review/acc-first-save-check.mjs` | ACC page on a fresh profile: the first custom gap typed is the one saved by mouse, touch and keyboard, and shown in Live Drive after a reload (after `npm run build`; `--root` checks another build) |
| `node scripts/cluster-review/compare-captures.mjs` | Matched captures of every layout at a steady speed, for before/after comparisons (after `npm run build`) |

## Assumptions and limitations

- The simulation covers a flat, dry road at 20 °C and sea level, with a 75 kg
  driver included in every test mass.
- Auto Drive, cruise control and the traffic are simulator aids with estimated,
  shared settings and seeded driver variation, not models of a real
  driver-assistance system or of measured traffic. They never change the stock
  physics, timing, classes or saved-data formats.
- Traction control is always active. The model limits drive force to the
  available grip rather than simulating spinning wheels.
- Timed tests start at brake release; the Tests view can also report times
  after a 1-ft rollout, as Car and Driver and MotorTrend publish them. The live
  timer, like a GPS box, starts at first motion.
- Catalog research was limited to what web search could reach: many
  publication pages could not be opened directly, so results read from
  syndicated copies, aggregators or second-hand citations say so. Unconfirmed
  inputs are listed in `docs/DATA_GAPS.md`.
- Powertrain sound is synthesized from engine-family models. It is not
  recorded from the cars, and exhaust dimensions are estimates.
- Stage 1 figures are typical aftermarket claims, not dyno sheets of a specific
  tune. Real cars vary with fuel, temperature and calibration.

## Sources

Rated outputs, gear ratios, dimensions and benchmark figures were collected
from:
- manufacturer technical data and Taiwan launch coverage (U-CAR);
- spec databases (auto-data.net, ultimatespecs);
- road tests: Automobil Revue (CZ), 8891/P-Box (TW), US press tests;
- gearbox references for the DQ250;
- for the catalog: manufacturer press kits and specification sheets, road
  tests by Car and Driver, MotorTrend, Edmunds, MotorWeek and others, and
  specification databases, each linked from its car.

Each value's source is listed in the Garage view and in the data files.
