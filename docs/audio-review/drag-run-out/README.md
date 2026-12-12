# Drag Race sound past the finish line

**Problem (owner report, 2026-12-12):** in a drag race, a car that had already crossed the finish line kept making
sound. The playback's trace ended 40 m past the line at full throttle, and the sound frame kept the launch throttle
(100 %) with the last sample's rpm, so a finished car droned at full load, frozen, until the slower car finished and
1.2 s more.

**Change:**

- **Physics run-out** (`src/physics/runners.ts`, `runOutS`): each lane's run continues past the line with the driver
  lifting after 0.2 s, coasting to 0.8 s, then squeezing the brake on over 1.5 s to 30 % (about 0.3 g, a gentle stop)
  and holding it to a stop (at most 40 s). It is the same simulator, so the automatic's coasting downshifts and the
  engine braking come from the gearbox model. The pedals are recorded in the trace. The timed run (ET, trap, 60 ft,
  0–100) is unchanged: the metrics end at the line, and a test pins that each lane crosses at the same time as an
  ordinary run.
- **Sound from the run-out** (`src/audio/dragSound.ts`): after the line the frames carry the trace's pedals, so the
  engine goes off load (overrun) and its downshifts sound as they happen.
- **Distance, tyres and brakes** (`src/audio/spatial.ts`, `PowertrainVoice` with `spatial`, Drag Race only): the
  listener is the chase camera, which follows the leader and stops at the finish line. Each car is attenuated by
  distance (full level within 15 m, then −6 dB per doubling, floor −42 dB) and dulled by air absorption (low-pass
  from 16 kHz near to 1.8 kHz at 600 m). Tyre roar (−18 dB re a full-throttle engine at 200 km/h, +12 dB per doubling
  of speed, levelling off at −12 dB) and brake hiss (−22 dB at the run-out brake and 150 km/h, with pedal and speed)
  are band-limited noise loops, made once per audio context before any voice starts (so two voices created together
  still start in the same render quantum). The playback runs 2.2 s past the last finisher (was 1.2 s) and fades out
  over its last second.
- A car far behind the leader is quieter during the race too (the camera is with the leader). Live Drive and Tests are
  unchanged (no `spatial`).

## Measured in the app

`node scripts/audio-review/app-check.mjs --only drag` (production build, headless Chromium 158.0.8127.88, the app's
real AudioContext output tapped on the audio thread; no human listening). "Before" is main at `b7a4467`, built in a
worktree and served with `--dist`; "after" is this branch. Lane A is panned left, lane B right, so the channels show
the two cars apart (each also leaks about −7.6 dB into the other side). Page errors 0, clicks 0 and dropouts 0 in
every phase of both runs.

### Lexus IS 200t against itself (dead heat), ¼ mile

| Phase | Before | After |
|---|---:|---:|
| Launch to the line (0–16.8 s) | −17.1 LUFS | −17.1 LUFS |
| Past the line to the end of the playback | −16.9 LUFS (1.3 s) | −28.8 LUFS (2.4 s, including the fade) |

Half-second RMS (left / right, dB) around the line (crossed at 16.8 s):

| t (s) | 16.0 | 16.5 | 17.0 | 17.5 | 18.0 | 18.5 |
|---|---:|---:|---:|---:|---:|---:|
| Before | −19.2 / −19.6 | −19.8 / −20.2 | −19.3 / −19.4 | −18.5 / −18.5 | −35.4 (cut) | — |
| After | −19.2 / −19.6 | −19.8 / −20.1 | −30.5 / −30.5 | −38.0 / −37.9 | −46.0 / −45.9 | −66.8 / −66.9 |

Before the line the two builds agree within 0.2 dB in every half second: the distance and road cues are transparent
while the cars are together. After it the old build stays at full-throttle level until the playback is cut; the new
one drops by 11 dB within half a second (lift, distance) and keeps fading.

### Lexus IS 200t (lane A, left) against Bugatti Chiron Super Sport (lane B, right), ¼ mile

The Chiron crosses at 10.8 s, the Lexus at 16.8 s.

| Phase | Before (L / R dB) | After (L / R dB) |
|---|---:|---:|
| Launch to the Chiron's finish | −22.5 / −23.4 | −25.5 / −24.2 |
| Chiron in its run-out, Lexus still racing | −22.0 / −23.4 | −31.9 / −35.2 |
| Lexus past the line to the end | −22.7 / −23.8 | −34.2 / −39.9 |

Right channel (the Chiron) around its finish:

| t (s) | 10.0 | 10.5 | 11.0 | 11.5 | 12.0 | 12.5 |
|---|---:|---:|---:|---:|---:|---:|
| Before | −23.8 | −23.6 | −24.2 | −23.8 | −23.4 | −23.2 |
| After | −25.0 | −24.7 | −32.8 | −44.6 | −46.7 | −46.8 |

Before, the finished Chiron held its level for the six seconds the Lexus still needed. Now it falls away as it lifts,
brakes and runs down the shut-down area. The left channel shows the Lexus quieter while it trails far behind the
leader (about −29 dB at 5–10 s, against −22 dB before) and getting louder as it approaches the camera at the line
(−44 dB at 11.5 s to −23.5 dB at 16.5 s), then fading after its own finish.

## Checks

- Unit tests: `src/physics/__tests__/runners.test.ts` (run-out pedals; lift, gentle braking, monotonic slowing to a
  stop, under 0.45 g; the timed run identical to an ordinary run), `src/audio/__tests__/dragSound.test.ts` (distance
  law, air absorption, tyre and brake levels; frames on the throttle near the camera during the race, a finished car
  lifted, braking and drawing away while the other races, the end fade, electric power kept).
- Not checked: listening on headphones or an iPad (no device here). Worth a listen: whether the tyre roar and brake
  hiss levels feel right for a car slowing in the distance, and whether the trailing car in a very uneven race should
  stay louder.
