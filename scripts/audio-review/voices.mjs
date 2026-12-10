#!/usr/bin/env node
/**
 * Rev-range voice review: the working tree's voices against a base commit's, from identical simulator frames, through
 * the app's AudioWorklet voice, loudness trim and master bus (ambience, true-peak limiter) in Chromium.
 *
 *   node scripts/audio-review/voices.mjs [--base <commit>] [--out <dir>] [--docs <dir>]
 *
 * Needs Playwright with Chromium (not a project dependency) and ffmpeg with the ebur128 filter and libmp3lame.
 * Scenarios (src/audio/scenarios.ts, VOICE_SCENARIO_IDS): idle, low-rpm cruise in 3rd, light and heavy roll-ons in
 * 3rd from the same rpm, a full pull in 2nd with an upshift at the red line and the lift-off after it.
 *
 * Before = `src/audio` at --base (default: the merge base with origin/main, which is the branch point only while the
 * work is unmerged; after a merge it is the checkout itself, so pass --base to compare against a known commit).
 * After = this checkout's `src/audio`. Both run on this checkout's data and physics. The identities are printed and
 * written into measurements.md and voices.json: the last commit to change `src/` (or "working tree" when `src/` has
 * uncommitted changes), and whether the data and physics still match the before commit's.
 *
 * Writes to --docs (default <out>/docs, a scratch folder; pass docs/audio-review/rev-range to update the review):
 *   clips/<car>-<scenario>-<before|after>.mp3   final output, level-matched to -20 LUFS integrated (targets)
 *   spectra/<car>-<scenario>.jpg                 before/after spectrograms with the engine-speed trace
 *   measurements.md                              generated tables (levels, orders, band shares, clicks, identity)
 * and the raw renders and voices.json to --out (default scripts/audio-review/out/voices).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const git = (...a) => execFileSync('git', a, { cwd: root }).toString().trim();
/** `git diff --quiet`: true when the paths match between `rev` and the working tree. */
const same = (rev, ...paths) => spawnSync('git', ['diff', '--quiet', rev, '--', ...paths], { cwd: root }).status === 0;
const base = git('rev-parse', args.base ?? git('merge-base', 'HEAD', 'origin/main'));
const baseShort = git('rev-parse', '--short', base);
const out = resolve(args.out ?? join(here, 'out/voices'));
const docs = resolve(args.docs ?? join(out, 'docs'));
/** Code identities: the after is this checkout's src/ (its last commit, or the working tree when src/ has changes). */
const after = {
  srcCommit: git('log', '-1', '--format=%h', 'HEAD', '--', 'src'),
  head: git('rev-parse', '--short', 'HEAD'),
  srcModified: git('status', '--porcelain', '--', 'src') !== '',
};
const sameAudio = same(base, 'src/audio');
const sameOther = same(base, 'src', ':(exclude)src/audio');
const afterLabel = after.srcModified ? `the working tree (\`src/\` modified since \`${after.srcCommit}\`)` : `\`${after.srcCommit}\``;
console.log(`before: src/audio at ${baseShort}; after: src/audio at ${after.srcModified ? `working tree (src/ modified since ${after.srcCommit})` : after.srcCommit} (HEAD ${after.head}); data and physics ${sameOther ? 'identical to' : 'differ from'} ${baseShort}`);
if (sameAudio) console.warn(`warning: src/audio is identical at ${baseShort} and in this checkout, so before and after are the same voice; pass --base <commit> for a comparison`);
const CLIP_LUFS = -20;

const LFA = '2012-lexus-lfa-us-coupe-rwd-6amt';
const HURACAN = '2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct';
const TTRS = '2018-audi-tt-rs-coupe-us-coupe-awd-7dct';
const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';
const ALL = ['idle', 'low-cruise', 'rollon-light', 'rollon-heavy', 'full-pull'];
const NAMES = { [LFA]: 'lfa', [HURACAN]: 'huracan-performante', [TTRS]: 'tt-rs', [LEXUS]: 'is200t', [SKODA]: 'superb' };
const short = (id) => NAMES[id] ?? id.split('-').slice(1, 5).join('-');

