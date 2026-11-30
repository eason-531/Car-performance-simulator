#!/usr/bin/env node
/**
 * Writes docs/audio-review/README.md (and copies the clips there) from the
 * outputs of render.mjs and app-check.mjs. Shift-character figures are
 * measured here from the raw before/after renders.
 *
 *   node scripts/audio-review/report.mjs [--out <render dir>] [--docs <dir>]
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = resolve(args.out ?? join(here, 'out'));
const docs = resolve(args.docs ?? join(root, 'docs/audio-review'));
mkdirSync(join(docs, 'clips'), { recursive: true });

const clips = JSON.parse(readFileSync(join(out, 'clips.json'), 'utf8'));
const roster = JSON.parse(readFileSync(join(out, 'roster.json'), 'utf8'));
const app = JSON.parse(readFileSync(join(out, 'app-check.json'), 'utf8'));

/** 16-bit stereo WAV → mono Float32 and rate. */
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

/** Loaded upshift: depth of the dip below the post-shift level and time until back within 2 dB of it. */
function upshiftShape(wav, s) {
  const dt = 0.005;
  const e = envelope(wav, dt);
  const i0 = Math.round(s.t / dt);
  const iEnd = Math.round((s.t + s.durationS) / dt);
  const post = median(e.slice(iEnd + 20, iEnd + 60));
  let min = i0;
  for (let i = i0; i <= iEnd; i++) if (e[i] < e[min]) min = i;
  let back = min;
  while (back < e.length && e[back] < post - 2) back++;
  return { dipDb: +(post - e[min]).toFixed(1), recoveredMs: Math.round((back - i0) * dt * 1000) };
}
/** Coasting downshift: largest rise above the pre-shift level during the shift (20 ms windows). */
function coastOvershoot(wav, s) {
  const dt = 0.02;
  const e = envelope(wav, dt);
  const i0 = Math.round(s.t / dt);
  const pre = median(e.slice(i0 - 12, i0));
  return +(Math.max(...e.slice(i0, i0 + Math.round(s.durationS / dt) + 2)) - pre).toFixed(1);
}
/** Hann-windowed power spectrum (radix-2, length rounded down to a power of two). */
function powerSpectrum(x) {
  let n = 1;
  while (n * 2 <= x.length) n *= 2;
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(a * k), wi = Math.sin(a * k);
      const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi, xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
      re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi; re[i + k] += xr; im[i + k] += xi;
    }
  }
  return { power: Float64Array.from({ length: n / 2 }, (_, i) => re[i] * re[i] + im[i] * im[i]), n };
}
/** Frequency under which 95 % of the 60 Hz–8 kHz energy lies. */
function rolloff({ x, rate }, from, to) {
  const { power, n } = powerSpectrum(x.subarray(Math.round(from * rate), Math.round(to * rate)));
  const bin = rate / n, lo = Math.ceil(60 / bin), hi = Math.floor(8000 / bin);
  let total = 0;
  for (let i = lo; i <= hi; i++) total += power[i];
  let sum = 0;
  for (let i = lo; i <= hi; i++) { sum += power[i]; if (sum >= 0.95 * total) return i * bin; }
  return hi * bin;
}
/**
 * Pitch coupling during the full-throttle pull in 1st gear: how much the spectrum's 95 % rolloff scales with
 * engine speed between two points (rpm2/rpm1 ≈ 1.8). 1.0 = the whole timbre moves with the pitch, like an
 * instrument playing a glide (the old flute-like downshifts); lower = harmonics move under fixed exhaust resonances.
 */
