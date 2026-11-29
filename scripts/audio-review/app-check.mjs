#!/usr/bin/env node
/**
 * In-app listening check on the production build: Live Drive (both owner cars:
 * idle, full throttle through the gears, lift-off, light pedal, kickdown),
 * Tests (a 4× playback run) and the two-car Drag Race (Lexus vs Škoda), with
 * the real AudioContext output tapped and measured (BS.1770 via ffmpeg).
 *
 *   npm run build && node scripts/audio-review/app-check.mjs [--out <dir>]
 *
 * Needs Playwright with Chromium and ffmpeg. Writes app/*.wav and app-check.json.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = resolve(args.out ?? join(here, 'out'));
mkdirSync(join(out, 'app'), { recursive: true });

const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port: 4199, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

// Tap the app's AudioContext output and count AudioWorklet voices.
await page.addInitScript(() => {
  const tapState = { chunks: [[], []], recording: false, worklets: 0, scriptVoices: 0, sampleRate: 0, marks: [], frames: 0 };
  window.__tap = tapState;
  const Base = window.AudioContext;
  window.AudioContext = class extends Base {
    constructor(...a) {
      super(...a);
      const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get.call(this);
      const tap = this.createGain();
      tap.connect(real);
      const rec = this.createScriptProcessor(4096, 2, 2);
      rec.onaudioprocess = (e) => {
        if (!tapState.recording) return;
        tapState.chunks[0].push(new Float32Array(e.inputBuffer.getChannelData(0)));
        tapState.chunks[1].push(new Float32Array(e.inputBuffer.getChannelData(1)));
        tapState.frames += e.inputBuffer.length;
      };
      tap.connect(rec);
      rec.connect(real);
      Object.defineProperty(this, 'destination', { get: () => tap });
      tapState.sampleRate = this.sampleRate;
      // Count only voices created after the tap (the main-thread fallback path).
      const make = this.createScriptProcessor.bind(this);
      this.createScriptProcessor = (...b) => {
        tapState.scriptVoices++;
        return make(...b);
      };
    }
  };
  const W = window.AudioWorkletNode;
  if (W) window.AudioWorkletNode = class extends W {
    constructor(...a) {
      super(...a);
      tapState.worklets++;
    }
  };
});

const sleep = (ms) => page.waitForTimeout(ms);
const start = () => page.evaluate(() => { const t = window.__tap; t.chunks = [[], []]; t.frames = 0; t.marks = []; t.recording = true; });
const mark = (label) => page.evaluate((l) => { const t = window.__tap; t.marks.push({ label: l, t: t.frames / t.sampleRate, gear: document.querySelector('.readout__gear')?.textContent ?? null }); }, label);
async function stop(name) {
  const r = await page.evaluate(() => {
    const t = window.__tap;
    t.recording = false;
    const n = t.chunks[0].reduce((a, c) => a + c.length, 0);
    const bytes = new Uint8Array(44 + n * 4);
    const view = new DataView(bytes.buffer);
    const text = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
    text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVE'); text(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, t.sampleRate, true);
    view.setUint32(28, t.sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
    let o = 44;
    for (let c = 0; c < t.chunks[0].length; c++) {
      const l = t.chunks[0][c];
      const r = t.chunks[1][c];
      for (let i = 0; i < l.length; i++) {
        view.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767))), true);
        view.setInt16(o + 2, Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767))), true);
        o += 4;
      }
    }
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { wav: btoa(s), marks: t.marks, seconds: n / t.sampleRate, worklets: t.worklets, scriptVoices: t.scriptVoices };
  });
  const file = join(out, 'app', `${name}.wav`);
  writeFileSync(file, Buffer.from(r.wav, 'base64'));
  return { file, marks: r.marks, seconds: r.seconds, worklets: r.worklets, scriptVoices: r.scriptVoices };
}

/** BS.1770 integrated loudness and true peak of a segment (per channel too), via ffmpeg. */
function measure(file, from, to) {
  const run = (filter) => {
    const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(Math.max(0.5, to - from)), '-i', file, '-af', filter, '-f', 'null', '-']).stderr.toString();
    const summary = log.slice(log.lastIndexOf('Summary:'));
    const num = (re) => { const m = summary.match(re); return m ? Number(m[1]) : null; };
    return { lufs: num(/I:\s+(-?[\d.]+|-inf) LUFS/), truePeakDb: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
  };
  const both = run('ebur128=peak=true');
  const left = run('pan=mono|c0=c0,ebur128=peak=true');
  const right = run('pan=mono|c0=c1,ebur128=peak=true');
  return { ...both, leftLufs: left.lufs, rightLufs: right.lufs };
}

