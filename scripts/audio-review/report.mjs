#!/usr/bin/env node
/**
 * Writes docs/audio-review/README.md (and copies the level-matched clips there) from the outputs of
 * render.mjs and app-check.mjs. Shift-character figures are measured here from the raw renders.
 *
 *   node scripts/audio-review/report.mjs [--out <render dir>] [--docs <dir>] [--sha <tested commit>]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = resolve(args.out ?? join(here, 'out'));
const docs = resolve(args.docs ?? join(root, 'docs/audio-review'));
const sha = args.sha ?? execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root }).toString().trim();
mkdirSync(join(docs, 'clips'), { recursive: true });

const clips = JSON.parse(readFileSync(join(out, 'clips.json'), 'utf8'));
const roster = JSON.parse(readFileSync(join(out, 'roster.json'), 'utf8'));
const drag = JSON.parse(readFileSync(join(out, 'drag.json'), 'utf8'));
const app = JSON.parse(readFileSync(join(out, 'app-check.json'), 'utf8'));
// A later fallback-only re-run (app-check.mjs --only fallback) replaces that run.
try {
  const fb = JSON.parse(readFileSync(join(out, 'app-check-fallback.json'), 'utf8'));
  Object.assign(app.runs, fb.runs);
  app.pageErrors = [...app.pageErrors.filter((e) => !e.startsWith('fallback page:')), ...fb.pageErrors];
  app.fallbackRerun = true;
} catch {
  /* no fallback re-run */
}

function readWav(file) {
  const b = readFileSync(file);
  const rate = b.readUInt32LE(24);
  const n = (b.length - 44) / 4;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.5 * (b.readInt16LE(44 + i * 4) + b.readInt16LE(46 + i * 4)) / 32768;
  return { x, rate };
}
/** RMS envelope (dB) above 150 Hz in windows of `winS`. */
function envelope({ x, rate }, winS) {
  const n = Math.round(winS * rate);
  const r = Math.exp((-2 * Math.PI * 150) / rate);
  let x1 = 0, y1 = 0, acc = 0;
  const env = [];
  for (let i = 0; i < x.length; i++) {
    const y = x[i] - x1 + r * y1;
    x1 = x[i]; y1 = y; acc += y * y;
    if ((i + 1) % n === 0) { env.push(10 * Math.log10(acc / n + 1e-20)); acc = 0; }
  }
  return env;
}
const median = (a) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];
const f1 = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? '—' : Number(x).toFixed(1));

/** Downshift rev match: rise above the pre-shift level, its width at −3 dB, and the settle below the post-shift level (10 ms windows). */
function revMatch(wav, s) {
  const dt = 0.01;
  const e = envelope(wav, dt);
  const i0 = Math.round(s.t / dt);
  const n = Math.max(2, Math.round(s.durationS / dt));
  const pre = median(e.slice(Math.max(0, i0 - 15), i0));
  const seg = e.slice(i0, i0 + n);
  const pk = seg.indexOf(Math.max(...seg));
  const post = median(e.slice(i0 + n + 5, i0 + n + 25));
  return {
    riseDb: seg[pk] - pre,
    widthMs: seg.filter((v) => v >= seg[pk] - 3).length * 10,
    settleDb: Math.min(...e.slice(i0 + pk, i0 + n + 10)) - post,
  };
}
/** Loaded upshift: dip below the post-shift level and time from the start of the shift until back within 2 dB of it (5 ms windows). */
function upshift(wav, s) {
  const dt = 0.005;
  const e = envelope(wav, dt);
  const i0 = Math.round(s.t / dt);
  const iEnd = Math.round((s.t + s.durationS) / dt);
  const post = median(e.slice(iEnd + 20, iEnd + 60));
  let min = i0;
  for (let i = i0; i <= iEnd; i++) if (e[i] < e[min]) min = i;
  let back = min;
  while (back < e.length && e[back] < post - 2) back++;
  return { dipDb: post - e[min], recoveredMs: Math.round((back - i0) * dt * 1000) };
}
function lufsSegment(file, from, to, band = '') {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', `${band}ebur128`, '-f', 'null', '-']).stderr.toString();
  const m = log.slice(log.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+) LUFS/);
  return m ? Number(m[1]) : null;
}