/** Order bands for the full pull (rpm), up to the red line. */
const pullBands = (red) => [[0.45 * red, 0.66 * red], [0.66 * red, 0.83 * red], [0.83 * red, red + 300]].map(([a, b]) => [Math.round(a), Math.round(b)]);
/** What to render and measure. `clips`: level-matched MP3s; `picture`: spectrograms of those scenarios. */
const JOBS = [
  { car: LFA, role: 'target', red: 9000, scenarios: ALL, clips: true, picture: { 'rollon-heavy': 2000, 'full-pull': 3000 } },
  { car: HURACAN, role: 'target', red: 8500, scenarios: ALL, clips: true, picture: { 'rollon-heavy': 2000, 'full-pull': 3000 } },
  { car: TTRS, role: 'target', red: 7000, scenarios: ALL, clips: true, picture: { 'rollon-heavy': 2000, 'rollon-light': 2000, 'full-pull': 3000 }, share: { from: 550, to: 850, rpm: [1900, 2800] } },
  { car: LEXUS, role: 'regression', red: 6200, scenarios: ALL },
  { car: SKODA, role: 'regression', red: 6500, scenarios: ALL },
  // Related voices: same engine family or the same code paths (NA V10 / flat-6 / I4 with strong induction, I5 turbo).
  { car: '2022-audi-rs-3-us-sedan-awd-7dct', role: 'related', scenarios: ['rollon-heavy', 'full-pull'] },
  { car: '2005-porsche-carrera-gt-de-convertible-rwd-6mt', role: 'related', scenarios: ['rollon-heavy', 'full-pull'] },
  { car: '2022-porsche-911-gt3-gt3-pdk-us-coupe-rwd-7dct', role: 'related', scenarios: ['rollon-heavy', 'full-pull'] },
  { car: '2000-honda-s2000-us-conv-rwd-6mt', role: 'related', scenarios: ['rollon-heavy', 'full-pull'] },
  { car: '1994-mclaren-f1-uk-coupe-rwd-6mt', role: 'related', scenarios: ['full-pull'] },
];

// 1. The base commit's audio code (voice, synthesizers, voicings, trims), pointed at the working tree's data and physics.
const legacy = join(here, 'legacy-base/audio');
mkdirSync(join(legacy, 'dsp'), { recursive: true });
const SKIP = /__tests__|PowertrainAudio\.tsx$|scenarios\.ts$|calibrationRuns\.ts$/;
for (const file of execFileSync('git', ['ls-tree', '-r', '--name-only', base, 'src/audio'], { cwd: root }).toString().trim().split('\n')) {
  if (SKIP.test(file)) continue;
  const source = execFileSync('git', ['show', `${base}:${file}`], { cwd: root }).toString();
  writeFileSync(join(legacy, file.replace(/^src\/audio\//, '')), source.replace(/'\.\.\/(data|physics|assist|tuning|components|state)\//g, "'../../../../src/$1/"));
}

// 2. Vite dev server and Chromium.
const { createServer } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await createServer({ root, logLevel: 'error', server: { port: 5198, strictPort: true, hmr: false } });
await server.listen();
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const chromiumVersion = browser.version();
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (e) => { pageErrors.push(e.message); console.error('page error:', e.message); });
await page.goto('http://localhost:5198/scripts/audio-review/voices.html');
await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 180_000 });

function loudness(file) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr.toString();
  const summary = log.slice(log.lastIndexOf('Summary:'));
  return { lufs: Number(summary.match(/I:\s+(-?[\d.]+|-inf) LUFS/)[1]), truePeakDb: Number(summary.match(/Peak:\s+(-?[\d.]+|-inf) dBFS/)[1]) };
}
function readWav(file) {
  const b = readFileSync(file);
  const n = (b.length - 44) / 4;
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = b.readInt16LE(44 + i * 4) / 32768; r[i] = b.readInt16LE(46 + i * 4) / 32768; }
  return { l, r, rate: b.readUInt32LE(24) };
}
/** Clicks: a sample jump over 12× the RMS slope of the surrounding ±10 ms (and over −26 dBFS); as app-check.mjs. */
function clicks(x, rate) {
  const w = Math.round(0.01 * rate);
  const d = new Float32Array(x.length - 1);
  for (let i = 1; i < x.length; i++) d[i - 1] = x[i] - x[i - 1];
  let sum = 0, count = 0, found = 0;
  for (let i = 0; i < Math.min(d.length, 2 * w); i++) { sum += d[i] * d[i]; count++; }
  for (let i = 0; i < d.length; i++) {
    if (i + w < d.length) { sum += d[i + w] * d[i + w]; count++; }
    if (i - w - 1 >= 0) { sum -= d[i - w - 1] * d[i - w - 1]; count--; }
    const rms = Math.sqrt(Math.max(0, sum - d[i] * d[i]) / Math.max(1, count - 1));
    if (Math.abs(d[i]) > Math.max(0.05, 12 * rms)) { found++; i += w; }
  }
  return found;
}
/** Dropouts: ≥ 10 ms of digital silence with audible audio (> −50 dBFS RMS) in the 50 ms either side; as app-check.mjs. */
function dropouts(x, rate) {
  const rms = (s, e) => { let q = 0; for (let i = Math.max(0, s); i < Math.min(x.length, e); i++) q += x[i] * x[i]; return Math.sqrt(q / Math.max(1, e - s)); };
  let found = 0, run = 0;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < 1e-4) run++;
    else {
      if (run >= 0.01 * rate && rms(i - run - 0.05 * rate, i - run) > 0.003 && rms(i, i + 0.05 * rate) > 0.003) found++;
      run = 0;
    }
  }
  return found;
}
/** Samples at or above full scale (clipping) in the final output. */
const clipped = (x) => x.reduce((n, v) => n + (Math.abs(v) >= 0.999 ? 1 : 0), 0);

