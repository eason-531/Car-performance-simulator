# Neutral (N) in Live Drive: revving in the app

Owner request (2026-12-12): neutral to rev the engine at a standstill, and while driving too.

**Behaviour** (`src/physics/simulator.ts`, `setNeutral`; button **N** in Live Drive, key **G**, controller right-stick
press; rebindable on the Controls page):

- In N nothing drives the wheels (engine, hybrid motors and electric motors alike): the car coasts, with no engine
  braking, regeneration or creep. Auto Drive and cruise switch off (the set speed stays stored) and cannot be switched
  on, and the paddles do nothing, until drive is selected again.
- The accelerator asks for an engine speed: idle with the pedal up, rising with the pedal (on the IS 200t it holds
  about 2,000 rpm at 30 %, 3,150 at 50 % and 5,050 at 80 %), held by a governor; floored, the throttle stays wide open and the engine bounces on its
  rev limiter. Blips, held revs and the limiter come from the same engine model (inertia, friction, manifold and turbo
  spool), so the sound follows them.
- Selecting drive again (N again, or Auto or Manual) works at any speed. Moving, it engages at once in the gear that
  suits the road speed and the converter or clutch takes up the difference. Below about 7 km/h it waits until the
  engine is back within 800 rpm of idle, with the throttle held closed meanwhile (pedal or not), so a revved engine is
  never dropped into gear (as an automatic's TCU or Toyota's Drive-Start Control prevent); the cluster shows N→D and
  "Engaging drive…" while it waits. From the limiter that takes up to about three seconds (the engine slows on its own
  friction); then the pedal works normally.
- Reset, a car change or a tuning change start in drive.
- Not modelled: the lower rev limits some cars apply when stationary or in neutral (no per-car data), and the drag of
  an automatic's torque converter in N.

## Measured in the app

`node scripts/audio-review/app-check.mjs --only neutral` on the production build (Chromium 158.0.8127.88, headless, the app's real
AudioContext output tapped on the audio thread; no human listening). Page errors: 0. "Driven" is read from the app 20
times a second: the applied pedal, the gear shown and the engine-speed range in each window.

### Lexus IS 200t (turbo I4, 8-speed automatic)

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%) | Gear shown | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|
| idle in D | -32.8 | -17.3 | 0 | 0 | 0–0 | 1 | 655–655 |
| N: idle | -33.2 | -18.7 | 0 | 0 | 0–0 | N | 688–741 |
| N: three blips (full pedal 0.25 s) | -29.6 | -14.9 | 0 | 0 | 0–100 | N | 697–5,156 |
| N: pedal 50 % held | -30.9 | -21.4 | 0 | 0 | 50–50 | N | 3,136–3,644 |
| N: pedal floored, on the limiter | -25.6 | -13 | 0 | 0 | 56–100 | N | 3,162–6,298 |
| N: released, back to idle | -32.3 | -15.6 | 0 | 0 | 0–94 | N | 2,076–6,247 |
| select D with the pedal floored: engages when the revs drop, then accelerates | -21 | -9 | 0 | 0 | 19–100 | N, 1, 2 | 1,399–6,191 |
| N while driving: coasting | -31.9 | -12.7 | 0 | 0 | 0–85 | N | 2,789–6,249 |
| N while driving: revving (full pedal 1.5 s) | -25.8 | -13.4 | 0 | 0 | 0–100 | N | 2,639–6,287 |
| back to D while driving, light pedal | -29 | -17.3 | 0 | 0 | 0–30 | 3, 4, 5, 6 | 1,989–4,563 |

### Škoda Superb 280 (turbo I4, DSG)

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%) | Gear shown | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|
| idle in D | -33.6 | -18 | 0 | 0 | 0–0 | 1 | 748–748 |
| N: idle | -33.6 | -18.7 | 0 | 0 | 0–0 | 1, N | 748–748 |
| N: three blips (full pedal 0.25 s) | -30.1 | -14.7 | 0 | 0 | 0–100 | N | 748–5,793 |
| N: pedal 50 % held | -31.6 | -21.3 | 0 | 0 | 50–50 | N | 3,325–3,883 |
| N: pedal floored, on the limiter | -25.8 | -9.6 | 0 | 0 | 49–100 | N | 3,360–6,711 |
| N: released, back to idle | -32.7 | -19.6 | 0 | 0 | 0–90 | N | 1,825–6,675 |
| select D with the pedal floored: engages when the revs drop, then accelerates | -20.4 | -7 | 0 | 0 | 0–100 | N, 1, 2 | 1,557–6,507 |
| N while driving: coasting | -32.6 | -11.9 | 0 | 0 | 0–83 | N | 2,557–6,669 |
| N while driving: revving (full pedal 1.5 s) | -26.4 | -11.4 | 0 | 0 | 0–100 | N | 2,394–6,707 |
| back to D while driving, light pedal | -28.6 | -16.5 | 0 | 0 | 0–30 | 3, 4, 5 | 1,937–5,539 |

### Lexus LFA (V10, single-clutch)

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%) | Gear shown | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|
| idle in D | -36.4 | -21.8 | 0 | 0 | 0–0 | 1 | 903–903 |
| N: idle | -36.6 | -21 | 0 | 0 | 0–0 | N | 903–903 |
| N: three blips (full pedal 0.25 s) | -29.3 | -10.3 | 0 | 0 | 0–100 | N | 903–7,144 |
| N: pedal 50 % held | -32.5 | -23.5 | 0 | 0 | 50–50 | N | 4,345–4,788 |
| N: pedal floored, on the limiter | -21.9 | -11 | 0 | 0 | 59–100 | N | 4,391–9,008 |
| N: released, back to idle | -35.9 | -12.4 | 0 | 0 | 0–92 | N | 2,570–8,974 |
| select D with the pedal floored: engages when the revs drop, then accelerates | -20.6 | -8.2 | 0 | 0 | 10–100 | N, 1, 2 | 1,696–8,869 |
| N while driving: coasting | -34.6 | -11.1 | 0 | 0 | 0–92 | N | 3,539–8,970 |
| N while driving: revving (full pedal 1.5 s) | -21.8 | -9.4 | 0 | 0 | 0–100 | N | 3,367–9,001 |
| back to D while driving, light pedal | -31.9 | -20.9 | 0 | 0 | 0–30 | 3, 4, 5, 6 | 2,958–7,388 |

Each window starts when its action is taken, so its ranges include the change from the previous one (a blip window
starts at idle; "select D with the pedal floored" covers the wait in N, the engagement in 1st and the pull into 2nd).
Not checked: listening on headphones or an iPad.