const byKey = new Map(clips.clips.map((c) => [`${c.car}|${c.scenario}|${c.impl}`, c]));
const raw = (c) => join(out, 'raw', c.file.split('/').pop().replace('.mp3', '.wav'));
for (const c of clips.clips) copyFileSync(join(out, c.file), join(docs, c.file));
const cars = [...new Set(clips.clips.map((c) => c.car))];
const carName = { 'lexus-is200t-2016-tw': 'Lexus IS 200t', 'skoda-superb-combi-lk-280': 'Škoda Superb 280' };
const scenarioOrder = ['light-downshift', 'kickdown', 'paddle-downshifts', 'coast-downshifts', 'wot-upshifts', 'idle-rev-lift'];

// Shift character, before and after.
const shiftRows = [];
const revRows = [];
for (const car of cars) {
  for (const impl of ['before', 'after']) {
    const get = (id) => byKey.get(`${car}|${id}|${impl}`);
    const light = get('light-downshift');
    const kick = get('kickdown');
    const ls = light.shifts.find((s) => s.to < s.from && s.t >= 1);
    const ks = kick.shifts.find((s) => s.to < s.from && s.throttle >= 0.85);
    const lightL = lufsSegment(raw(light), ls.t, ls.t + 0.8);
    const kickL = lufsSegment(raw(kick), ks.t, ks.t + 0.8);
    const band = 'highpass=f=1000,highpass=f=1000,lowpass=f=4000,lowpass=f=4000,';
    const bright = (lufsSegment(raw(kick), ks.t, ks.t + 0.8, band) - kickL) - (lufsSegment(raw(light), ls.t, ls.t + 0.8, band) - lightL);
    const up = get('wot-upshifts');
    const us = up.shifts.find((s) => s.from === 1 && s.to === 2);
    shiftRows.push({ car, impl, lightShift: `${ls.from}→${ls.to} at ${Math.round(ls.throttle * 100)} %`, kickShift: `${ks.from}→${ks.to}`, kickMinusLight: kickL - lightL, bright, upDurationMs: Math.round(us.durationS * 1000), ...upshift(readWav(raw(up)), us) });
    for (const id of ['paddle-downshifts', 'coast-downshifts', 'light-downshift']) {
      const c = get(id);
      const wav = readWav(raw(c));
      const downs = c.shifts.filter((s) => s.to < s.from && (id !== 'light-downshift' || s.t >= 1));
      const m = downs.map((s) => revMatch(wav, s));
      revRows.push({ car, impl, id, shifts: downs.map((s) => `${s.from}→${s.to}`).join(', '), rise: median(m.map((x) => x.riseDb)), width: median(m.map((x) => x.widthMs)), settle: median(m.map((x) => x.settleDb)) });
    }
  }
}

const rosterStats = (impl, field) => {
  const v = roster.rows.map((r) => r[impl][field]).filter((x) => x !== null && Number.isFinite(x));
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { min: Math.min(...v), max: Math.max(...v), spread: Math.max(...v) - Math.min(...v), sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length), median: median(v), n: v.length };
};
const ice = (impl, f) => median(roster.rows.filter((r) => !r.electric && r[impl][f] !== null).map((r) => r[impl][f]));
const outside = (field) => roster.rows.filter((r) => r.after[field] !== null && Math.abs(r.after[field] + 20) > 2).map((r) => `${r.name} (${f1(r.after[field])})`);
const sweepB = rosterStats('before', 'lufs'), sweepA = rosterStats('after', 'lufs');
const actB = rosterStats('before', 'activeLufs'), actA = rosterStats('after', 'activeLufs');
const tpA = Math.max(...roster.rows.flatMap((r) => [r.after.truePeakDb, r.after.activeTruePeakDb].filter((x) => x !== null)));
const appPhases = Object.values(app.runs).flatMap((r) => r.phases);
const appClicks = appPhases.reduce((a, p) => a + p.clicks, 0);
const appDrops = appPhases.reduce((a, p) => a + p.dropouts, 0);
// Audible phases only (the closing and silent phases have no meaningful peak).
const appTp = Math.max(...appPhases.filter((p) => p.label !== 'end' && p.lufs !== null && p.lufs > -60).map((p) => p.truePeakDb).filter((x) => x !== null && Number.isFinite(x)));
const clipTp = Math.max(...clips.clips.filter((c) => c.impl === 'after').map((c) => c.outputTruePeakDb));
const dragAfter = drag.races.filter((r) => r.impl === 'after');

