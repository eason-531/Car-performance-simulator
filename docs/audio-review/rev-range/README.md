# Rev-range voice review: high-rpm howl and low-rpm load resonance

Branch `claude/charming-feynman-iq6guz`, from `main` at `66cfe71` (PR #20 merged; the last audio work is PR #15, merged;
no audio pull request was open). **Before** is the voice at `66cfe71`, **after** is this branch. Tested commit, checks
and the full log: [`Claude.md`](../../../Claude.md). Generated tables: [`measurements.md`](measurements.md).

## Batch

| Car | Why | Reference used |
|---|---|---|
| Lexus LFA | Known for its howl near the 9,000 rpm red line; the simulator's voice grew noisier, not more tonal, toward it | diariomotor in-cabin runs; km77 in-cabin and exterior runs; carwow exterior revs |
| Lamborghini Huracán Performante | Same complaint near its 8,500 rpm red line | Sport Auto Supertest in-cabin lap; dealer exterior revs |
| Audi TT RS (2018) | Documented exhaust flap that opens under higher load at any rpm; in the stock recording a 550–850 Hz resonance appears at low rpm under load, missing from the simulator | L'Automobile Sportive exterior idle, revs and full-throttle drive-away; Audi's flap description |
| Lexus IS 200t, Škoda Superb 280 | Owner cars: regression checks | — |
| Audi RS 3, Porsche Carrera GT, 911 GT3, Honda S2000, McLaren F1 | Related voices (same five-cylinder family, or NA engines with strong induction on the same code paths) | — |

## References

All are stock cars as far as can be established. Nothing from them is stored in the repository. Measured with the
optional helpers in [`scripts/audio-review/reference`](../../../scripts/audio-review/reference/README.md), which
track engine speed from the half-order comb of the harmonics. Where a detail cannot be established, it is kept below
as a listening cue rather than a target.

