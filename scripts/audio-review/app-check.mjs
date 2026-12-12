#!/usr/bin/env node
/**
 * In-app audio check on the production build, with the app's real AudioContext
 * output tapped (Chromium, headless, so no human listening):
 *   Live Drive, Lexus IS 200t and Škoda Superb 280: idle, full throttle, lift-off, light pedal,
 *     kickdown, Manual paddle downshifts (accepted, refused during a shift, refused for over-rev);
 *     mute and unmute, Reset, a car change and a route change while driving, a hidden-tab round trip
 *   Live Drive, Honda Civic CVT (smooth, step program, paddle steps), Porsche Taycan (rear two-speed),
 *     Hyundai Ioniq 5 N (N e-Shift on, N Grin Boost suspending it, e-Shift off)
 *   Tests (4× playback) for both owner cars, the two-lane Drag Race at 1×
 *   AudioWorklet initialisation failure (addModule rejected): the main-thread fallback
 * Every capture is measured per phase: BS.1770 loudness and true peak (ffmpeg), clicks (sample jumps far
 * above the local slope) and dropouts (≥ 10 ms of digital silence between audible audio).
 *
 *   npm run build && node scripts/audio-review/app-check.mjs [--out <dir>] [--only fallback|rev-range|drag] [--dist <dir>]
 *
 * `--only rev-range`: Live Drive with the Lexus LFA, Lamborghini Huracán Performante and Audi TT RS only (idle, a 35 %
 * pedal held with a pointer, full throttle through the gears, lift-off, then Manual 3rd: a 35 % roll-on and a
 * full-throttle roll-on, each from the same start rpm), written to app-check-rev-range.json.
 * `--only drag`: Drag Race sound past the finish line (a dead heat of one car with itself, then a fast car against a
 * slow one): the race before the line, the run-out after it (lift, gentle braking, distance) and the end fade, with
 * the left and right channels measured apart (lane A is panned left, lane B right); written to app-check-drag.json.
 * `--only neutral`: Live Drive in N (Lexus IS 200t, Škoda Superb 280, Lexus LFA): blips and held revs at a standstill,
 * the limiter, then N while driving (coasting, revving) and back to drive; written to app-check-neutral.json.
 * `--dist <dir>`: serve another production build (e.g. one made from main in a worktree) for a before/after check.
 *
 * Every phase also reports what was actually driven in it, read from the app 20 times a second: the applied
 * accelerator and brake (%), the gear shown and the engine speed (rpm) range, so a label states the tested input.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const out = resolve(args.out ?? join(here, 'out'));
mkdirSync(join(out, 'app'), { recursive: true });

const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';
const CIVIC = '2022-honda-civic-sport-touring-1-5t-us-hatch-fwd-cvt';
const TAYCAN = '2020-porsche-taycan-turbo-s-us-sedan-awd-ev2';
const IONIQ = '2025-hyundai-ioniq-5-n-us-cuv-awd-ev';
/** Rev-range review cars (`--only rev-range`): high-rpm howl (LFA, Huracán) and the load-opened flap (TT RS). */
const REV_RANGE = [['2012-lexus-lfa-us-coupe-rwd-6amt', 'lfa', 9000], ['2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct', 'huracan-performante', 8500], ['2018-audi-tt-rs-coupe-us-coupe-awd-7dct', 'tt-rs', 7000]];

const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port: 4199, strictPort: true }, ...(args.dist ? { build: { outDir: resolve(args.dist) } } : {}) });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/**
 * Tap the app's AudioContext output on the audio thread (a recorder AudioWorklet posting every 128-sample block,
 * so main-thread jank cannot drop captured audio); count AudioWorklet voices and main-thread (ScriptProcessor) nodes.
 */