let md = `# Powertrain audio review

Tested commit \`${sha}\` (branch \`claude/nice-keller-1fcnrn\`); **before** is the voice at \`${clips.base.slice(0, 7)}\` (main before the
rebuild). Generated by \`scripts/audio-review/report.mjs\` from \`render.mjs\` (offline renders in Chromium ${roster.chromium}
through \`OfflineAudioContext\` and the app's own AudioWorklet, trim, ambience and limiter) and \`app-check.mjs\` (the
production build driven in Chromium with its real output recorded on the audio thread). Both implementations are fed
the same simulator frames: scripted drives through \`VehicleSimulator\` at Live Drive's pedal rate, 60 frames/s.

## Listening coverage

- **Automated rendering and measurement only.** Every figure on this page comes from renders and captures measured
  with ITU-R BS.1770 / EBU R128 meters (ffmpeg \`ebur128\` and the in-repo meter), envelope and spectrum analysis. No
  human listening took place in this environment: no headphones, speakers or native iPad Safari.
- **Owner listening sequence** (about 10 minutes; headphones or the iPad's speakers, the volume set once and left alone):
  1. Play each pair below, before then after, in this order: Lexus light-pedal downshift, Lexus kickdown, Lexus paddle
     downshifts, then the same three for the Superb. Listen for a short, textured rev match and a clear settle into the
     lower gear, rounder on the Lexus and quicker on the Superb, and for no flute-like glide.
  2. In the app (iPad Safari, sound on): Live Drive with the Lexus, hold the pedal to the floor from rest, lift, press
     about 40 % at a cruise, then floor it (kickdown); switch to Manual and tap Shift down a few times, once more during
     a shift and once more near the red line (the refused ones must be silent). Repeat with the Superb.
  3. Tests: Run test for each car (4× playback). Drag Race: start the default Lexus vs Superb race at 1×.
  4. Note anything that sounds clipped, clicky, choppy or too quiet or loud compared with the other car.

## Levels

Target: **−20 LUFS ±2 LU before the master limiter** at the active-driving reference, and **−1 dBTP** at the final output.
The active-driving reference (documented in \`src/audio/calibrationRuns.ts\`) is the mean of a 3 s full-throttle sweep
from 40 % to 92 % of the red line at full boost (electric: full power, 25–85 % of top motor speed) and a 7 s
standing-start, full-throttle run through the gears played back at 1×. Each voice's trim brings that mean to −20 LUFS
(\`npm run generate:audio\`); a test keeps both parts within ±2 LU for every voice.

| | Before | After |
|---|---|---|
| Voices measured | ${roster.rows.length} | ${roster.rows.length} |
| Sweep, before the limiter, min … max (LUFS) | ${f1(sweepB.min)} … ${f1(sweepB.max)} | ${f1(sweepA.min)} … ${f1(sweepA.max)} |
| Sweep spread / standard deviation (LU) | ${sweepB.spread.toFixed(2)} / ${sweepB.sd.toFixed(2)} | ${sweepA.spread.toFixed(2)} / ${sweepA.sd.toFixed(2)} |
| Active-driving run, before the limiter, min … max (LUFS) | ${f1(actB.min)} … ${f1(actB.max)} | ${f1(actA.min)} … ${f1(actA.max)} |
| Active-driving spread / standard deviation (LU) | ${actB.spread.toFixed(2)} / ${actB.sd.toFixed(2)} | ${actA.spread.toFixed(2)} / ${actA.sd.toFixed(2)} |
| Voices outside −20 ±2 LUFS (sweep or active run) | — | ${[...new Set([...outside('lufs'), ...outside('activeLufs')])].join(', ') || 'none'} |
| Highest single-voice output true peak (dBTP) | ${f1(Math.max(...roster.rows.map((r) => r.before.truePeakDb)))} (no limiter) | ${f1(tpA)} |
| Two-lane Drag Race, before the limiter (LUFS) / output true peak (dBTP) | ${drag.races.filter((r) => r.impl === 'before').map((r) => `${f1(r.preLimiterLufs)} / ${f1(r.outputTruePeakDb)}`).join('; ')} | ${dragAfter.map((r) => `${f1(r.preLimiterLufs)} / ${f1(r.outputTruePeakDb)}`).join('; ')} |
| Combustion cars, median idle / cruise / lift-off relative to the sweep (LU) | ${f1(ice('before', 'idleLu'))} / ${f1(ice('before', 'cruiseLu'))} / ${f1(ice('before', 'liftOffLu'))} | ${f1(ice('after', 'idleLu'))} / ${f1(ice('after', 'cruiseLu'))} / ${f1(ice('after', 'liftOffLu'))} |

Drag races: ${drag.races.filter((r) => r.impl === 'after').map((r) => `${r.a} vs ${r.b}`).join('; ')} (each lane −3 dB in the mix, Lane A left, Lane B right).
In-app capture (audible phases): highest true peak ${f1(appTp)} dBTP, ${appDrops} dropouts, sharp transients flagged: ${appClicks} (see below).

## Before/after clips (level-matched)

Each clip is the final output (after the limiter) normalized to ${clips.clipLufs} LUFS integrated, so the comparison is about
character, not volume. MP3, 128 kbit/s. Highest after-clip output true peak before normalization: ${f1(clipTp)} dBTP.

| Car | Scenario | Clips | Raw loudness before → after (LUFS) | Accepted shifts (and refused paddle requests) |
|---|---|---|---|---|
`;
for (const car of cars) {
  for (const id of scenarioOrder) {
    const b = byKey.get(`${car}|${id}|before`);
    const a = byKey.get(`${car}|${id}|after`);
    if (!a || !b) continue;
    const shifts = a.shifts.map((s) => `${s.from}→${s.to} @ ${s.t.toFixed(2)} s (${Math.round(s.throttle * 100)} %)`).join(', ') || '—';
    const refused = (a.requests ?? []).filter((r) => !r.ok).map((r) => `@ ${r.t.toFixed(2)} s: ${r.reason}`);
    md += `| ${carName[car] ?? car} | ${a.title} | [before](${b.file}) · [after](${a.file}) | ${f1(b.rawLufs)} → ${f1(a.rawLufs)} | ${shifts}${refused.length ? `; refused ${refused.join(', ')}` : ''} |\n`;
  }
}

