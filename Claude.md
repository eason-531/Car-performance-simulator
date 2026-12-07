# Purpose: Claude logs changes made here; Codex reads this file as a reference before reviewing the branch.
# Rule 1 (Codex): Inspect this file before reviewing the codebase.
# Rule 2 (Claude): Document changes in maximum detail using dense, machine-readable language (human readability is not required).
# Rule 3 (Claude): Clear this file upon creating a new branch. Exclude changes from other branches.
# Rule 4 (Both): Preserve this header block when clearing the file.

```yaml
schema: claude-change-log/v1
branch: claude/charming-feynman-iq6guz (from origin/main 66cfe71 = PR #20 merge; log cleared per Rule 3)
pr_base: main
pull_request: https://github.com/eason-531/Car-performance-simulator/pull/21 (draft; merge left to Eason)
base_choice: latest audio = main 66cfe71 (PR #15 powertrain rebuild merged 2026-11-30; after it only 56b2eec touched src/audio: scenarios.ts recordDrive driveMode param + its test); open PRs at start: #19 only (dashboard, stacked, superseded by merged #20); no open audio PR; unmerged remote branches: claude/upbeat-volta-401qlz (docs only), none audio
codex_md: untouched; content = PR #20 branch review (merged); its open items (physical iPad checks) outside this scope
scope: owner request 2026-12-07: refine engine sound across rev range; batch = high-rpm howl (Lexus LFA, Lamborghini Huracan Performante) + low-rpm load resonance (Audi TT RS) ; regression = Lexus IS200t, Skoda Superb; related voices checked
tested_sha: 2a01235 (code, tests, calibration, review tooling, clips/spectra/measurements); docs-only commit follows (this file)
targets:
  lfa: {id: 2012-lexus-lfa-us-coupe-rwd-6amt, engine: 1LR-GUE 72deg V10 NA, red: 9000, gearbox: single-clutch AMT}
  huracan: {id: 2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct, engine: 5.2 V10 NA, red: 8500, limit: 8700, gearbox: DCT}
  ttrs: {id: 2018-audi-tt-rs-coupe-us-coupe-awd-7dct, engine: 2.5 TFSI I5 turbo, red: 7000, gearbox: DCT}
references (third-party, not committed; analysis helpers scripts/audio-review/reference/*.py, python3 -I, numpy/scipy/matplotlib + ffmpeg):
  access: youtube blocked (bot check); wikimedia upload host 429 from this egress (commons search ok, downloads failed); used dailymotion (yt-dlp) + archive.org
  lfa_diariomotor: {url: https://www.dailymotion.com/video/xyo7ry, mic: cabin, camera on driver door/window, place: airfield, load: 2 WOT runs through gears + lift, rpm: tracked half-order comb, shifts ~9150-9350, notes: mic limiter (flat envelope) -> spectral balance only, measured 7500-9300: leading orders 2(-2.2) 2.5(-7.2) 1.5(-9.1) 1(-10.0) 3(-10.3), order5 -15.4, floor -37.4; 6000-7500 floor -34.7; 4000-6000 floor -29.4 -> floor falls with rpm}
  lfa_km77_interior: {url: https://www.dailymotion.com/video/x91u2t4, mic: cabin, use: tracker check vs speed display + gearing (rear tyre 305/30R20, ratios 3.231/2.188/1.609/1.233/0.970/0.795, final 4.302): tracked 6690/6730/7770 vs computed 6394/6536/7593 rpm @157/204/237 km/h (+2..5 %)}
  lfa_km77_exterior: {url: https://www.dailymotion.com/video/x91u2nq, mic: fixed exterior, receding car, wet runway, use: listening cue only (distance, doppler)}
  lfa_carwow: {url: https://archive.org/details/youtube-FboQ5yuQtGc, mic: cabin start-up then exterior ~2-3 m behind triple tips indoors (reverberant), load: none (stationary free revs), measured blip tops: order2.5 within ~3 dB of strongest, orders 1-3 -4..-12, floor -16..-29, notes: order attribution uncertain in fast blips -> cue}
  huracan_sportauto: {url: https://www.dailymotion.com/video/x6dqw9f, mic: cabin camera, stock press car, timed lap, use: straight full-load 36-45 s, upshifts tracked ~8400-8700, measured 7500-8800: 2.5 lead, 5 -8.6, 1.5 -9.3, 7.5 -10.6, floor -28.0; 6500-7500 floor -26.3}
  huracan_dealer: {url: https://archive.org/details/youtube-Z7CXQjz40_0, content: music 0-60 s then start-up/idle/short stationary blips exterior, use: cue only}
  huracan_excluded: [commons FiExhaust clip (aftermarket), commons NewsTechCars stock clip (download 429), dailymotion x8qn2rl (video game)]
  ttrs_lautomobile: {url: https://www.dailymotion.com/video/x5tb5iw, car: stock press TT RS 8S with optional RS sport exhaust (factory option), mic: fixed exterior behind car, content: idle+stationary revs 9-22 s, WOT drive-away from rest 23-33 s (~2600->5800 rpm 1st, receding, doppler <= ~8 %), measured 1/6-oct envelope re loudest band: idle 678Hz -14.8 / 170Hz -4.4; drive-away 678Hz 0.0 / 854Hz -5.7 / 170Hz -12.3, notes: camera mic weak bass -> within-clip contrast only; light-vs-heavy same gear not available in any stock recording found}
  ttrs_flap_doc: [https://www.audi-mediacenter.com/en/the-audi-tt-rs-2924/engine-2938 (flap in left tailpipe: closed -> rear muffler, opens under higher load; standard and optional exhaust), https://www.audi.com/en/audi-tt-rs-coupe-and-tt-rs-roadster-the-sporty-vanguard-of-the-model-series-6673/engine-6677, https://www.edmunds.com/audi/tt-rs/2018/features-specs/?sub=coupe (sport exhaust $1,000 option US)]
  ttrs_uncertain: whether roster 2018 US car has the optional sport exhaust (US sources disagree) -> listening cue
  excluded_other: hagerty LFA drag race (music+narration), motortrend S209 (music), autotopnl hellcat (no isolated whine line; low-passed) -> considered for supercharger whine candidate, rejected for unclear reference
diagnosis:
  pitch_mapping: correct in base; firing order freq = rpm/60*cyl/2 from simulator engineRpm; harmonics on expected orders at all rpm; reference shift points consistent with gearing -> no rpm/shift/physics change
  lfa_huracan_high_rpm: base full-load intake roar (bandpassed noise modulated by intake pulses) becomes continuous at high rpm and dominates: LFA 8500 rpm WOT: intake off -> rms -19.6 -> -27.6 dB, floor -28.4 -> -40.7; rasp minor; huracan 8000 rpm: intake +6 dB; base floor rises with rpm (LFA pull bands -32.5/-23.0/-21.4) = opposite of references; identical cylinders -> only firing-order multiples; bank order 2.5 cancels in mono (dual exhaust antiphase)
  ttrs_low_rpm: base muffler opening gated smoothstep(fill)*clamp(rpm/red+0.25) -> heavy vs light at 1900-2800 rpm differ in level only; 550-850 Hz share heavy -24.7 vs light -26.2 (1.5 dB)
  owner_turbo_cars: already tonal at high rpm (floor -47..-54 dB), not affected
changes (commit 2a01235):
  src/audio/dsp/types.ts: EngineVoicing.howl? {hz,q,db,fromRev,noiseCut,intake}, EngineVoicing.flap? {hz,q,db,openLoad,openDb}
  src/audio/dsp/engine.ts:
    howl: parallel bandpass L(hz) R(hz*1.03) gain (10^(db/20)-1)*howlAmt; howlAmt = onepole30ms(smoothstep(fromRev,1,rev)*smoothstep(0.25,0.9,fillEff)); tonal = 1-noiseCut*howlAmt multiplies rasp (both banks), intake roar, block mech noise; airbox pulse gain *(1+intake*howlAmt)
    flap: load=max(fillEff,thrEff); open if load>openLoad, close if load<openLoad-0.15; flapPos onepole 80 ms; parallel bandpass L(hz) R(hz*1.04) gain (10^(db/20)-1)*flapPos; broadband *(1+(10^(openDb/20)-1)*flapPos); muffler corner opening = max(rpm/load opening, 0.7*flapPos) (per block); primed at voice start from initial fill/throttle
    invariance: fields absent -> multiplications by exactly 1, no extra RNG draws, filters not created -> sample-identical output (verified)
  src/audio/voicing.ts: CarNote.howl/flap/imbalance; firingSlots = layoutSlots (old body) + imbalance pattern weight*(1+0.12*imb*strength[k%16]), delayS += 0.22ms*imb*timing[k%16]; header note on tuned voices
    lfa: imbalance 1.6, howl {hz 370, q 2, db 10, fromRev 0.45, noiseCut 0.85, intake 1}
    huracan: imbalance 1.2, howl {hz 335, q 1.8, db 8, fromRev 0.45, noiseCut 0.7, intake 0.8}
    ttrs: flap {hz 690, q 3, db 10, openLoad 0.55, openDb 0}
    rs3: unchanged on purpose (same family + documented flap, no stock 8Y low-rpm reference)
  src/audio/calibration.generated.ts (npm run generate:audio): ttrs -7.66 -> -10.46, lfa -14.49 -> -14.13, huracan -13.92 -> -13.75; others unchanged
  src/audio/scenarios.ts: VoiceScenarioId idle|low-cruise|rollon-light|rollon-heavy|full-pull; fixedGearDrive(spec,gear,startRpm,maxS,pedal,stop,upshiftAt) manual-mode hold; ROLL_ON_GEAR 3, ROLL_ON_START 0.25*red (>=1.5*idle), ROLL_ON_END 0.62*red, pedals light 0.35 heavy 1.0; full-pull gear 2 from 0.3*red, manual upshift at 0.985*red, 1.4 s, lift 2.5 s; VOICE_SCENARIO_IDS
  src/audio/__tests__/sound.test.ts (+5): howl LFA/Huracan at 0.94*red WOT floor < -33 and < untuned-5, max(2.5,5)=0, min > -6, order3.5 > -30 (measured lfa -45.9 vs untuned -25.5; huracan -40.4 vs -28.3); part throttle 0.9*red equals untuned within 1 LU (measured 0.00); ttrs 3rd 1900-2800 rpm 550-850 share heavy-closed > 5 (7.7), heavy-light > closed gap + 6 (9.1 vs 1.4), light/cruise/idle sample-identical to no-flap; only {lfa,huracan,ttrs} carry howl/flap, owner cars none
  scripts/audio-review/voices.mjs + voices-harness.ts + voices.html (new): copies base src/audio (git show) to legacy-base/audio (imports repointed), renders both through app AudioWorklet voice + trim + bus (ambience, true-peak limiter) in OfflineAudioContext, Chromium; outputs docs/audio-review/rev-range/{clips/*.mp3 (-20 LUFS, 128k, 48 kHz), spectra/*.jpg (canvas, before/after + rpm/pedal trace), measurements.md}, scripts/audio-review/out/voices/voices.json; measures pre-limiter LUFS, TP, clicks/dropouts (app-check criteria), clipped samples, sample identity, order bands (full throttle), band shares
  scripts/audio-review/app-check.mjs: --only rev-range (LFA, Huracan, TT RS in Live Drive: idle, 35 % pedal, W held 6 s, lift, Manual 4 downshifts then 35 % and 100 % roll-on same gear) -> app-check-rev-range.json
  scripts/audio-review/reference/ (new, optional): spec_lib.py, track.py (Viterbi half-order comb rpm tracker + order levels/floor), compare.py, envelope.py, README with commands
  eslint.config.js: ignore scripts/audio-review/{legacy,legacy-base,out}/**; scripts/audio-review/.gitignore += legacy-base/
  docs: docs/audio-review/rev-range/README.md (references, diagnosis, windows, spectra, clips, regressions, listening checks), README.md "Rev range" bullet, docs/audio-review/README.md pointer note
results (browser renders, Chromium 158.0.8127.88, final output, full-throttle frames, re strongest half order):
  lfa_full_pull: floor 4050-5940 -32.5->-34.0, 5940-7470 -23.0->-31.6, 7470-9300 -21.4->-34.7; order2.5 -22.6->-13.8, -15.0->-4.9, -12.6->-1.1; other half orders 1-4 now -12..-29 (cabin ref 1-3 within ~10 dB -> richer low-order comb not matched = open)
  huracan_full_pull: floor 3825-5610 -32.5->-32.9, 5610-7055 -23.7->-30.0, 7055-8800 -23.1->-32.9; order2.5 -23.0->-16.4, -17.1->-6.9, -13.0->-3.4
  ttrs: rollon 3rd 1900-2800 rpm 550-850 share heavy -24.7->-17.1, light -26.2->-26.2; full pull order7.5 +8..+11 dB 4620-7300, floor +1.6..+3.3 dB
  windows: lfa WOT from ~4000 rpm (0.45 red), strongest 6000-9000; huracan WOT from ~3800, strongest 5600-8700; ttrs load>=0.55 any rpm, measured low-rpm window 1900-2800 rpm 3rd; part load/idle/cruise/lift: lfa <=+0.6 LU, huracan idle/cruise/light <=0.3 LU lift-off 0.6 LU, ttrs character identical but -2.8 LU (trim)
  levels_pre_limiter (LUFS before->after): lfa idle -37.0->-36.7, cruise -33.7->-33.3, light -30.7->-30.1, heavy -22.4->-21.9, pull -20.3->-20.2; huracan -36.7->-36.5, -34.4->-34.2, -30.9->-30.6, -22.2->-21.9, -20.4->-20.4; ttrs -33.2->-36.0, -31.6->-34.4, -27.9->-30.7, -19.9->-20.4, -21.1->-20.9
  dynamics (sound.test idle/cruise/liftOff re -20 LUFS): ttrs -13.6/-9.8/-10.8 -> -16.4/-12.6/-13.6 (cruise now roster minimum; previous min -12.2), lfa -17.6/-8.9/-19.7 -> -17.0/-8.4/-19.2, huracan -17.2/-8.7/-13.8 -> -16.9/-8.3/-14.4
  clips: 30 mp3 (3 targets x 5 scenarios x before/after), measured -20.4 LUFS each (mp3 encode), TP <= -4.6 dBFS after normalization
verification:
  npm_run_check: PASS on 2a01235 (Node 22.23.5): typecheck, lint, vitest 57 files passed + 2 skipped / 1707 tests passed + 2 skipped (+5 vs 1702), vite build (pre-existing chunk-size warning)
  git_diff_check: clean (66cfe71..2a01235 and working tree)
  identity_offline: all 86 voices (incl ioniq #virtual) base vs 2a01235, 6 s timeline idle/part/WOT sweep into fuel cut/upshift/lift/light downshift: 83 identical (max |d| 0), changed = lfa, huracan, ttrs only
  identity_browser: is200t + superb x 5 scenarios, rs3/carrera-gt/911-gt3/s2000 x (heavy roll-on, pull), mclaren-f1 pull: max sample difference 0
  artefacts_browser (34 cases): dropouts 0, clipped 0, max TP -6.6 dBTP; clicks 0 for targets/owner/rs3/carrera/f1; 911 GT3 405-461 and S2000 540-1292 detector hits identical before/after (pre-existing sharp pulses, unchanged)
  in_app (dist from npm run check on 2a01235, app-check --only rev-range, Chromium headless, worklet voices 2, main-thread nodes 0): lfa/huracan/ttrs all phases clicks 0 dropouts 0, page errors 0, max TP -7.6 dBTP; manual same-gear full vs light roll-on +14.8 (lfa) +15.4 (huracan) +12.2 (ttrs) LU (first run on pre-comment tree: also 0 clicks/dropouts/errors, TP <= -7.5)
  reproducibility: re-running voices.mjs on 2a01235 regenerates committed clips/spectra/measurements byte-identical (git status clean)
unavailable_or_pending:
  - human listening: none possible (no headphones/speakers/device); all evidence measured; listening sequence in docs/audio-review/rev-range/README.md#listening-checks-still-needed (blocks: perceptual sign-off of howl/flap character; needs: Eason listening ~10 min)
  - native iPad Safari playback: not run (no device)
  - stock light-vs-heavy same-gear reference recordings: none found for TT RS (contrast in reference = idle/stationary vs full-load drive-away); RS 3 8Y low-rpm reference: none -> RS 3 left unchanged
  - commons stock Huracan Performante (NewsTechCars) and Audi RS3/TT RS clips: download blocked (HTTP 429 from upload.wikimedia.org)
  - LFA cabin low-order comb (orders 1-3 within ~10 dB) not reproduced; possible follow-up after listening
owner_decisions_open:
  - TT RS closed-flap phases 2.8 LU quieter in app (level-match consequence); keep, or ask for a softer flap (lower db) to narrow it
  - merge of draft PR left to Eason
```