const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true }).or(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true })).first().click();
const soundOn = async () => {
  const b = page.getByRole('button', { name: 'Powertrain sound' }).first();
  if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click();
  await sleep(600);
};
const pickCar = (name) => page.getByRole('radio', { name: new RegExp(name) }).first().click();

const report = { build: 'vite preview (production build)', chromium: browser.version(), drive: {}, tests: {}, drag: {} };
try {
  await page.goto('http://localhost:4199/#/drive');
  await page.waitForSelector('.drive');
  await soundOn();

  for (const [car, label] of [['Lexus', 'lexus'], ['Superb', 'skoda']]) {
    await pickCar(car);
    await sleep(800);
    const throttle = page.getByRole('slider', { name: /accelerator|throttle/i }).first();
    await start();
    await mark('idle');
    await sleep(2000);
    await mark('full throttle');
    await page.keyboard.down('w');
    await sleep(5000);
    await page.keyboard.up('w');
    await mark('lift-off');
    await sleep(2500);
    await mark('light pedal 40 %');
    await throttle.focus();
    for (let i = 0; i < 4; i++) await throttle.press('ArrowUp');
    await sleep(3000);
    await mark('kickdown (pedal to the floor)');
    await throttle.press('End');
    await sleep(3000);
    await throttle.press('Home');
    await mark('end');
    await sleep(300);
    const rec = await stop(`drive-${label}`);
    const m = rec.marks;
    const seg = (a, b) => measure(rec.file, m[a].t, m[b].t);
    report.drive[label] = {
      file: rec.file, marks: m,
      idle: seg(0, 1), fullThrottle: seg(1, 2), liftOff: measure(rec.file, m[2].t + 0.4, m[3].t), lightPedal: seg(3, 4), kickdown: seg(4, 5),
    };
    await page.keyboard.press('r');
    await sleep(500);
  }

  // Tests (playback at 4×): one run per owner car.
  await nav('Tests');
  await page.waitForSelector('.tests');
  await soundOn();
  for (const [car, label] of [['Lexus', 'lexus'], ['Superb', 'skoda']]) {
    await pickCar(car);
    await sleep(500);
    await start();
    await page.getByRole('button', { name: 'Run test' }).click();
    await page.getByRole('button', { name: 'Run test' }).waitFor({ timeout: 60_000 });
    await sleep(300);
    const rec = await stop(`tests-${label}`);
    report.tests[label] = { file: rec.file, seconds: rec.seconds, ...measure(rec.file, 0, rec.seconds) };
  }

  // Two-car Drag Race (default matchup: the owner's cars; Lane A panned left, Lane B right).
  await nav('Drag');
  await page.waitForSelector('.drag');
  await soundOn();
  await start();
  await page.getByRole('button', { name: /Start race|Race again/ }).click();
  await page.getByRole('button', { name: 'Race again' }).waitFor({ timeout: 90_000 });
  await sleep(300);
  const rec = await stop('drag-race');
  report.drag = { file: rec.file, seconds: rec.seconds, ...measure(rec.file, 0, rec.seconds), lanes: await page.locator('.lane-car__name').allTextContents() };
  report.audioPath = { worklets: rec.worklets, mainThreadFallbackVoices: rec.scriptVoices };
} finally {
  report.pageErrors = errors;
  writeFileSync(join(out, 'app-check.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, (k, v) => (k === 'marks' || k === 'file' ? undefined : v), 1));
  await browser.close();
  await server.close();
}