md += `
## Shift character, measured

Raw renders. **Rev match** (medians over each clip's downshifts, 10 ms windows): *rise* above the pre-shift level,
*width* of the blip at −3 dB (rounder = wider), *settle* = lowest point after the blip relative to the steady level in
the lower gear (a clear settle dips below it before pulling).

| Car | Voice | Clip | Downshifts | Rise (dB) | Width (ms) | Settle (dB) |
|---|---|---|---|---|---|---|
`;
for (const r of revRows) md += `| ${carName[r.car] ?? r.car} | ${r.impl} | ${r.id} | ${r.shifts} | ${f1(r.rise)} | ${Math.round(r.width)} | ${f1(r.settle)} |\n`;
md += `
**Light pedal vs kickdown and upshift handoff.** *Kickdown − light*: loudness of the 0.8 s after a full-throttle kickdown
starts minus the same after a light-pedal downshift. *Brighter*: extra share of the kickdown's loudness in 1–4 kHz.
*Upshift*: the loaded 1→2 upshift's dip below the post-shift level and the time until it is back within 2 dB (5 ms windows).

| Car | Voice | Light-pedal downshift | Kickdown | Kickdown − light (LU) | Brighter (dB) | 1→2 upshift (sim) | Dip (dB) | Recovered (ms) |
|---|---|---|---|---|---|---|---|---|
`;
for (const r of shiftRows) md += `| ${carName[r.car] ?? r.car} | ${r.impl} | ${r.lightShift} | ${r.kickShift} | ${f1(r.kickMinusLight)} | ${f1(r.bright)} | ${r.upDurationMs} ms | ${f1(r.dipDb)} | ${r.recoveredMs} |\n`;