const results = [];
try {
  mkdirSync(join(out, 'raw'), { recursive: true });
  mkdirSync(join(docs, 'clips'), { recursive: true });
  mkdirSync(join(docs, 'spectra'), { recursive: true });
  for (const job of JOBS) {
    for (const id of job.scenarios) {
      const opts = {
        bands: job.red && id === 'full-pull' ? pullBands(job.red) : undefined,
        share: job.share && id.startsWith('rollon') ? job.share : undefined,
        picture: !!job.picture?.[id],
        fmax: job.picture?.[id],
      };
      const r = await page.evaluate(([c, s, o]) => window.review.compare(c, s, o), [job.car, id, opts]);
      const name = `${short(job.car)}-${id}`;
      const row = { car: job.car, role: job.role, scenario: id, title: r.title, durationS: +r.durationS.toFixed(2), rpm: r.rpm, shifts: r.shifts, maxSampleDifference: r.maxSampleDifference };
      for (const impl of ['before', 'after']) {
        const wav = join(out, 'raw', `${name}-${impl}.wav`);
        writeFileSync(wav, Buffer.from(r[impl].wav, 'base64'));
        const measured = loudness(wav);
        const pcm = readWav(wav);
        const res = {
          preLimiterLufs: r[impl].preLimiterLufs, outputTruePeakDb: r[impl].outputTruePeakDb, outputLufs: measured.lufs,
          clicks: clicks(pcm.l, pcm.rate) + clicks(pcm.r, pcm.rate), dropouts: dropouts(pcm.l, pcm.rate), clippedSamples: clipped(pcm.l) + clipped(pcm.r),
          ...(r[impl].orderBands ? { orderBands: r[impl].orderBands } : {}),
          ...(r[impl].bandShareDb !== undefined ? { bandShareDb: r[impl].bandShareDb } : {}),
        };
        if (job.clips) {
          const gain = CLIP_LUFS - measured.lufs;
          const mp3 = join(docs, 'clips', `${name}-${impl}.mp3`);
          execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-af', `volume=${gain.toFixed(2)}dB`, '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '128k', mp3]);
          res.clip = `clips/${name}-${impl}.mp3`;
          res.clipGainDb = +gain.toFixed(2);
          res.clipMeasured = loudness(mp3);
        }
        row[impl] = res;
      }
      if (r.image) {
        writeFileSync(join(docs, 'spectra', `${name}.jpg`), Buffer.from(r.image.split(',')[1], 'base64'));
        row.spectrogram = `spectra/${name}.jpg`;
      }
      results.push(row);
      console.log(`${name}: ${row.before.preLimiterLufs} → ${row.after.preLimiterLufs} LUFS pre-limiter, TP ${row.after.outputTruePeakDb} dBTP, clicks ${row.before.clicks}/${row.after.clicks}, max |Δ| ${r.maxSampleDifference.toExponential(2)}`);
    }
  }
} finally {
  await browser.close();
  await server.close();
}
writeFileSync(join(out, 'voices.json'), JSON.stringify({ base, baseShort, after, sameAudio, dataAndPhysicsMatchBase: sameOther, chromium: chromiumVersion, pageErrors, results }, null, 1));

