#!/usr/bin/env node
/**
 * Powertrain audio review: before/after clips and full-roster loudness.
 *
 *   node scripts/audio-review/render.mjs [--base <commit>] [--only clips|roster] [--out <dir>]
 *
 * Needs Playwright with Chromium (not a project dependency) and ffmpeg with
 * the ebur128 filter and libmp3lame. Writes to scripts/audio-review/out/:
 *   clips/<car>-<scenario>-<before|after>.mp3   level-matched to -20 LUFS integrated
 *   clips.json                                  measured loudness, applied gain, shifts per clip
 *   roster.json                                 reference-load loudness of every playable voice, before and after
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = resolve(args.out ?? join(here, 'out'));
const only = args.only ?? 'all';
const base = args.base ?? execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], { cwd: root }).toString().trim();
const CLIP_LUFS = -20;
const OWNER_CARS = ['lexus-is200t-2016-tw', 'skoda-superb-combi-lk-280'];
const SCENARIOS = ['light-downshift', 'kickdown', 'coast-downshifts', 'wot-upshifts', 'idle-rev-lift'];

// 1. The pre-rebuild voice, straight from the base commit.
const legacy = join(here, 'legacy');
mkdirSync(legacy, { recursive: true });
for (const file of ['voice.ts', 'profile.ts']) {
  const source = execFileSync('git', ['show', `${base}:src/audio/${file}`], { cwd: root }).toString();
  writeFileSync(join(legacy, file), source.replaceAll("'../data/", "'../../../src/data/"));
}

// 2. Vite dev server for the harness page.
const { createServer } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await createServer({ root, logLevel: 'error', server: { port: 5199, strictPort: true } });
await server.listen();
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto('http://localhost:5199/scripts/audio-review/index.html');
await page.waitForFunction(() => document.body.dataset.ready === 'true', null, { timeout: 120_000 });

function loudness(file) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr.toString();
  const summary = log.slice(log.lastIndexOf('Summary:'));
  return {
    lufs: Number(summary.match(/I:\s+(-?[\d.]+|-inf) LUFS/)[1]),
    truePeakDb: Number(summary.match(/Peak:\s+(-?[\d.]+|-inf) dBFS/)[1]),
  };
}

try {
  if (only === 'all' || only === 'clips') {
    const raw = join(out, 'raw');
    const clips = join(out, 'clips');
    mkdirSync(raw, { recursive: true });
    mkdirSync(clips, { recursive: true });
    const report = [];
    for (const car of OWNER_CARS) {
      for (const id of SCENARIOS) {
        for (const impl of ['old', 'new']) {
          const r = await page.evaluate(([c, s, i]) => window.review.clip(c, s, i), [car, id, impl]);
          const label = impl === 'old' ? 'before' : 'after';
          const name = `${car.split('-')[0]}-${id}-${label}`;
          const wav = join(raw, `${name}.wav`);
          writeFileSync(wav, Buffer.from(r.wav, 'base64'));
          const measured = loudness(wav);
          const gain = CLIP_LUFS - measured.lufs;
          const mp3 = join(clips, `${name}.mp3`);
          execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-af', `volume=${gain.toFixed(2)}dB`, '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '128k', mp3]);
          execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-af', `volume=${gain.toFixed(2)}dB`, join(raw, `${name}.matched.wav`)]);
          const matched = loudness(mp3);
          report.push({ car, scenario: id, title: r.title, impl: label, rawLufs: measured.lufs, rawTruePeakDb: measured.truePeakDb, gainDb: +gain.toFixed(2), matchedLufs: matched.lufs, matchedTruePeakDb: matched.truePeakDb, shifts: r.shifts, rpm: r.rpm, file: `clips/${name}.mp3` });
          console.log(`${name}: ${measured.lufs} LUFS raw → ${matched.lufs} LUFS (TP ${matched.truePeakDb} dBFS)`);
        }
      }
    }
    writeFileSync(join(out, 'clips.json'), JSON.stringify({ base, clipLufs: CLIP_LUFS, clips: report }, null, 1));
  }

  if (only === 'all' || only === 'roster') {
    const cars = await page.evaluate(() => window.review.cars());
    const rows = [];
    for (const car of cars) {
      for (const virtual of car.virtual ? [false, true] : [false]) {
        const row = { id: car.id + (virtual ? '#virtual' : ''), name: car.name + (virtual ? ' (N e-Shift sound)' : ''), electric: car.electric && !virtual };
        for (const impl of ['old', 'new']) {
          const r = await page.evaluate(([c, i, v]) => window.review.reference(c, i, v), [car.id, impl, virtual]);
          const rel = (x) => (Number.isFinite(x) ? +(x - r.lufs).toFixed(1) : null);
          row[impl === 'old' ? 'before' : 'after'] = { lufs: +r.lufs.toFixed(2), peakDb: +r.peakDb.toFixed(2), idleLu: rel(r.idle), cruiseLu: rel(r.cruise), liftOffLu: rel(r.liftOff) };
        }
        rows.push(row);
        console.log(`${row.name}: before ${row.before.lufs} LUFS, after ${row.after.lufs} LUFS`);
      }
    }
    writeFileSync(join(out, 'roster.json'), JSON.stringify({ base, chromium: browser.version(), rows }, null, 1));
  }
} finally {
  await browser.close();
  await server.close();
}