function pitchCoupling(wav, rpmTrace) {
  const first = rpmTrace.filter(([t, , g]) => g === 1 && t > 1);
  const top = Math.max(...first.map(([, r]) => r));
  const at = (target) => first.reduce((best, p) => (Math.abs(p[1] - target) < Math.abs(best[1] - target) ? p : best));
  const a = at(top * 0.5), b = at(top * 0.9);
  const ra = rolloff(wav, a[0] - 0.15, a[0] + 0.15), rb = rolloff(wav, b[0] - 0.15, b[0] + 0.15);
  return { index: +(Math.log(rb / ra) / Math.log(b[1] / a[1])).toFixed(2), rpm: [a[1], b[1]], rolloffHz: [Math.round(ra), Math.round(rb)] };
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
const shiftRows = [];
for (const car of cars) {
  for (const impl of ['before', 'after']) {
    const get = (id) => byKey.get(`${car}|${id}|${impl}`);
    const light = get('light-downshift');
    const kick = get('kickdown');
    const ls = light.shifts.find((s) => s.to < s.from && s.t >= 1);
    const ks = kick.shifts.find((s) => s.to < s.from && s.throttle > 0.9);
    // Loudness in the same 0.8 s after each downshift starts, on the raw (not level-matched) renders.
    const lightL = lufsSegment(raw(light), ls.t, ls.t + 0.8);
    const kickL = lufsSegment(raw(kick), ks.t, ks.t + 0.8);
    // Brightness: loudness of the 1–4 kHz band relative to the whole signal, same windows.
    const band = 'highpass=f=1000,highpass=f=1000,lowpass=f=4000,lowpass=f=4000,';
    const brightLight = lufsSegment(raw(light), ls.t, ls.t + 0.8, band) - lightL;
    const brightKick = lufsSegment(raw(kick), ks.t, ks.t + 0.8, band) - kickL;
    const up = get('wot-upshifts');
    const coupling = pitchCoupling(readWav(raw(up)), up.rpm);
    const us = up.shifts.find((s) => s.from === 1 && s.to === 2);
    const shape = upshiftShape(readWav(raw(up)), us);
    const coast = get('coast-downshifts');
    const cs = coast.shifts.find((s) => s.to < s.from && s.throttle < 0.02);
    shiftRows.push({ car, impl, kickMinusLight: +(kickL - lightL).toFixed(1), kickBrighterDb: +(brightKick - brightLight).toFixed(1), coupling, lightShift: `${ls.from}→${ls.to} at ${Math.round(ls.throttle * 100)} %`, kickShift: `${ks.from}→${ks.to}`, ...shape, upDurationMs: Math.round(us.durationS * 1000), coastOvershootDb: coastOvershoot(readWav(raw(coast)), cs) });
  }
}

const stats = (impl) => {
  const v = roster.rows.map((r) => r[impl].lufs);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length);
  const ice = (f) => median(roster.rows.filter((r) => !r.electric && r[impl][f] !== null).map((r) => r[impl][f]));
  return { min: Math.min(...v), max: Math.max(...v), spread: Math.max(...v) - Math.min(...v), sd, median: median(v), maxPeak: Math.max(...roster.rows.map((r) => r[impl].peakDb)), idle: ice('idleLu'), cruise: ice('cruiseLu'), lift: ice('liftOffLu') };
};
const before = stats('before');
const after = stats('after');
const f1 = (x) => (x === null || x === undefined ? '—' : Number(x).toFixed(1));
const scenarioOrder = ['light-downshift', 'kickdown', 'coast-downshifts', 'wot-upshifts', 'idle-rev-lift'];
const clipLink = (c) => `[${c.impl}](${c.file})`;

let md = `# Powertrain audio review

Generated by \`scripts/audio-review/report.mjs\` from \`render.mjs\` (before/after renders and roster loudness in
Chromium ${roster.chromium} through \`OfflineAudioContext\`) and \`app-check.mjs\` (the production build driven in
Chromium with its real audio output tapped). **Before** is the voice at \`${clips.base.slice(0, 7)}\` (main before
this change); **after** is this branch, rendered through its AudioWorklet, loudness trim and master bus. Both are
fed the same simulator frames: scripted drives through \`VehicleSimulator\` at Live Drive's pedal rate, 60 frames/s.
Loudness is ITU-R BS.1770 / EBU R128 (ffmpeg \`ebur128\` for clips, the in-repo meter for the roster).

## Before/after clips (level-matched)

Each clip is normalized to ${clips.clipLufs} LUFS integrated, so the comparison is about character, not volume
(raw loudness is listed). MP3, 128 kbit/s.

| Car | Scenario | Clips | Raw loudness before → after (LUFS) | Shifts in the clip |
|---|---|---|---|---|
`;
for (const car of cars) {
  for (const id of scenarioOrder) {
    const b = byKey.get(`${car}|${id}|before`);
    const a = byKey.get(`${car}|${id}|after`);
    const shifts = a.shifts.map((s) => `${s.from}→${s.to} @ ${s.t.toFixed(2)} s (${Math.round(s.throttle * 100)} %)`).join(', ') || '—';
    md += `| ${carName[car] ?? car} | ${a.title} | ${clipLink(b)} · ${clipLink(a)} | ${f1(b.rawLufs)} → ${f1(a.rawLufs)} | ${shifts} |\n`;
  }
}

md += `
## Shift character, measured

Same renders, raw levels. *Kickdown − light*: loudness of the 0.8 s after a full-throttle kickdown starts minus the
0.8 s after a light-pedal downshift starts. *Upshift dip / recovery*: the loaded 1→2 upshift's dip below the
post-shift level and the time from the start of the shift until the sound is back within 2 dB of it (5 ms windows).
*Coast blip*: largest rise above the pre-shift level during a coasting downshift (20 ms windows). *Kickdown
brighter*: how much more of the kickdown's loudness sits in 1–4 kHz than the light downshift's. *Pitch coupling*:
during the full-throttle pull in 1st gear, how the spectrum's 95 % rolloff scales with engine speed between half and
nine-tenths of the gear's top rpm — 1.0 means the whole timbre moves with the pitch like an instrument playing a glide
(the old flute-like downshifts); lower means harmonics move under fixed exhaust resonances, as in a real exhaust.

| Car | Voice | Light-pedal downshift | Kickdown | Kickdown − light (LU) | Kickdown brighter (dB) | Pitch coupling | 1→2 upshift (sim) | Dip (dB) | Recovered (ms) | Coast blip (dB) |
|---|---|---|---|---|---|---|---|---|---|---|
`;
for (const r of shiftRows) md += `| ${carName[r.car] ?? r.car} | ${r.impl} | ${r.lightShift} | ${r.kickShift} | ${f1(r.kickMinusLight)} | ${f1(r.kickBrighterDb)} | ${r.coupling.index.toFixed(2)} (${r.coupling.rpm.join('→')} rpm: ${r.coupling.rolloffHz.join('→')} Hz) | ${r.upDurationMs} ms | ${f1(r.dipDb)} | ${r.recoveredMs} | ${f1(r.coastOvershootDb)} |\n`;

