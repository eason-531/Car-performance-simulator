# Rev-range voices in the app: measured windows

Generated from `node scripts/audio-review/app-check.mjs --only rev-range` on the production build of this branch
(Chromium 158.0.8127.88, headless, the app's real AudioContext output tapped on the audio thread; no human listening).
Page errors: 0. Every phase lists what was actually driven in it, read from the app 20 times a second.
Phases in parentheses are transitions between measured windows.

Light and full-throttle roll-ons run in Manual 3rd from the same start rpm (braked back to it in between), the light
one with a pointer held on the touch pedal at 35 %. They are the app's own levels (each car's loudness trim, the master
bus): they show the app plays the voices without clicks, dropouts or errors, and the light/full contrast at the stated,
measured input. The level-matched, fixed-gear comparison is the offline one in [measurements.md](measurements.md).

## Same gear, same engine speeds: light against full throttle

Each roll-on is measured only while the engine is inside the range both cover (Codex P3
`full_vs_light_audio_delta_uses_different_rpm_ranges`): from the first 20 Hz sample at or above the range's low end to
the last at or below its high end, within the roll-on's own window (boundaries ±50 ms). A comparison is rejected when the
overlap is under 300 rpm, a segment is shorter than 0.5 s, or its input is not steady (pedal ±1 %, one gear).

| Car | Shared range (rpm) | 35 % roll-on | Full-throttle roll-on | Contrast (LU) |
|---|---|---|---|---:|
| Lexus LFA | 2,056–2,504 | -29.4 LUFS over 2.15 s (35 %, gear 3, 2,063–2,504 rpm) | -21.3 LUFS over 0.55 s (100 %, gear 3, 2,056–2,499 rpm) | +8.1 |
| Lamborghini Huracán Performante | 1,880–2,683 | -29.9 LUFS over 2.35 s (35 %, gear 3, 1,887–2,683 rpm) | -21.7 LUFS over 0.6 s (100 %, gear 3, 1,880–2,624 rpm) | +8.2 |
| Audi TT RS | 1,582–2,043 | -30.6 LUFS over 2.15 s (35 %, gear 3, 1,592–2,043 rpm) | -23.9 LUFS over 0.9 s (100 %, gear 3, 1,582–2,017 rpm) | +6.7 |

The full-throttle segments are short (the engine crosses the range quickly), so their integrated loudness rests on few
400 ms gating blocks (stepped every 100 ms: two for the 0.55 s segment, six for the 0.9 s one).

## Fixed 2.5 s windows (not matched by engine speed)

The roll-on windows below run for a fixed time from the same start rpm, so the full-throttle one covers a wider and
higher rpm range than the light one; their difference mixes engine speed with load and is not the contrast above.

| Car | 35 % window (LUFS, rpm) | Full window (LUFS, rpm) | Difference (LU) | First reported (pedal unverified, about 20 %) |
|---|---|---|---:|---:|
| Lexus LFA | -29.6 (2,006–2,504) | -21.4 (2,056–4,138) | +8.2 | +14.8 |
| Lamborghini Huracán Performante | -30 (1,859–2,683) | -21.5 (1,880–5,134) | +8.5 | +15.4 |
| Audi TT RS | -30.6 (1,535–2,043) | -20.8 (1,582–3,111) | +9.8 | +12.2 |

## Lexus LFA: every phase

26.01 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.5 | -21.7 | 0 | 0 | 0–35, 1 | 0–0 | 1 | 903–928 |
| light pedal 35 % (pointer held), automatic | -29.6 | -18.4 | 0 | 0 | 35–35, 35 | 0–0 | 1 | 1,031–2,421 |
| (release and coast) | -35.1 | -20.1 | 0 | 0 | 0–20, 0.7 | 0–0 | 2 | 1,400–2,453 |
| full throttle (W held): pull through the gears near the red line | -19.6 | -7.3 | 0 | 0 | 7–100, 98.6 | 0–0 | 2, 1, 3 | 1,386–8,882 |
| lift-off and coast | -35.8 | -11.5 | 0 | 0 | 0–98, 3.7 | 0–0 | 3, 4, 5, 6 | 3,628–7,697 |
| (Manual, 3rd, brake to the start rpm) | -35.5 | -14.3 | 0 | 0 | 0–35, 0.5 | 0–100 | 6, 5, 4, 3 | 2,002–7,030 |
| Manual 3rd: 35 % roll-on from 2002 rpm | -29.6 | -18.1 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 2,006–2,504 |
| (release, brake back to the start rpm) | -35.4 | -16.9 | 0 | 0 | 0–100, 15.1 | 0–100 | 3 | 1,999–2,509 |
| Manual 3rd: full-throttle roll-on from 2008 rpm | -21.4 | -7.7 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 2,056–4,138 |
| (lift) | — | -10.5 | 0 | 0 | 89–89, 89 | 0–0 | 3 | 4,197–4,197 |