// 3. Generated measurement tables.
const f1 = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? '—' : Number(x).toFixed(1));
const label = { idle: 'Idle', 'low-cruise': 'Low-rpm cruise', 'rollon-light': 'Light roll-on', 'rollon-heavy': 'Heavy roll-on', 'full-pull': 'Full pull, upshift, lift-off' };
const lines = [
  '# Rev-range voice review: measurements',
  '',
  `Generated by \`scripts/audio-review/voices.mjs\`. Before: \`src/audio\` at \`${baseShort}\`. After: \`src/audio\` at ${afterLabel}.`,
  sameOther
    ? `Both run on the after's data and physics, which match \`${baseShort}\`'s, so the before is that commit's sound as it shipped.`
    : `Both run on the after's data and physics, which differ from \`${baseShort}\`'s, so the before is that commit's audio code only.`,
  `Final output rendered in Chromium through the app's AudioWorklet voice, loudness trim and master bus. Page errors: ${pageErrors.length}.`,
  '',
  '## Levels, clips and artefacts',
  '',
  '*Pre-limiter*: integrated loudness of the voice mix (where the −20 LUFS target applies). *TP*: final-output true peak.',
  '*Clicks*: sample jumps over 12× the local slope (both channels). *Dropouts*: ≥ 10 ms of digital silence inside audible',
  'audio. *Clipped*: samples at full scale. *Identical*: the before and after renders are sample-for-sample the same.',
  '',
  '| Car | Role | Scenario | rpm | Pre-limiter before → after (LUFS) | TP after (dBTP) | Clicks b/a | Dropouts b/a | Clipped b/a | Identical | Clips |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
];
for (const r of results) {
  const clip = r.after.clip ? `[before](${r.before.clip}) · [after](${r.after.clip})` : '—';
  lines.push(`| ${short(r.car)} | ${r.role} | ${label[r.scenario]} | ${r.rpm[0]}–${r.rpm[1]} | ${f1(r.before.preLimiterLufs)} → ${f1(r.after.preLimiterLufs)} | ${f1(r.after.outputTruePeakDb)} | ${r.before.clicks}/${r.after.clicks} | ${r.before.dropouts}/${r.after.dropouts} | ${r.before.clippedSamples}/${r.after.clippedSamples} | ${r.maxSampleDifference === 0 ? 'yes' : 'no'} | ${clip} |`);
}
lines.push('', '## Full pull: half orders and the between-order floor by rpm band', '',
  'Full throttle only. Each value is the level re the strongest half order in each analysis frame (8192-point FFT, mono),',
  'averaged over the frames in the band; *floor* is the median level between the half orders (lower = more tonal).', '',
  '| Car | rpm band | Version | Floor (dB) | 1 | 1.5 | 2 | 2.5 | 3 | 3.5 | 4 | 5 | 7.5 |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of results.filter((x) => x.after.orderBands)) {
  for (let k = 0; k < r.after.orderBands.length; k++) {
    for (const impl of ['before', 'after']) {
      const b = r[impl].orderBands[k];
      const o = (x) => f1(b.orders[x]);
      lines.push(`| ${short(r.car)} | ${b.band[0]}–${b.band[1]} | ${impl} | ${f1(b.floorDb)} | ${o(1)} | ${o(1.5)} | ${o(2)} | ${o(2.5)} | ${o(3)} | ${o(3.5)} | ${o(4)} | ${o(5)} | ${o(7.5)} |`);
    }
  }
}
const shares = results.filter((x) => x.after.bandShareDb !== undefined);
if (shares.length) {
  lines.push('', '## Low-rpm roll-ons: share of the flap resonance band', '',
    'Share of the 60 Hz–8 kHz energy in 550–850 Hz while the engine passes 1,900–2,800 rpm in 3rd (dB).', '',
    '| Car | Scenario | Before | After |', '|---|---|---|---|');
  for (const r of shares) lines.push(`| ${short(r.car)} | ${label[r.scenario]} | ${f1(r.before.bandShareDb)} | ${f1(r.after.bandShareDb)} |`);
}
const pics = results.filter((x) => x.spectrogram);
lines.push('', '## Spectrograms', '');
for (const r of pics) lines.push(`### ${short(r.car)}: ${label[r.scenario]}`, '', `![${short(r.car)} ${label[r.scenario]}, before and after](${r.spectrogram})`, '');
writeFileSync(join(docs, 'measurements.md'), `${lines.join('\n').trimEnd()}\n`);
console.log(`wrote ${join(docs, 'measurements.md')}`);
