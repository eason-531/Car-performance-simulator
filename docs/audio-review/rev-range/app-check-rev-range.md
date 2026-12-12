# Rev-range voices in the app: measured windows

Generated from `node scripts/audio-review/app-check.mjs --only rev-range` on the production build of this branch
(Chromium 158.0.8127.88, headless, the app's real AudioContext output tapped on the audio thread; no human listening).
Page errors: 0. Every phase lists what was actually driven in it, read from the app 20 times a second.
Phases in parentheses are transitions between measured windows.

Light and full-throttle roll-ons run in Manual 3rd from the same start rpm (braked back to it in between), the light
one with a pointer held on the touch pedal at 35 %. They are the app's own levels (each car's loudness trim, the master
bus): they show the app plays the voices without clicks, dropouts or errors, and the light/full contrast at the stated,
measured input. The level-matched, fixed-gear comparison is the offline one in [measurements.md](measurements.md).

## Lexus LFA

26.18 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.5 | -21.8 | 0 | 0 | 0–33, 1 | 0–0 | 1 | 903–912 |
| light pedal 35 % (pointer held), automatic | -29.6 | -18.3 | 0 | 0 | 35–35, 35 | 0–0 | 1 | 989–2,409 |
| (release and coast) | -35.2 | -19.5 | 0 | 0 | 0–26, 0.9 | 0–0 | 1, 2 | 1,409–2,457 |
| full throttle (W held): pull through the gears near the red line | -19.6 | -8.2 | 0 | 0 | 0–100, 98.1 | 0–0 | 2, 1, 3 | 1,389–8,885 |
| lift-off and coast | -35.6 | -12.3 | 0 | 0 | 0–83, 2.8 | 0–0 | 3, 4, 5, 6 | 3,628–7,718 |
| (Manual, 3rd, brake to the start rpm) | -35.5 | -14.9 | 0 | 0 | 0–33, 0.4 | 0–100 | 6, 5, 4, 3 | 2,035–7,033 |
| Manual 3rd: 35 % roll-on from 2036 rpm | -29.4 | -17.9 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 2,038–2,534 |
| (release, brake back to the start rpm) | -35.1 | -17.3 | 0 | 0 | 0–100, 14.4 | 0–100 | 3 | 1,970–2,547 |
| Manual 3rd: full-throttle roll-on from 1986 rpm | -21.3 | -8 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 2,027–4,107 |
| (lift) | — | -8.2 | 0 | 0 | 62–98, 80 | 0–0 | 3 | 4,151–4,194 |

## Lamborghini Huracán Performante

29.31 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.5 | -21.8 | 0 | 0 | 0–35, 1 | 0–0 | 1 | 906–944 |
| light pedal 35 % (pointer held), automatic | -30.5 | -19 | 0 | 0 | 35–35, 35 | 0–0 | 1, 2 | 1,081–3,124 |
| (release and coast) | -34.8 | -19.3 | 0 | 0 | 0–25, 0.8 | 0–0 | 2, 3, 4 | 1,311–2,397 |
| full throttle (W held): pull through the gears near the red line | -19.2 | -8.6 | 0 | 0 | 8–100, 98.4 | 0–0 | 4, 1, 2, 3 | 1,302–8,503 |
| lift-off and coast | -32.1 | -9.4 | 0 | 0 | 0–73, 2.3 | 0–0 | 5, 6, 7 | 4,299–8,062 |
| (Manual, 3rd, brake to the start rpm) | -33.8 | -10.3 | 0 | 0 | 0–34, 0.3 | 0–100 | 7, 6, 5, 4, 3 | 1,803–8,286 |
| Manual 3rd: 35 % roll-on from 1803 rpm | -30.1 | -18.8 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 1,808–2,630 |
| (release, brake back to the start rpm) | -34.6 | -12.8 | 0 | 0 | 0–100, 13.8 | 0–100 | 3 | 1,815–2,646 |
| Manual 3rd: full-throttle roll-on from 1828 rpm | -21.5 | -7.2 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 1,906–5,169 |
| (lift) | — | -10.5 | 0 | 0 | 59–94, 76.5 | 0–0 | 3 | 5,239–5,307 |

## Audi TT RS

26.97 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.1 | -21.5 | 0 | 0 | 0–32, 0.9 | 0–0 | 1 | 755–764 |
| light pedal 35 % (pointer held), automatic | -30.9 | -19.6 | 0 | 0 | 35–35, 35 | 0–0 | 1, 2 | 837–2,848 |
| (release and coast) | -33.6 | -20.4 | 0 | 0 | 0–34, 1.1 | 0–0 | 2, 3 | 1,268–2,010 |
| full throttle (W held): pull through the gears near the red line | -20.5 | -7.9 | 0 | 0 | 4–100, 98.2 | 0–0 | 3, 1, 2 | 1,261–6,949 |
| lift-off and coast | -32.5 | -5 | 0 | 0 | 0–80, 2.7 | 0–0 | 4, 5, 6, 7 | 2,381–6,490 |
| (Manual, 3rd, brake to the start rpm) | -33.2 | -10.8 | 0 | 0 | 0–32, 0.4 | 0–100 | 7, 6, 5, 4, 3 | 1,536–5,956 |
| Manual 3rd: 35 % roll-on from 1538 rpm | -30.6 | -18.5 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 1,540–2,048 |
| (release, brake back to the start rpm) | -33.5 | -18.2 | 0 | 0 | 0–100, 13.7 | 0–100 | 3 | 1,519–2,064 |
| Manual 3rd: full-throttle roll-on from 1524 rpm | -20.9 | -6.3 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 1,548–3,077 |
| (lift) | — | -7.8 | 0 | 0 | 63–87, 75 | 0–0 | 3 | 3,124–3,148 |

## Same-gear contrast

| Car | 35 % roll-on (LUFS) | Full-throttle roll-on (LUFS) | Contrast (LU) | Start rpm (35 % / full) | First reported (pedal unverified, about 20 %) |
|---|---:|---:|---:|---|---:|
| Lexus LFA | -29.4 | -21.3 | +8.1 | 2,036 / 1,986 | +14.8 |
| Lamborghini Huracán Performante | -30.1 | -21.5 | +8.6 | 1,803 / 1,828 | +15.4 |
| Audi TT RS | -30.6 | -20.9 | +9.7 | 1,538 / 1,524 | +12.2 |

The first in-app run (PR #21) stepped the pedal with four quick arrow presses that each added 10 % to the applied
pedal, so its "35 %" window ran at about 20 % and its contrast was larger than at 35 % (Codex P3
`live_drive_audio_harness_mislabels_light_pedal`). Both the pedal's keyboard step and the harness are fixed; see
[README.md](README.md#in-app-windows-what-was-actually-driven).