## Lamborghini Huracán Performante: every phase

29.16 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.5 | -21.7 | 0 | 0 | 0–35, 1.3 | 0–0 | 1 | 906–982 |
| light pedal 35 % (pointer held), automatic | -30.5 | -18.3 | 0 | 0 | 35–35, 35 | 0–0 | 1, 2 | 1,147–3,102 |
| (release and coast) | -34.9 | -19.4 | 0 | 0 | 0–9, 0.3 | 0–0 | 3, 4 | 1,307–2,355 |
| full throttle (W held): pull through the gears near the red line | -19.3 | -8.2 | 0 | 0 | 19–100, 98.9 | 0–0 | 4, 1, 2, 3 | 1,302–8,476 |
| lift-off and coast | -32.8 | -10.6 | 0 | 0 | 0–85, 3 | 0–0 | 5, 6, 7 | 4,300–8,273 |
| (Manual, 3rd, brake to the start rpm) | -33.2 | -8.7 | 0 | 0 | 0–35, 0.3 | 0–100 | 7, 6, 5, 4, 3 | 1,850–8,304 |
| Manual 3rd: 35 % roll-on from 1850 rpm | -30 | -17.9 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 1,859–2,683 |
| (release, brake back to the start rpm) | -34.8 | -11 | 0 | 0 | 0–95, 11.4 | 0–100 | 3 | 1,811–2,694 |
| Manual 3rd: full-throttle roll-on from 1822 rpm | -21.5 | -8.2 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 1,880–5,134 |
| (lift) | — | -10 | 0 | 0 | 64–87, 75.5 | 0–0 | 3 | 5,227–5,271 |

## Audi TT RS: every phase

26.76 s captured · AudioWorklet voices 2 · main-thread nodes 0

| Phase | Loudness (LUFS) | True peak (dBTP) | Clicks | Dropouts | Pedal (%, min–max, mean) | Brake (%) | Gear | Engine speed (rpm) |
|---|---:|---:|---:|---:|---|---|---|---|
| idle | -36.2 | -21.6 | 0 | 0 | 0–10, 0.2 | 0–0 | 1 | 755–755 |
| light pedal 35 % (pointer held), automatic | -31 | -19.7 | 0 | 0 | 35–35, 35 | 0–0 | 1, 2 | 784–2,870 |
| (release and coast) | -33.5 | -21.3 | 0 | 0 | 0–30, 1.2 | 0–0 | 2, 3 | 1,264–2,004 |
| full throttle (W held): pull through the gears near the red line | -20.6 | -8.5 | 0 | 0 | 0–100, 98.1 | 0–0 | 3, 1, 2 | 1,256–7,000 |
| lift-off and coast | -31.3 | -6.3 | 0 | 0 | 0–85, 3 | 0–0 | 3, 4, 5, 6, 7 | 2,380–6,497 |
| (Manual, 3rd, brake to the start rpm) | -33.3 | -12 | 0 | 0 | 0–34, 0.4 | 0–100 | 7, 6, 5, 4, 3 | 1,531–5,960 |
| Manual 3rd: 35 % roll-on from 1532 rpm | -30.6 | -19 | 0 | 0 | 35–35, 35 | 0–0 | 3 | 1,535–2,043 |
| (release, brake back to the start rpm) | -33.6 | -18 | 0 | 0 | 0–83, 11.2 | 0–100 | 3 | 1,561–2,053 |
| Manual 3rd: full-throttle roll-on from 1565 rpm | -20.8 | -6.8 | 0 | 0 | 100–100, 100 | 0–0 | 3 | 1,582–3,111 |
| (lift) | — | -6.8 | 0 | 0 | 64–100, 82 | 0–0 | 3 | 3,147–3,193 |

The first in-app run (PR #21) stepped the pedal with four quick arrow presses that each added 10 % to the applied
pedal, so its "35 %" window ran at about 20 % and its contrast was larger than at 35 % (Codex P3
`live_drive_audio_harness_mislabels_light_pedal`). Both the pedal's keyboard step and the harness are fixed; see
[README.md](README.md#in-app-windows-what-was-actually-driven).