function tapScript(failWorklet) {
  const tapState = { chunks: [[], []], recording: false, worklets: 0, scriptNodes: 0, sampleRate: 0, marks: [], frames: 0, recorders: [], samples: [], sampler: 0 };
  window.__tap = tapState;
  const addModule = window.AudioWorklet ? AudioWorklet.prototype.addModule : null;
  if (failWorklet && window.AudioWorklet) AudioWorklet.prototype.addModule = () => Promise.reject(new Error('blocked for the fallback check'));
  const recorderCode = `class TapRecorder extends AudioWorkletProcessor {
    constructor() { super(); this.on = false; this.port.onmessage = (e) => { this.on = e.data; }; }
    process(inputs) {
      const i = inputs[0];
      if (this.on && i && i.length) this.port.postMessage([i[0].slice(), (i[1] || i[0]).slice()]);
      return true;
    }
  }
  registerProcessor('tap-recorder', TapRecorder);`;
  const Base = window.AudioContext;
  const W = window.AudioWorkletNode;
  window.AudioContext = class extends Base {
    constructor(...a) {
      super(...a);
      const ctx = this;
      const real = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'destination').get.call(this);
      const tap = this.createGain();
      tap.connect(real);
      Object.defineProperty(this, 'destination', { get: () => tap });
      tapState.sampleRate = this.sampleRate;
      const url = URL.createObjectURL(new Blob([recorderCode], { type: 'application/javascript' }));
      addModule.call(this.audioWorklet, url).then(() => {
        const rec = new W(ctx, 'tap-recorder', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
        const sink = ctx.createGain();
        sink.gain.value = 0;
        tap.connect(rec);
        rec.connect(sink).connect(real);
        rec.port.onmessage = (e) => {
          if (!tapState.recording) return;
          tapState.chunks[0].push(e.data[0]);
          tapState.chunks[1].push(e.data[1]);
          tapState.frames += e.data[0].length;
        };
        rec.port.postMessage(true);
        tapState.recorders.push(rec);
      });
      const make = this.createScriptProcessor.bind(this);
      this.createScriptProcessor = (...b) => {
        tapState.scriptNodes++;
        return make(...b);
      };
    }
  };
  if (W) window.AudioWorkletNode = class extends W {
    constructor(ctx, name, ...rest) {
      super(ctx, name, ...rest);
      if (name !== 'tap-recorder') tapState.worklets++;
    }
  };
}

async function openPage(failWorklet = false) {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(tapScript, failWorklet);
  return { page, context, errors };
}

/** Decode a 16-bit stereo WAV into two Float32 channels. */
function readWav(file) {
  const b = readFileSync(file);
  const rate = b.readUInt32LE(24);
  const n = (b.length - 44) / 4;
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = b.readInt16LE(44 + i * 4) / 32768; r[i] = b.readInt16LE(46 + i * 4) / 32768; }
  return { l, r, rate };
}
/** Clicks: a sample jump over 12× the RMS slope of the surrounding ±10 ms (and over −26 dBFS). */
function clicks(x, rate, from, to) {
  const w = Math.round(0.01 * rate);
  const a = Math.max(1, Math.round(from * rate)), b = Math.min(x.length, Math.round(to * rate));
  const d = new Float32Array(b - a);
  for (let i = a; i < b; i++) d[i - a] = x[i] - x[i - 1];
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
/** Dropouts: ≥ 10 ms of digital silence with audible audio (> −50 dBFS RMS) in the 50 ms either side. */
function dropouts(x, rate, from, to) {
  const a = Math.round(from * rate), b = Math.min(x.length, Math.round(to * rate));
  const rms = (s, e) => { let q = 0; for (let i = Math.max(0, s); i < Math.min(x.length, e); i++) q += x[i] * x[i]; return Math.sqrt(q / Math.max(1, e - s)); };
  let found = 0, run = 0;
  for (let i = a; i < b; i++) {
    if (Math.abs(x[i]) < 1e-4) run++;
    else {
      if (run >= 0.01 * rate && rms(i - run - 0.05 * rate, i - run) > 0.003 && rms(i, i + 0.05 * rate) > 0.003) found++;
      run = 0;
    }
  }
  return found;
}
function ffmeasure(file, from, to) {
  const log = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(Math.max(0.5, to - from)), '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']).stderr.toString();
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const num = (re) => { const m = summary.match(re); return m ? Number(m[1]) : null; };
  return { lufs: num(/I:\s+(-?[\d.]+|-inf) LUFS/), truePeakDb: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}
function rmsDb(x, rate, from, to) {
  let q = 0; const a = Math.round(from * rate), b = Math.min(x.length, Math.round(to * rate));
  for (let i = a; i < b; i++) q += x[i] * x[i];
  return 10 * Math.log10(q / Math.max(1, b - a) + 1e-20);
}