- **LFA, diariomotor**, [“Lexus LFA, prueba de aceleración y velocidad - Onboard”](https://www.dailymotion.com/video/xyo7ry).
  Cabin, with the camera on the driver's door/window on an airfield. Two full-throttle runs through the gears. Tracked
  upshifts at about 9,150–9,350 rpm, then a lift. The mic limits the level (the envelope is flat), so only the spectral
  balance is used. Measured at 7,500–9,300 rpm:
  - the half orders 2, 2.5, 1.5, 1 and 3 lead (−2 to −10 dB re the strongest), and the firing order 5 is at −15 dB;
  - the between-order floor is −37 dB, falling with rpm (−29 dB at 4,000–6,000 and −35 dB at 6,000–7,500): the
    engine becomes more tonal toward the red line.
- **LFA, km77**, [interior](https://www.dailymotion.com/video/x91u2t4) and
  [exterior](https://www.dailymotion.com/video/x91u2nq) acceleration runs.
  - The interior's speed display checks the tracker: 6,690 / 6,730 / 7,770 rpm tracked against 6,394 / 6,536 /
    7,593 rpm from the gearing at 157 / 204 / 237 km/h, 2–5 % higher as tyre growth and slip at full load would give.
  - The exterior run recedes from a fixed camera on a wet runway (distance, Doppler), so it is a listening cue only.
- **LFA, carwow** ([Mat Watson, archived](https://archive.org/details/youtube-FboQ5yuQtGc)).
  - Start-up in the cabin, then idle and stationary free revs with the mic about 2–3 m behind the triple tips,
    indoors (reverberant).
  - No road load. At the tops of the blips the bank order 2.5 is within about 3 dB of the strongest line, with orders
    1–3 around −4 to −12 dB.
  - Order attribution is uncertain in the fast blips, so this is a cue that the exterior sound is also rich in half
    orders, not a target.
- **Huracán Performante, Sport Auto**, [“Supertest Lamborghini Huracan Performante (2018)”](https://www.dailymotion.com/video/x6dqw9f).
  - Cabin camera on a timed lap in a stock press car. A straight full-load stretch (36–45 s) has upshifts at about
    8,400–8,700 rpm (the limiter is 8,700).
  - Measured at 7,500–8,800 rpm: order 2.5 leads, then 5 (−8.6 dB), 1.5 (−9.3) and 7.5 (−10.6). The floor is −28 dB
    (−26 dB at 6,500–7,500).
- **Huracán Performante, dealer walkaround** ([archived](https://archive.org/details/youtube-Z7CXQjz40_0)).
  - Music for the first minute, then start-up, idle and short stationary blips outside.
  - Listening cue only (the blips are too short for a loaded comparison).
  - A Commons upload of NewsTechCars' stock Performante could not be downloaded (Wikimedia returned 429 from this
    environment). Another Commons clip is from an aftermarket Fi exhaust and was excluded.
- **TT RS, L'Automobile Sportive**, [“Audi TT RS 8S (2017) - L5 turbo big sound & sport exhaust”](https://www.dailymotion.com/video/x5tb5iw).
  - Stock press car with the optional RS sport exhaust (a factory option). Fixed exterior camera behind the car: idle
    and stationary revs, then a full-throttle drive-away from rest (about 2,600 → 5,800 rpm in 1st, receding, so
    Doppler is up to about 8 %).
  - Long-term 1/6-octave envelopes, re the loudest band:
    - at idle and stationary revs, 678 Hz is at −14.8 dB and 170–340 Hz leads;
    - in the low-rpm full-load drive-away, 678 Hz becomes the loudest band (0 dB), 854 Hz is at −5.7 dB and 170 Hz
      drops to −12.3 dB.
  - The camera mic is weak in the bass, so the comparison is within the clip, not against the simulator's absolute
    balance.
  - The load contrast here is between idle/stationary revs and a full-load pull, not light and heavy pedal in the same
    gear: no stock recording of that was found.
  - Audi describes the flap as rerouting the gas through the rear muffler when closed and opening under higher loads,
    on the standard and the optional exhaust ([Audi MediaCenter](https://www.audi-mediacenter.com/en/the-audi-tt-rs-2924/engine-2938),
    [audi.com](https://www.audi.com/en/audi-tt-rs-coupe-and-tt-rs-roadster-the-sporty-vanguard-of-the-model-series-6673/engine-6677)).
  - US sources disagree on what the 2018 US car's optional sport exhaust adds
    ([Edmunds](https://www.edmunds.com/audi/tt-rs/2018/features-specs/?sub=coupe)). Whether the roster car has it is
    a listening cue.

Other material was considered and not used: YouTube downloads are blocked here, and Hagerty's LFA drag race,
MotorTrend's S209 test and an AutoTopNL Hellcat run have music or narration over the engine.

## What was wrong: pitch or load?

**Not the rpm-to-pitch mapping.** In both versions the synthesizer's firing order sits at rpm / 60 × cylinders / 2,
from the simulator's own engine speed, and the harmonics land on the expected orders at every rpm (spectrograms
below). The references' tracked shift points agree with the published gearing. No change to rpm mapping, shift
timing or physics was needed or made.

**How the sound changes with load and rpm:**

- **LFA and Huracán near the red line.** At full load the base voice's intake roar (band-passed noise modulated by the
  intake pulses) merges into continuous noise as the pulses crowd together. It carried most of the level: at
  8,500 rpm, removing the intake path dropped the LFA by 8 dB and its between-order floor from −28 to −41 dB.
  - The base floor rose with rpm (LFA: −32 → −23 → −21 dB over the three bands below), the opposite of the
    references.
  - Only the firing order (5) stood out. Identical cylinders cancel the other half orders, and the two banks' order 2.5
    largely cancels in a mono mix (phone and iPad speakers).
- **TT RS at low rpm.** The base muffler's "opening" was gated by rpm (`rpm / redline + 0.25`), so at 1,800–3,000 rpm a
  heavy pedal changed the level and a little brightness, not the character. In the 550–850 Hz band the heavy roll-on
  measured only 1.5 dB above the light one.

## Changes

Shared engine-family model, `src/audio/dsp/engine.ts` and `src/audio/dsp/types.ts`. Both fields are optional; a voice
without them renders sample-for-sample as before.

- **`howl`: high-rpm induction/collector tuning.**
  - Comes in with rpm (from 45 % of the red line) and load (manifold fill, smoothed over 30 ms).
  - A fixed resonance, added in parallel so its gain can move without zipper noise. The low firing orders sweep into
    it near the red line, where the harmonics are spaced wider than its bandwidth.
  - Intake roar, flow rasp and block noise give way to the tonal pulses; the intake pulse train is lifted.
  - At part load and on overrun it is absent: at 90 % of the red line with a light pedal, both cars render within
    0.0 LU of the untuned voice.
- **`flap`: load-opened exhaust flap.**
  - Opens when the pedal or manifold load passes `openLoad` (closes 0.15 below it), at any rpm, and swings in about
    0.1 s.
  - Open, it adds the open path's resonance and opens the muffler corner (at least 70 %).
  - Closed, the voice is exactly as before.
- **`imbalance`** (voicing builder, `src/audio/voicing.ts`): a fixed per-cylinder pattern of pulse strength (±12 % ×
  the setting) and runner timing (up to 0.22 ms × the setting). Every half order of the cycle is heard, and the bank
  order no longer cancels in mono.

Per car (`NOTES` in `src/audio/voicing.ts`; the owner cars are untouched):

| Car | Setting |
|---|---|
| Lexus LFA | `imbalance 1.6`, `howl { 370 Hz, Q 2, +10 dB, from 0.45, noiseCut 0.85, intake ×2 }` |
| Lamborghini Huracán Performante | `imbalance 1.2`, `howl { 335 Hz, Q 1.8, +8 dB, from 0.45, noiseCut 0.7, intake ×1.8 }`: rawer than the LFA, as the reference's higher floor suggests |
| Audi TT RS | `flap { 690 Hz, Q 3, +10 dB, opens at 0.55 load }` |

The RS 3 shares the TT RS's five-cylinder family and Audi documents a flap on it too. It is deliberately unchanged
until a stock RS 3 (8Y) low-rpm recording is available.

## Results (browser renders, final output)

Generated by `scripts/audio-review/voices.mjs` in Chromium 158.0.8127.88. Each version uses its own trim, then the app's
AudioWorklet voice and the master bus with ambience and the true-peak limiter. Both versions get the same simulator
frames (the scenarios in `src/audio/scenarios.ts`).

### Where each car changed

**Lexus LFA**

- Full load from about 4,000 rpm, strongest from 6,000 rpm to the red line.
- Between-order floor, before → after: −23.0 → −31.6 dB (5,940–7,470 rpm) and −21.4 → −34.7 dB (7,470–9,300 rpm);
  the reference was −35 and −37.
- Bank order 2.5: −15.0 → −4.9 and −12.6 → −1.1 dB.
- The other half orders (1–4) now sit 12–29 dB under the leading lines. Before, noise filled their bins, so their
  measured levels were partly noise. In the cabin reference, orders 1–3 are within about 10 dB of the strongest line.
  That richer low-order comb is not matched (see the listening checks).
- Below about 4,000 rpm, at part load, at idle and on lift-off, the voice is the same, apart from the cylinder-to-cylinder
  texture (≤ +0.6 LU).

**Lamborghini Huracán Performante**

- Full load from about 3,800 rpm, strongest from 5,600 rpm to the limiter.
- Floor −23.7 → −30.0 dB (5,610–7,055 rpm) and −23.1 → −32.9 dB (7,055–8,800 rpm); the reference was −26 and −28.
- Order 2.5: −17.1 → −6.9 and −13.0 → −3.4 dB.
- Idle, cruise and light pedal within 0.3 LU of before; lift-off within 0.6 LU.

**Audi TT RS**

- Load ≥ 0.55 at any rpm. The low-rpm window measured is 1,900–2,800 rpm in 3rd.
- Heavy roll-on: the 550–850 Hz share goes −24.7 → −17.1 dB. The light roll-on (35 % pedal) stays at −26.2 dB, so
  heavy minus light goes from 1.5 to 9.1 dB.
- At high rpm under full load the same resonance lifts order 7.5 by 8–11 dB at 4,600–7,300 rpm. The full pull's
  between-order floor rises 1.6–3.3 dB (more energy around 700 Hz).
- Light pedal, low-rpm cruise, idle and lift-off render exactly as without the flap. They are 2.8 LU quieter in the
  app because the trim falls by 2.8 dB to keep the full-load reference at −20 LUFS. The TT RS now cruises about as
  quietly as the electric cars (−12.6 LU re its full-load reference; the roster's quietest was −12.2).

| Car | Low-rpm roll-on (heavy) | High-rpm pull (with upshift and lift-off) |
|---|---|---|
| LFA | ![LFA heavy roll-on](spectra/lfa-rollon-heavy.jpg) | ![LFA full pull](spectra/lfa-full-pull.jpg) |
| Huracán Performante | ![Huracán heavy roll-on](spectra/huracan-performante-rollon-heavy.jpg) | ![Huracán full pull](spectra/huracan-performante-full-pull.jpg) |
| TT RS | ![TT RS heavy roll-on](spectra/tt-rs-rollon-heavy.jpg) | ![TT RS full pull](spectra/tt-rs-full-pull.jpg) |

TT RS light roll-on, same gear and rpm, for contrast: [spectra/tt-rs-rollon-light.jpg](spectra/tt-rs-rollon-light.jpg).

### Clips (level-matched, 1×)

Final output normalized to −20 LUFS integrated (MP3, 128 kbit/s, 48 kHz), so each pair compares character, not
level. Scenarios:

- **Idle:** parked.
- **Low-rpm cruise:** 3rd gear at 25 % of the red line, speed-holding pedal.
- **Light / heavy roll-on:** from that cruise, 35 % / 100 % pedal in the same gear, up to 62 % of the red line.
- **Full pull:** 2nd gear from 30 % of the red line to the red line, an upshift there, 1.4 s in 3rd, then a lift.

| Car | Idle | Low-rpm cruise | Light roll-on | Heavy roll-on | Full pull, upshift, lift-off |
|---|---|---|---|---|---|
| LFA | [before](clips/lfa-idle-before.mp3) · [after](clips/lfa-idle-after.mp3) | [before](clips/lfa-low-cruise-before.mp3) · [after](clips/lfa-low-cruise-after.mp3) | [before](clips/lfa-rollon-light-before.mp3) · [after](clips/lfa-rollon-light-after.mp3) | [before](clips/lfa-rollon-heavy-before.mp3) · [after](clips/lfa-rollon-heavy-after.mp3) | [before](clips/lfa-full-pull-before.mp3) · [after](clips/lfa-full-pull-after.mp3) |
| Huracán Performante | [before](clips/huracan-performante-idle-before.mp3) · [after](clips/huracan-performante-idle-after.mp3) | [before](clips/huracan-performante-low-cruise-before.mp3) · [after](clips/huracan-performante-low-cruise-after.mp3) | [before](clips/huracan-performante-rollon-light-before.mp3) · [after](clips/huracan-performante-rollon-light-after.mp3) | [before](clips/huracan-performante-rollon-heavy-before.mp3) · [after](clips/huracan-performante-rollon-heavy-after.mp3) | [before](clips/huracan-performante-full-pull-before.mp3) · [after](clips/huracan-performante-full-pull-after.mp3) |
| TT RS | [before](clips/tt-rs-idle-before.mp3) · [after](clips/tt-rs-idle-after.mp3) | [before](clips/tt-rs-low-cruise-before.mp3) · [after](clips/tt-rs-low-cruise-after.mp3) | [before](clips/tt-rs-rollon-light-before.mp3) · [after](clips/tt-rs-rollon-light-after.mp3) | [before](clips/tt-rs-rollon-heavy-before.mp3) · [after](clips/tt-rs-rollon-heavy-after.mp3) | [before](clips/tt-rs-full-pull-before.mp3) · [after](clips/tt-rs-full-pull-after.mp3) |

The TT RS's idle, cruise and light roll-on clips are the same sound before and after. Only the app level differs,
which the level matching removes.

## Regressions and artefacts

- **Identity.** Each case renders both versions from the same controls and compares them sample for sample.
  - The browser renders of the IS 200t and Superb (all five scenarios) and of the RS 3, Carrera GT, 911 GT3, S2000
    and McLaren F1 (roll-on and pull) are identical.
  - An offline check over all 86 voices (idle, part load, a full sweep into the limiter, an upshift, a lift, a light
    downshift) finds 83 identical. Only the LFA, Huracán Performante and TT RS changed.
- **Calibration.** `npm run generate:audio` changed three trims only: TT RS −7.66 → −10.46 dB, LFA −14.49 → −14.13 dB,
  Huracán Performante −13.92 → −13.75 dB. Every voice still meets −20 ±2 LU on both reference parts.
- **Dynamics,** re each voice's full-load reference (idle / cruise / lift-off, LU):
  - TT RS: −13.6 / −9.8 / −10.8 → −16.4 / −12.6 / −13.6;
  - LFA and Huracán: within 0.6 LU of before.
- **Clicks, clipping, dropouts** (browser renders of all 34 cases):
  - 0 dropouts and 0 clipped samples; the highest final-output true peak is −6.6 dBTP.
  - Click detector: 0 for every target, owner car, RS 3, Carrera GT and McLaren F1.
  - The 911 GT3 and S2000 renders trip it (405–1,292 hits), identically before and after. These are their sharp
    induction/exhaust pulses at high rpm, not an artefact of this change, and are left as they were.
- **In the app** (`app-check.mjs --only rev-range`, production build of the tested commit, Chromium; LFA, Huracán Performante and TT RS in
  Live Drive): idle, light pedal, a full-throttle pull through the gears, lift-off, then Manual light and
  full-throttle roll-ons in the same gear. 0 clicks, 0 dropouts, 0 page errors; final-output true peak ≤ −7.5 dBTP.

## Listening checks still needed

No human listening was possible in this environment: there are no headphones, speakers or device here. Everything
above is measured. For Eason, about 10 minutes, with headphones and then the iPad speakers, volume set once:

1. **LFA and Huracán full-pull pairs.** Near the red line the after clip should sound like a rising howl with a clear
   pitch, not a hiss or roar. Upshifts and lift-offs should be unchanged in timing. The Huracán should stay rawer and
   rougher than the LFA.
2. **LFA and Huracán idle and low-rpm cruise pairs.** The difference should be slight: a little more cylinder-to-cylinder
   texture, no extra loudness, no lumpy idle.
3. **TT RS heavy vs light roll-on (after).** Same gear, same rpm. Under full throttle a hollow "howl" in the low mids
   should appear as the flap opens; with 35 % pedal it should not. Check that the full-throttle sound is not "wah"-like
   or synthetic.
4. **In the app.** Live Drive with the TT RS: cruise, then floor it in a manual gear around 2,000 rpm. Judge whether
   cruising is now too quiet next to the IS 200t and Superb (it is 2.8 LU quieter than before, by design of the
   level match).
5. **Owner cars.** Drive the IS 200t and Superb briefly. They are sample-identical by measurement, so any perceived
   change would point to something else.

## Reproduce

The published comparison is **before `66cfe71`** (main before the change) and **after `2a01235`** (the change). Name
both: `voices.mjs` without `--base` compares against the merge base with `origin/main`, which after the merge is the
current main head itself, so it would no longer reproduce this comparison (Codex P3
`rev_range_reproduction_drops_historical_baseline_after_merge`).

Regenerate the published evidence into a scratch folder and check it against the committed tables (the after commit's
own script, in a worktree):

```bash
git worktree add ../cps-rev-range-after 2a01235
cd ../cps-rev-range-after && npm ci
node scripts/audio-review/voices.mjs --base 66cfe71 --out /tmp/rev-range-check/out --docs /tmp/rev-range-check/docs
diff <(tail -n +5 docs/audio-review/rev-range/measurements.md) <(tail -n +5 /tmp/rev-range-check/docs/measurements.md)
```

The `diff` compares every table (the header line differs: the script at `2a01235` labels the after side "working
tree"). Encoded MP3s and JPGs can differ at byte level with another ffmpeg or Chromium build; the tables are the
checked evidence.

To compare a later change against its own base, name both sides and keep the output out of this folder unless it is
meant to be published (newer scripts write to `scripts/audio-review/out/voices/docs` unless `--docs` is given, and
label the after side with its commit, noting uncommitted changes):

```bash
node scripts/audio-review/voices.mjs --base <before commit> --docs /tmp/voices-check
```

In the app (production build, headless Chromium):

```bash
npm run build
node scripts/audio-review/app-check.mjs --only rev-range
```

Needs Playwright with Chromium and ffmpeg (`ebur128`, `libmp3lame`), as the existing review does.

### In-app windows: what was actually driven

The first in-app run labelled a phase "35 %" but stepped the pedal with four quick arrow presses, each adding 10 % to
the *applied* pedal (which follows a request at a foot's speed), so the pedal settled near 20 % (Codex P3
`live_drive_audio_harness_mislabels_light_pedal`). Since then:

- the pedal's arrow keys step from the position last asked for, so four quick presses ask for exactly 40 % in the
  app too (`src/components/Pedal.tsx`);
- the harness holds a pointer on the touch pedal at the height that asks for 35 % and waits until the applied pedal
  reads 35 % (±1) before the window starts;
- the Manual roll-ons run in 3rd from the same start rpm (0.25 × red line, the offline review's start), braking back
  to it between the light and the full-throttle window;
- every window reports what was driven in it, read 20 times a second: applied pedal and brake (min, mean, max), the
  gear shown and the engine-speed range. The labels name the measured pedal and start rpm;
- the light/full contrast is measured over the engine-speed range both roll-ons cover, each roll-on only while inside
  it, with rejection rules for a short overlap, a short segment or an unsteady input (Codex P3
  `full_vs_light_audio_delta_uses_different_rpm_ranges`): +8.1 LU (LFA), +8.2 (Huracán), +6.7 (TT RS). The fixed-time
  windows are kept, labelled as such.

The level-matched comparison is the offline, fixed-gear one above (`voices.mjs`: identical simulator frames, 0.35 and
1.0 pedal, both versions through the same trims and bus). The in-app windows are not level-matched between cars
beyond the app's own trims; they show that the app plays the change without clicks, dropouts or errors, and the
light/full contrast at the stated, measured input. The results are in
[`app-check-rev-range.md`](app-check-rev-range.md).