md += `
## Full-roster loudness at comparable load

Reference load: a 3 s full-throttle sweep from 40 % to 92 % of the red line at full boost (electric: full power from
25 % to 85 % of top motor speed). The dynamics columns are relative to that reference: idle; steady cruise at 40 % of
the red line and 25 % pedal; lift-off from full load at 65 % of the red line (measured 0.3–2 s after the lift).
Electric cars: cruise is 35 % motor speed at light power, lift-off is coasting at 50 % (regeneration whine); they are
silent at rest.

| | Before | After |
|---|---|---|
| Reference loudness, min … max (LUFS) | ${f1(before.min)} … ${f1(before.max)} | ${f1(after.min)} … ${f1(after.max)} |
| Spread across ${roster.rows.length} voices (LU) | ${before.spread.toFixed(2)} | ${after.spread.toFixed(2)} |
| Standard deviation (LU) | ${before.sd.toFixed(2)} | ${after.sd.toFixed(2)} |
| Median (LUFS) | ${f1(before.median)} | ${f1(after.median)} |
| Highest sample peak (dBFS) | ${f1(before.maxPeak)} | ${f1(after.maxPeak)} |
| Combustion cars, median idle / cruise / lift-off (LU) | ${f1(before.idle)} / ${f1(before.cruise)} / ${f1(before.lift)} | ${f1(after.idle)} / ${f1(after.cruise)} / ${f1(after.lift)} |

<details><summary>All ${roster.rows.length} voices</summary>

| Car | Before (LUFS) | After (LUFS) | After: idle / cruise / lift-off (LU) |
|---|---|---|---|
`;
for (const r of roster.rows) md += `| ${r.name} | ${f1(r.before.lufs)} | ${f1(r.after.lufs)} | ${r.after.idleLu === null ? 'silent' : f1(r.after.idleLu)} / ${f1(r.after.cruiseLu)} / ${f1(r.after.liftOffLu)} |\n`;
md += `
</details>

## In-app check (production build)

\`vite preview\` in Chromium ${app.chromium}, 1180×820, sound switched on with the Powertrain sound button, the
app's AudioContext output recorded. ${app.audioPath.worklets} AudioWorklet voices were created and
${app.audioPath.mainThreadFallbackVoices} fell back to the main thread; page errors: ${app.pageErrors.length}.

| View | Phase | Loudness (LUFS) | True peak (dBFS) |
|---|---|---|---|
`;
const phases = [['idle', 'Idle'], ['fullThrottle', 'Full throttle from rest (W held 5 s)'], ['liftOff', 'Lift-off and coast'], ['lightPedal', 'Light pedal (40 %)'], ['kickdown', 'Pedal to the floor (kickdown)']];
for (const [car, d] of Object.entries(app.drive)) {
  for (const [k, label] of phases) md += `| Live Drive · ${car === 'lexus' ? 'Lexus IS 200t' : 'Škoda Superb 280'} | ${label} | ${f1(d[k].lufs)} | ${f1(d[k].truePeakDb)} |\n`;
}
for (const [car, d] of Object.entries(app.tests)) md += `| Tests · ${car === 'lexus' ? 'Lexus IS 200t' : 'Škoda Superb 280'} | Run test (4× playback), whole run | ${f1(d.lufs)} | ${f1(d.truePeakDb)} |\n`;
md += `| Drag Race · ${app.drag.lanes.join(' vs ')} | Whole race, both lanes | ${f1(app.drag.lufs)} (left ${f1(app.drag.leftLufs)}, right ${f1(app.drag.rightLufs)}) | ${f1(app.drag.truePeakDb)} |\n`;
md += `
## Reproduce

\`\`\`bash
npm run build
node scripts/audio-review/render.mjs
node scripts/audio-review/app-check.mjs
node scripts/audio-review/report.mjs
\`\`\`

Needs Playwright with Chromium and ffmpeg (with \`ebur128\` and \`libmp3lame\`); neither is a project dependency.
`;
writeFileSync(join(docs, 'README.md'), md);
console.log(`wrote ${join(docs, 'README.md')}`);
console.log(JSON.stringify(shiftRows, null, 1));