function helpers(page) {
  const sleep = (ms) => page.waitForTimeout(ms);
  const start = async () => {
    await page.waitForFunction(() => window.__tap.recorders.length > 0, null, { timeout: 10_000 });
    await page.evaluate(() => {
      const t = window.__tap;
      t.chunks = [[], []];
      t.frames = 0;
      t.marks = [];
      t.samples = [];
      t.recording = true;
      // What is actually driven, on the capture's clock: applied pedals, the gear shown, engine speed.
      clearInterval(t.sampler);
      const num = (el, attr) => (el ? Number.parseFloat(el.getAttribute(attr) ?? '') : null);
      t.sampler = setInterval(() => {
        const thr = document.querySelector('[role="slider"][aria-label="Throttle"]');
        const brk = document.querySelector('[role="slider"][aria-label="Brake"]');
        const rpm = document.querySelector('[role="meter"][aria-label="Engine speed"]');
        t.samples.push({
          t: t.frames / t.sampleRate,
          throttle: num(thr, 'aria-valuenow'),
          brake: num(brk, 'aria-valuenow'),
          gear: document.querySelector('.readout__gear')?.textContent ?? null,
          rpm: rpm ? Number.parseFloat((rpm.getAttribute('aria-valuetext') ?? '').replace(/[^\d.]/g, '')) : null,
        });
      }, 50);
    });
  };
  /** Summary of the driven input between two capture times. */
  const driven = (samples, from, to) => {
    const w = samples.filter((x) => x.t >= from && x.t < to);
    const stat = (key) => {
      const v = w.map((x) => x[key]).filter((x) => typeof x === 'number' && Number.isFinite(x));
      if (!v.length) return null;
      return { min: Math.min(...v), mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1), max: Math.max(...v) };
    };
    return { samples: w.length, throttlePct: stat('throttle'), brakePct: stat('brake'), gears: [...new Set(w.map((x) => x.gear).filter(Boolean))], rpm: stat('rpm') };
  };
  const mark = (label) => page.evaluate((l) => { const t = window.__tap; t.marks.push({ label: l, t: t.frames / t.sampleRate, gear: document.querySelector('.readout__gear')?.textContent ?? null }); }, label);
  const stop = async (name) => {
    const r = await page.evaluate(() => {
      const t = window.__tap;
      t.recording = false;
      clearInterval(t.sampler);
      const n = t.chunks[0].reduce((a, c) => a + c.length, 0);
      const bytes = new Uint8Array(44 + n * 4);
      const view = new DataView(bytes.buffer);
      const text = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
      text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVE'); text(12, 'fmt ');
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, t.sampleRate, true);
      view.setUint32(28, t.sampleRate * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
      let o = 44;
      for (let c = 0; c < t.chunks[0].length; c++) {
        const l = t.chunks[0][c], r = t.chunks[1][c];
        for (let i = 0; i < l.length; i++) {
          view.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767))), true);
          view.setInt16(o + 2, Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767))), true);
          o += 4;
        }
      }
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { wav: btoa(s), marks: t.marks, samples: t.samples, seconds: n / t.sampleRate, worklets: t.worklets, scriptNodes: t.scriptNodes };
    });
    const file = join(out, 'app', `${name}.wav`);
    writeFileSync(file, Buffer.from(r.wav, 'base64'));
    const wav = readWav(file);
    const ends = [...r.marks.map((m) => m.t).slice(1), r.seconds];
    const phases = r.marks.map((m, i) => {
      const from = m.t, to = ends[i];
      return {
        label: m.label, from: +from.toFixed(2), to: +to.toFixed(2), gearAtStart: m.gear,
        ...ffmeasure(file, from, to), rmsDb: +rmsDb(wav.l, wav.rate, from, to).toFixed(1),
        rmsLeftDb: +rmsDb(wav.l, wav.rate, from, to).toFixed(1), rmsRightDb: +rmsDb(wav.r, wav.rate, from, to).toFixed(1),
        clicks: clicks(wav.l, wav.rate, from, to) + clicks(wav.r, wav.rate, from, to),
        dropouts: dropouts(wav.l, wav.rate, from, to),
        driven: driven(r.samples, from, to),
      };
    });
    // `_samples` and `_file` stay out of the written report (see the end of the run).
    return { file: file.slice(root.length + 1), seconds: +r.seconds.toFixed(2), worklets: r.worklets, mainThreadNodes: r.scriptNodes, phases, _samples: r.samples, _file: file };
  };
  const nav = (label) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: label, exact: true })
    .or(page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: label, exact: true })).first().click();
  const sound = async (on) => {
    const b = page.getByRole('button', { name: 'Powertrain sound' }).first();
    if (((await b.getAttribute('aria-pressed')) === 'true') !== on) await b.click();
    await sleep(500);
  };
  const pickCar = (name) => page.getByRole('radiogroup', { name: /car/i }).getByRole('radio', { name: new RegExp(name) }).first().click();
  const pedal = () => page.getByRole('slider', { name: /accelerator|throttle/i }).first();
  const applied = () => pedal().getAttribute('aria-valuenow').then(Number);
  /** Arrow-key steps of 10 %, then wait until the applied pedal shows the value (it follows at a foot's speed). */
  const setPedal = async (pct) => {
    const p = pedal();
    await p.focus();
    await p.press('Home');
    for (let i = 0; i < pct / 10; i++) await p.press('ArrowUp');
    await page.waitForFunction((v) => Number(document.querySelector('[role="slider"][aria-label="Throttle"]')?.getAttribute('aria-valuenow')) === v, pct, { timeout: 3000 });
  };
  /** Hold the touch pedal with a pointer at the height that asks for `pct` (any value, e.g. 35 %); `release()` lifts. */
  const holdPedal = async (pct) => {
    const box = await pedal().boundingBox();
    // Pedal.tsx: value = (raw − 0.04) / 0.81, raw = 1 − y / height.
    const y = box.y + box.height * (1 - (pct / 100) * 0.81 - 0.04);
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.waitForFunction((v) => Math.abs(Number(document.querySelector('[role="slider"][aria-label="Throttle"]')?.getAttribute('aria-valuenow')) - v) <= 1, pct, { timeout: 3000 });
    return { applied: await applied(), release: () => page.mouse.up() };
  };
  const rpmNow = () => page.locator('[role="meter"][aria-label="Engine speed"]').first().getAttribute('aria-valuetext').then((t) => Number.parseFloat(t.replace(/[^\d.]/g, '')));
  const gearNow = () => page.locator('.readout__gear').first().textContent().then((t) => Number.parseInt(t ?? '', 10));
  /** Manual: paddle to a gear (waits out each shift). */
  const toGear = async (gear) => {
    for (let i = 0; i < 10; i++) {
      const g = await gearNow();
      if (g === gear) return true;
      await page.keyboard.press(g > gear ? 'q' : 'e');
      await sleep(700);
    }
    return (await gearNow()) === gear;
  };
  /** Brake (S held) until the engine is at or below `rpm`, then release. */
  const brakeTo = async (rpm) => {
    await page.keyboard.down('s');
    for (let i = 0; i < 200 && (await rpmNow()) > rpm; i++) await sleep(30);
    await page.keyboard.up('s');
    await sleep(300);
  };
  const mode = (m) => page.getByRole('radiogroup', { name: 'Gear-shift mode' }).getByRole('radio', { name: m }).click();
  const loadCar = async (id) => {
    await page.goto('http://localhost:4199/#/drive');
    await page.evaluate((v) => {
      const s = JSON.parse(localStorage.getItem('cps:v1:settings') ?? '{}');
      localStorage.setItem('cps:v1:settings', JSON.stringify({ ...s, activeVehicleId: v, shiftMode: 'auto' }));
    }, id);
    await page.reload();
    await page.waitForSelector('.drive');
    await sound(true);
  };
  return { sleep, start, mark, stop, nav, sound, pickCar, pedal, setPedal, holdPedal, rpmNow, gearNow, toGear, brakeTo, mode, loadCar };
}