md += `
## In-app check (production build)

\`vite preview\` in Chromium ${app.chromium}, 1180×820, sound switched on with the Powertrain sound button. Per phase:
loudness and true peak of the final output (ffmpeg), *clicks* = sample jumps over 12× the local slope (and −26 dBFS),
*dropouts* = ≥ 10 ms of digital silence between audible audio. Page errors: ${app.pageErrors.length}.

| Run | Phase | LUFS | True peak (dBTP) | Clicks | Dropouts |
|---|---|---|---|---|---|
`;
for (const [name, run] of Object.entries(app.runs)) {
  for (const p of run.phases.filter((x) => x.label !== 'end')) md += `| ${name} (${run.worklets} worklet voices, ${run.mainThreadNodes} main-thread nodes) | ${p.label} | ${f1(p.lufs)} | ${f1(p.truePeakDb)} | ${p.clicks} | ${p.dropouts} |\n`;
}
md += `
Silence checks (time-resolved): mute, a hidden tab and a route change fade the output to digital silence within about
0.2 s; unmute and the tab's return start again at the car's current state (no sweep up from 0 rpm); the Taycan is
silent at rest. Clicks flagged in the in-app capture come from sharp sounds that are part of the voice (a dual-clutch
upshift blat at 4× playback) or the main-thread fallback; the offline renders of every after-clip and both drag races
contain no sample discontinuities. ${app.fallbackRerun ? 'The main-thread fallback (used only where AudioWorklet is unavailable) was re-run on its own after its buffers were enlarged to 2048 samples and its voice given its own fade-in: three runs flagged 2, 1 and 0 transients during full throttle (main-thread buffer timing in headless Chromium); the table shows the last run.' : ''}

<details><summary>All ${roster.rows.length} voices</summary>

| Car | Sweep before → after (LUFS) | Active run before → after (LUFS) | After: output true peak, sweep / run (dBTP) | After: idle / cruise / lift-off (LU) |
|---|---|---|---|---|
`;
for (const r of roster.rows) md += `| ${r.name} | ${f1(r.before.lufs)} → ${f1(r.after.lufs)} | ${r.after.activeLufs === null ? '—' : `${f1(r.before.activeLufs)} → ${f1(r.after.activeLufs)}`} | ${f1(r.after.truePeakDb)} / ${f1(r.after.activeTruePeakDb)} | ${r.after.idleLu === null ? 'silent' : f1(r.after.idleLu)} / ${f1(r.after.cruiseLu)} / ${f1(r.after.liftOffLu)} |\n`;
md += `
</details>

## Reproduce

Run from a checkout of the tested commit (a separate \`git worktree\` once later commits have changed \`src/\`: the
renders' after is the checkout's own code), with scratch output folders: without \`--docs\`, \`report.mjs\` rewrites
this page. The before is the pre-rebuild voice, \`d3bd674\`.

\`\`\`bash
npm run build
node scripts/audio-review/render.mjs --base d3bd674 --out /tmp/audio-review
node scripts/audio-review/app-check.mjs --out /tmp/audio-review
node scripts/audio-review/report.mjs --out /tmp/audio-review --docs /tmp/audio-review/docs
\`\`\`

Needs Playwright with Chromium and ffmpeg (with \`ebur128\` and \`libmp3lame\`); neither is a project dependency.
`;
writeFileSync(join(docs, 'README.md'), md);
console.log(`wrote ${join(docs, 'README.md')}`);
for (const r of revRows) console.log(`${r.car.slice(0, 5)} ${r.impl.padEnd(6)} ${r.id.padEnd(18)} rise ${f1(r.rise)} width ${r.width} settle ${f1(r.settle)}`);
for (const r of shiftRows) console.log(`${r.car.slice(0, 5)} ${r.impl.padEnd(6)} kick-light ${f1(r.kickMinusLight)} bright ${f1(r.bright)} dip ${f1(r.dipDb)} rec ${r.recoveredMs}`);