/**
 * Light vs full-throttle roll-on over the same engine-speed range (Codex P3 full_vs_light_audio_delta_uses_different_
 * rpm_ranges): the overlap of the two windows' rpm ranges, and in each window the time from the first sample at or
 * above its low end to the last at or below its high end. Rejected (no loudness) when the overlap is under 300 rpm,
 * a segment is shorter than 0.5 s (BS.1770 gating needs 400 ms; ffmeasure would otherwise read past the window), or
 * the input in a segment is not the stated one (pedal ±1 %, one gear). Times come from the 20 Hz sampler (±50 ms).
 */
function matchedRollOns(run, lightLabel, fullLabel) {
  const phaseOf = (re) => run.phases.find((p) => re.test(p.label));
  const light = phaseOf(lightLabel);
  const full = phaseOf(fullLabel);
  if (!light || !full) return { valid: false, reason: 'roll-on phases not found' };
  const inPhase = (p) => run._samples.filter((x) => x.t >= p.from && x.t < p.to && Number.isFinite(x.rpm));
  const ls = inPhase(light);
  const fs = inPhase(full);
  const lo = Math.max(Math.min(...ls.map((x) => x.rpm)), Math.min(...fs.map((x) => x.rpm)));
  const hi = Math.min(Math.max(...ls.map((x) => x.rpm)), Math.max(...fs.map((x) => x.rpm)));
  const base = { rpmRange: [Math.round(lo), Math.round(hi)] };
  if (!(hi - lo >= 300)) return { ...base, valid: false, reason: `rpm overlap ${Math.round(hi - lo)} rpm (< 300)` };
  const segment = (samples, pedal) => {
    const a = samples.find((x) => x.rpm >= lo);
    const b = [...samples].reverse().find((x) => x.rpm <= hi);
    if (!a || !b || b.t - a.t < 0.5) return { error: `segment ${a && b ? (b.t - a.t).toFixed(2) : '—'} s (< 0.5 s)` };
    const w = samples.filter((x) => x.t >= a.t && x.t <= b.t);
    const pedals = w.map((x) => x.throttle);
    const gears = [...new Set(w.map((x) => x.gear))];
    if (pedals.some((v) => Math.abs(v - pedal) > 1) || gears.length !== 1) return { error: `input not steady (pedal ${Math.min(...pedals)}–${Math.max(...pedals)} %, gears ${gears.join(',')})` };
    const m = ffmeasure(run._file, a.t, b.t);
    return { from: +a.t.toFixed(2), to: +b.t.toFixed(2), seconds: +(b.t - a.t).toFixed(2), lufs: m.lufs, truePeakDb: m.truePeakDb, pedalPct: pedal, gear: gears[0], rpm: [Math.round(a.rpm), Math.round(b.rpm)] };
  };
  const l = segment(ls, 35);
  const f = segment(fs, 100);
  if (l.error || f.error) return { ...base, valid: false, reason: `light: ${l.error ?? 'ok'}; full: ${f.error ?? 'ok'}`, light: l, full: f };
  return { ...base, valid: true, light: l, full: f, contrastLu: +(f.lufs - l.lufs).toFixed(1) };
}

const report = { build: 'vite preview (production build)', chromium: browser.version(), listening: 'automated capture only (headless Chromium); no human listening in this run', runs: {} };
const errorsAll = [];
/** `--only fallback` re-runs just the AudioWorklet-failure check (written to app-check-fallback.json). */
const onlyFallback = args.only === 'fallback';
/** `--only rev-range` runs just the rev-range cars in Live Drive (written to app-check-rev-range.json). */
const onlyRevRange = args.only === 'rev-range';
/** `--only drag` runs just the Drag Race sound past the line (written to app-check-drag.json). */
const onlyDrag = args.only === 'drag';
/** `--only neutral` runs just neutral revving in Live Drive (written to app-check-neutral.json). */
const onlyNeutral = args.only === 'neutral';
try {
  if (onlyRevRange) {
    const { page, errors } = await openPage(false);
    const h = helpers(page);
    for (const [id, label, red] of REV_RANGE) {
      await h.loadCar(id);
      await h.start();
      await h.mark('idle');
      await h.sleep(2000);
      // A pointer held on the pedal asks for exactly 35 % (keyboard steps are 10 %); the applied value is asserted.
      let held = await h.holdPedal(35);
      await h.mark(`light pedal ${held.applied} % (pointer held), automatic`);
      await h.sleep(3000);
      await held.release();
      await h.mark('(release and coast)');
      await h.sleep(1500);
      await h.mark('full throttle (W held): pull through the gears near the red line');
      await page.keyboard.down('w');
      await h.sleep(6000);
      await page.keyboard.up('w');
      await h.mark('lift-off and coast');
      await h.sleep(2500);
      // Manual 3rd from the same start rpm (the offline review's roll-on start, 0.25 × red line): a 35 % roll-on,
      // brake back to that rpm, then the pedal to the floor. Each window states its gear and rpm range.
      const startRpm = Math.round(0.25 * red);
      await h.mark('(Manual, 3rd, brake to the start rpm)');
      await h.mode('Manual');
      if (!(await h.toGear(3))) throw new Error(`${label}: could not select 3rd`);
      await h.brakeTo(startRpm);
      held = await h.holdPedal(35);
      await h.mark(`Manual 3rd: ${held.applied} % roll-on from ${Math.round(await h.rpmNow())} rpm`);
      await h.sleep(2500);
      await held.release();
      await h.mark('(release, brake back to the start rpm)');
      await h.brakeTo(startRpm);
      const fullFrom = Math.round(await h.rpmNow());
      await h.pedal().focus();
      await h.pedal().press('End');
      await page.waitForFunction(() => Number(document.querySelector('[role="slider"][aria-label="Throttle"]')?.getAttribute('aria-valuenow')) === 100, null, { timeout: 3000 });
      await h.mark(`Manual 3rd: full-throttle roll-on from ${fullFrom} rpm`);
      await h.sleep(2500);
      await h.pedal().press('Home');
      await h.mark('(lift)');
      await h.mode('Auto');
      await h.mark('end');
      await h.sleep(200);
      const run = await h.stop(`rev-range-${label}`);
      run.matchedRollOn = matchedRollOns(run, /^Manual 3rd: \d+ % roll-on/, /^Manual 3rd: full-throttle roll-on/);
      report.runs[`drive-${label}`] = run;
    }
    errorsAll.push(...errors);
  }
  if (onlyDrag) {
    const { page, errors } = await openPage(false);
    const h = helpers(page);
    const finishTimes = () => page.locator('.lane-hud__time').allTextContents().then((t) => t.map((x) => x.includes('@')));
    const races = [
      ['dead-heat', LEXUS, LEXUS],
      ['uneven', LEXUS, '2022-bugatti-chiron-super-sport-us-coupe-awd-7dct'],
    ];
    for (const [label, a, b] of races) {
      await page.goto('http://localhost:4199/#/drag');
      await page.evaluate(([x, y]) => {
        const s = JSON.parse(localStorage.getItem('cps:v1:settings') ?? '{}');
        localStorage.setItem('cps:v1:settings', JSON.stringify({ ...s, dragLanes: [{ vehicleId: x, variant: 'stock' }, { vehicleId: y, variant: 'stock' }], dragDistance: 'quarter', launch: 'brake-boost' }));
      }, [a, b]);
      await page.reload();
      await page.waitForSelector('.drag');
      await h.sound(true);
      await h.start();
      await page.getByRole('button', { name: /Start race|Race again/ }).click();
      await h.mark('staging and launch');
      // Phase marks from the HUD: each lane shows its ET once it has crossed the line.
      let seen = [false, false];
      const t0 = Date.now();
      while (!seen.every(Boolean) && Date.now() - t0 < 60_000) {
        const now = await finishTimes();
        const fresh = now.map((done, i) => done && !seen[i]);
        if (fresh.some(Boolean)) {
          const lanes = fresh.map((f, i) => (f ? (i === 0 ? 'A (left)' : 'B (right)') : null)).filter(Boolean);
          await h.mark(`lane${lanes.length > 1 ? 's' : ''} ${lanes.join(' and ')} past the line: run-out`);
        }
        seen = now.map((d, i) => d || seen[i]);
        await h.sleep(20);
      }
      await page.getByRole('button', { name: 'Race again' }).waitFor({ timeout: 30_000 });
      await h.mark('after the playback');
      await h.sleep(500);
      report.runs[`drag-${label}`] = await h.stop(`drag-${label}`);
    }
    errorsAll.push(...errors);
  }
  if (onlyNeutral) {
    const { page, errors } = await openPage(false);
    const h = helpers(page);
    for (const [id, label] of [[LEXUS, 'lexus'], [SKODA, 'skoda'], ['2012-lexus-lfa-us-coupe-rwd-6amt', 'lfa']]) {
      await h.loadCar(id);
      await h.start();
      await h.mark('idle in D');
      await h.sleep(1500);
      await page.keyboard.press('g');
      await h.mark('N: idle');
      await h.sleep(1000);
      await h.mark('N: three blips (full pedal 0.25 s)');
      for (let i = 0; i < 3; i++) {
        await page.keyboard.down('w');
        await h.sleep(250);
        await page.keyboard.up('w');
        await h.sleep(900);
      }
      const held = await h.holdPedal(50);
      await h.mark(`N: pedal ${held.applied} % held`);
      await h.sleep(2500);
      await held.release();
      await h.mark('N: pedal floored, on the limiter');
      await page.keyboard.down('w');
      await h.sleep(2500);
      await page.keyboard.up('w');
      await h.mark('N: released, back to idle');
      await h.sleep(2500);
      await page.keyboard.press('g');
      await h.mark('select D with the pedal floored: engages when the revs drop, then accelerates');
      await page.keyboard.down('w');
      await h.sleep(5000);
      await page.keyboard.up('w');
      await page.keyboard.press('g');
      await h.mark('N while driving: coasting');
      await h.sleep(2000);
      await h.mark('N while driving: revving (full pedal 1.5 s)');
      await page.keyboard.down('w');
      await h.sleep(1500);
      await page.keyboard.up('w');
      await h.sleep(600);
      await page.keyboard.press('g');
      await h.mark('back to D while driving, light pedal');
      const light = await h.holdPedal(30);
      await h.sleep(2500);
      await light.release();
      await h.mark('end');
      await h.sleep(200);
      report.runs[`neutral-${label}`] = await h.stop(`neutral-${label}`);
    }
    errorsAll.push(...errors);
  }
  if (!onlyFallback && !onlyRevRange && !onlyDrag && !onlyNeutral) {
  const { page, errors } = await openPage(false);
  const h = helpers(page);

  // Live Drive: both owner cars.
  for (const [id, label, chip] of [[LEXUS, 'lexus', 'Lexus'], [SKODA, 'skoda', 'Superb']]) {
    await h.loadCar(id);
    await h.start();
    await h.mark('idle');
    await h.sleep(2000);
    await h.mark('full throttle (W held)');
    await page.keyboard.down('w');
    await h.sleep(5000);
    await page.keyboard.up('w');
    await h.mark('lift-off and coast');
    await h.sleep(2500);
    await h.mark('light pedal 40 %');
    await h.setPedal(40);
    await h.sleep(3000);
    await h.mark('kickdown (pedal to the floor)');
    await h.pedal().press('End');
    await h.sleep(3000);
    await h.pedal().press('Home');
    await h.mark('coast');
    await h.sleep(1500);
    await h.mode('Manual');
    await h.setPedal(20);
    await h.mark('Manual: paddle downshifts (Q), a second press during each shift, then into over-rev');
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('q');
      await h.sleep(60);
      await page.keyboard.press('q');
      await h.sleep(800);
    }
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('q');
      await h.sleep(500);
    }
    await h.pedal().press('Home');
    await h.mode('Auto');
    if (label === 'lexus') {
      await h.mark('mute while driving');
      await page.keyboard.down('w');
      await h.sleep(600);
      await h.sound(false);
      await h.sleep(800);
      await h.mark('unmute while driving');
      await h.sound(true);
      await h.sleep(1200);
      await h.mark('Reset while driving');
      await page.getByRole('button', { name: 'Reset' }).click();
      await h.sleep(1500);
      await h.mark('car change while driving (to Superb)');
      await h.pickCar('Superb');
      await h.sleep(1500);
      await page.keyboard.up('w');
      await h.pickCar('Lexus');
    }
    await h.mark('end');
    await h.sleep(200);
    report.runs[`drive-${label}`] = await h.stop(`drive-${label}`);
  }

  // Hidden tab (Page Visibility emulated in headless Chromium) and a route change while driving.
  await h.loadCar(LEXUS);
  await h.start();
  await h.mark('driving (W held)');
  await page.keyboard.down('w');
  await h.sleep(1500);
  await h.mark('tab hidden');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await h.sleep(1500);
  await h.mark('tab visible again');
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await h.sleep(1500);
  await h.mark('route change to Tests while driving');
  await h.nav('Tests');
  await h.sleep(1200);
  await page.keyboard.up('w');
  await h.mark('end');
  report.runs['drive-hidden-route'] = await h.stop('drive-hidden-route');

  // Civic CVT: smooth, step program, paddle steps.
  await h.loadCar(CIVIC);
  await h.start();
  await h.mark('smooth CVT, 40 % pedal');
  await h.setPedal(40);
  await h.sleep(4000);
  await h.mark('step program, pedal to the floor');
  await h.pedal().press('End');
  await h.sleep(6000);
  await h.pedal().press('Home');
  await h.sleep(800);
  await h.mode('Manual');
  await h.setPedal(30);
  await h.mark('Manual: paddle steps up (E) and down (Q)');
  for (const k of ['e', 'e', 'q', 'q']) {
    await page.keyboard.press(k);
    await h.sleep(900);
  }
  await h.pedal().press('Home');
  await h.mode('Auto');
  await h.mark('end');
  report.runs['drive-civic-cvt'] = await h.stop('drive-civic-cvt');

  // Taycan: rear two-speed shift.
  await h.loadCar(TAYCAN);
  await h.start();
  await h.mark('rest (silent)');
  await h.sleep(1000);
  await h.mark('full throttle (rear 1→2 shift)');
  await page.keyboard.down('w');
  await h.sleep(6000);
  await page.keyboard.up('w');
  await h.mark('lift-off (regeneration)');
  await h.sleep(2000);
  await h.mark('end');
  report.runs['drive-taycan'] = await h.stop('drive-taycan');

  // Ioniq 5 N: N e-Shift on, N Grin Boost suspending it, e-Shift off.
  await h.loadCar(IONIQ);
  const eshift = page.getByRole('switch', { name: /e-Shift/i }).first();
  await h.start();
  await h.mark('motor sound, full throttle');
  await page.keyboard.down('w');
  await h.sleep(2000);
  await page.keyboard.up('w');
  await h.sleep(1500);
  await h.mark('N e-Shift on, full throttle');
  await eshift.check();
  // Driving keys are ignored while a form control has focus (Live Drive's typing guard): move focus off the switch.
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.down('w');
  await h.sleep(3500);
  await h.mark('N Grin Boost (suspends e-Shift)');
  await page.keyboard.press('n');
  await h.sleep(3000);
  await page.keyboard.up('w');
  await h.mark('lift during boost');
  await h.sleep(1500);
  await h.mark('N e-Shift off');
  await eshift.uncheck();
  await page.evaluate(() => document.activeElement?.blur());
  await h.sleep(1500);
  await h.mark('end');
  report.runs['drive-ioniq-5-n'] = await h.stop('drive-ioniq-5-n');

  // Tests (4× playback) and the two-lane Drag Race (1×).
  await h.loadCar(LEXUS);
  await h.nav('Tests');
  await page.waitForSelector('.tests');
  await h.sound(true);
  for (const [chip, label] of [['Lexus', 'lexus'], ['Superb', 'skoda']]) {
    await h.pickCar(chip);
    await h.sleep(500);
    await h.start();
    await h.mark('Run test (4× playback)');
    await page.getByRole('button', { name: 'Run test' }).click();
    await page.getByRole('button', { name: 'Run test' }).waitFor({ timeout: 60_000 });
    await h.mark('end');
    await h.sleep(300);
    report.runs[`tests-${label}`] = await h.stop(`tests-${label}`);
  }
  await h.nav('Drag');
  await page.waitForSelector('.drag');
  await h.sound(true);
  await h.start();
  await h.mark(`Drag Race: ${(await page.locator('.lane-car__name').allTextContents()).join(' vs ')}`);
  await page.getByRole('button', { name: /Start race|Race again/ }).click();
  await page.getByRole('button', { name: 'Race again' }).waitFor({ timeout: 90_000 });
  await h.mark('end');
  await h.sleep(300);
  report.runs['drag-race'] = await h.stop('drag-race');
  errorsAll.push(...errors);
  }

  // AudioWorklet unavailable: the main-thread fallback must still play.
  if (!onlyRevRange && !onlyDrag && !onlyNeutral) {
  const fb = await openPage(true);
  const f = helpers(fb.page);
  await f.loadCar(LEXUS);
  await f.start();
  await f.mark('fallback: idle');
  await f.sleep(1500);
  await f.mark('fallback: full throttle');
  await fb.page.keyboard.down('w');
  await f.sleep(4000);
  await fb.page.keyboard.up('w');
  await f.mark('end');
  report.runs['worklet-failure-fallback'] = await f.stop('worklet-failure-fallback');
  errorsAll.push(...fb.errors.map((e) => `fallback page: ${e}`));
  }
} finally {
  report.pageErrors = errorsAll;
  for (const run of Object.values(report.runs)) {
    delete run._samples;
    delete run._file;
  }
  writeFileSync(join(out, onlyFallback ? 'app-check-fallback.json' : onlyRevRange ? 'app-check-rev-range.json' : onlyDrag ? 'app-check-drag.json' : onlyNeutral ? 'app-check-neutral.json' : 'app-check.json'), JSON.stringify(report, null, 1));
  const range = (x) => (x ? `${x.min}–${x.max}` : '—');
  for (const [name, run] of Object.entries(report.runs)) {
    console.log(`${name} (${run.seconds} s, worklet voices ${run.worklets}, main-thread nodes ${run.mainThreadNodes})`);
    for (const p of run.phases) {
      console.log(`  ${p.label.padEnd(60)} ${String(p.lufs).padStart(6)} LUFS  L ${p.rmsLeftDb} R ${p.rmsRightDb} dB  TP ${String(p.truePeakDb).padStart(6)}  clicks ${p.clicks}  dropouts ${p.dropouts}`);
      console.log(`  ${''.padEnd(60)} driven: pedal ${range(p.driven.throttlePct)} % brake ${range(p.driven.brakePct)} % gear ${p.driven.gears.join(',') || '—'} rpm ${range(p.driven.rpm)}`);
    }
    const m = run.matchedRollOn;
    if (m) console.log(m.valid ? `  matched ${m.rpmRange.join('–')} rpm: 35 % ${m.light.lufs} LUFS (${m.light.seconds} s), full ${m.full.lufs} LUFS (${m.full.seconds} s), contrast ${m.contrastLu} LU` : `  matched roll-on rejected: ${m.reason}`);
  }
  console.log('page errors:', errorsAll);
  await browser.close();
  await server.close();
}
