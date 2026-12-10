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
 * above the local slope) and dropouts (≥ 10 ms of digital silence between audible audio). Alongside the audio, the
 * page's own readouts are sampled every 50 ms on the capture clock: the applied throttle and brake (the pedals'
 * aria-valuenow, after Live Drive's pedal smoothing: what the simulator and the sound engine get), the gear and the
 * engine speed. Each phase reports what was measured, not only what was asked for, and phases that state an expected
 * input are checked against it. A failed check or a page error sets a non-zero exit code.
 *
 *   npm run build && node scripts/audio-review/app-check.mjs [--out <dir>] [--only fallback|rev-range]
 *
 * `--only rev-range`: Live Drive with the Lexus LFA, Lamborghini Huracán Performante and Audi TT RS only (idle, a 35 %
 * pedal, full throttle through the gears, lift-off, then Manual in 3rd: a 35 % roll-on and a full-throttle roll-on
 * over the same rpm band, 25 → 37 % of the red line), written to app-check-rev-range.json. Levels are the app's own
 * output at its loudness trim (not level-matched); the level-matched clips are voices.mjs's.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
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
/** Rev-range review cars (`--only rev-range`): high-rpm howl (LFA, Huracán) and the load-opened flap (TT RS); red line rpm. */
const REV_RANGE = [['2012-lexus-lfa-us-coupe-rwd-6amt', 'lfa', 9000], ['2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct', 'huracan-performante', 8500], ['2018-audi-tt-rs-coupe-us-coupe-awd-7dct', 'tt-rs', 7000]];
/**
 * Same-gear roll-ons in the app: gear, start and end engine speed (fractions of the red line) and the light pedal (%).
 * The start and the light pedal match the offline roll-ons (src/audio/scenarios.ts: ROLL_ON_GEAR, ROLL_ON_START,
 * ROLL_ON_PEDAL.light); the end is lower than ROLL_ON_END so the 35 % roll-on gets there in a few seconds.
 */
const ROLL_ON = { gear: 3, start: 0.25, end: 0.37, light: 35 };

const { preview } = await import(join(root, 'node_modules/vite/dist/node/index.js'));
const server = await preview({ root, logLevel: 'error', preview: { port: 4199, strictPort: true } });
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/**
 * Tap the app's AudioContext output on the audio thread (a recorder AudioWorklet posting every 128-sample block,
 * so main-thread jank cannot drop captured audio); count AudioWorklet voices and main-thread (ScriptProcessor) nodes.
 */
function tapScript(failWorklet) {
  const tapState = { chunks: [[], []], recording: false, worklets: 0, scriptNodes: 0, sampleRate: 0, marks: [], frames: 0, recorders: [], telemetry: [], sampler: 0 };
  window.__tap = tapState;
  /**
   * What Live Drive is applying now, from its own readouts: throttle and brake in % (the pedal sliders show the applied,
   * smoothed pedal), the gear (the paddles' gear readout) and engine speed (the cluster's engine-speed meter).
   */
  window.__read = () => {
    const pct = (name) => {
      const el = document.querySelector(`[role="slider"][aria-label="${name}"]`);
      return el ? Number(el.getAttribute('aria-valuenow')) : null;
    };
    const rpm = document.querySelector('[role="meter"][aria-label="Engine speed"]')?.getAttribute('aria-valuetext');
    const kmh = document.querySelector('[role="meter"][aria-label="Speed"]')?.getAttribute('aria-valuetext');
    const gear = document.querySelector('.paddles__gear-value')?.firstChild?.textContent;
    return {
      t: tapState.frames / (tapState.sampleRate || 1),
      throttle: pct('Throttle'), brake: pct('Brake'),
      gear: gear === undefined || gear === null || Number.isNaN(Number(gear)) ? null : Number(gear),
      rpm: rpm ? parseInt(rpm, 10) : null, kmh: kmh ? parseInt(kmh, 10) : null,
    };
  };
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

/** Readouts over [from, to): applied throttle and brake (%), gears seen, engine speed and road speed. */
function readouts(tel, from, to) {
  const s = tel.filter((x) => x.t >= from && x.t < to);
  if (!s.length) return null;
  const range = (k) => {
    const v = s.map((x) => x[k]).filter((x) => x !== null && Number.isFinite(x));
    return v.length ? { min: Math.min(...v), max: Math.max(...v), mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) } : null;
  };
  return {
    samples: s.length, throttlePct: range('throttle'), brakePct: range('brake'),
    gears: [...new Set(s.map((x) => x.gear).filter((g) => g !== null))],
    rpm: { start: s[0].rpm, end: s.at(-1).rpm, ...range('rpm') },
    kmh: { start: s[0].kmh, end: s.at(-1).kmh },
  };
}
/**
 * A phase's stated input against its readouts: throttle after `settleS`; gear over the whole phase and at its mark;
 * engine speed at the start mark and, for `rpmEnd`, at the end mark (read when the harness saw it reached).
 */
function checkPhase(m, rpmAtEnd, tel, from, to) {
  const e = m.expect;
  const whole = readouts(tel, from, to);
  const settled = readouts(tel, from + (e.settleS ?? 0), to);
  if (!whole || !settled) return [{ what: 'readouts', ok: false, detail: 'no samples in the phase' }];
  const checks = [];
  if (e.throttle) {
    const t = settled.throttlePct;
    checks.push({ what: `applied throttle ${e.throttle[0]}–${e.throttle[1]} % (from ${e.settleS ?? 0} s)`, ok: !!t && t.min >= e.throttle[0] && t.max <= e.throttle[1], detail: t ? `${t.min}–${t.max} % (mean ${t.mean}, ${settled.samples} samples)` : 'no reading' });
  }
  if (e.gear !== undefined) {
    const gears = [...new Set([m.at.gear, ...whole.gears])];
    checks.push({ what: `gear ${e.gear} throughout`, ok: gears.length === 1 && gears[0] === e.gear, detail: `gears ${gears.join(', ')}` });
  }
  if (e.rpmStart) checks.push({ what: `engine speed at the start ${e.rpmStart[0]}–${e.rpmStart[1]} rpm`, ok: m.at.rpm >= e.rpmStart[0] && m.at.rpm <= e.rpmStart[1], detail: `${m.at.rpm} rpm` });
  if (e.rpmEnd) {
    const top = Math.max(whole.rpm.max ?? 0, rpmAtEnd ?? 0);
    checks.push({ what: `reached ${e.rpmEnd} rpm`, ok: top >= e.rpmEnd, detail: `${top} rpm at the end` });
  }
  return checks;
}
/**
 * Same-gear comparison of the light and full roll-ons (phases with `expect.band` 'light' and 'full'), over one rpm
 * band: from the higher of the two roll-ons' engine speeds at their settle time (`settleS` after the start, once the
 * pedal has travelled) to the lower of their top speeds. Levels are the app's output at the car's loudness trim, not
 * level-matched.
 */
function rollOnComparison(file, phases, tel) {
  const light = phases.find((p) => p.expect?.band === 'light');
  const full = phases.find((p) => p.expect?.band === 'full');
  if (!light?.measured || !full?.measured) return null;
  const settled = (p) => p.from + (p.expect.settleS ?? 0);
  const startRpm = (p) => tel.find((x) => x.t >= settled(p) && x.t < p.to)?.rpm ?? Infinity;
  const lo = Math.max(startRpm(light), startRpm(full));
  const top = Math.min(Math.max(light.measured.rpm.max, light.rpmAtEnd ?? 0), Math.max(full.measured.rpm.max, full.rpmAtEnd ?? 0));
  const window = (p) => {
    const a = tel.find((x) => x.t >= settled(p) && x.t < p.to && x.rpm >= lo)?.t ?? settled(p);
    const b = tel.find((x) => x.t >= a && x.t < p.to && x.rpm >= top)?.t ?? p.to;
    return { from: +a.toFixed(2), to: +b.toFixed(2), seconds: +(b - a).toFixed(2), readouts: readouts(tel, a, b), ...ffmeasure(file, a, b) };
  };
  const l = window(light), f = window(full);
  return {
    gears: [...new Set([...(l.readouts?.gears ?? []), ...(f.readouts?.gears ?? [])])],
    rpmBand: [lo, top],
    light: l, full: f,
    fullMinusLightLu: l.lufs === null || f.lufs === null ? null : +(f.lufs - l.lufs).toFixed(1),
    levels: "app output at the car's loudness trim (not level-matched)",
  };
}

function helpers(page) {
  const sleep = (ms) => page.waitForTimeout(ms);
  const start = async () => {
    await page.waitForFunction(() => window.__tap.recorders.length > 0, null, { timeout: 10_000 });
    await page.evaluate(() => {
      const t = window.__tap;
      t.chunks = [[], []]; t.frames = 0; t.marks = []; t.telemetry = []; t.recording = true;
      clearInterval(t.sampler);
      t.sampler = setInterval(() => t.recording && t.telemetry.push(window.__read()), 50);
    });
  };
  /**
   * Start a phase. `expect` (optional) states the input the phase is meant to have, checked against the readouts
   * from `settleS` after the mark to the end of the phase: `throttle` [min, max] in %, `gear`, `rpmStart` [min, max]
   * (engine speed at the mark), and `band` names a roll-on for the same-gear light/full comparison.
   */
  const mark = (label, expect) => page.evaluate(([l, e]) => { const t = window.__tap; t.marks.push({ label: l, t: t.frames / t.sampleRate, at: window.__read(), expect: e }); }, [label, expect ?? null]);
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
      return { wav: btoa(s), marks: t.marks, seconds: n / t.sampleRate, worklets: t.worklets, scriptNodes: t.scriptNodes, telemetry: t.telemetry };
    });
    const file = join(out, 'app', `${name}.wav`);
    writeFileSync(file, Buffer.from(r.wav, 'base64'));
    const wav = readWav(file);
    const ends = [...r.marks.map((m) => m.t).slice(1), r.seconds];
    const phases = r.marks.map((m, i) => {
      const from = m.t, to = ends[i];
      const phase = {
        label: m.label, from: +from.toFixed(2), to: +to.toFixed(2), gearAtStart: m.at.gear, rpmAtStart: m.at.rpm, rpmAtEnd: r.marks[i + 1]?.at.rpm ?? r.telemetry.at(-1)?.rpm ?? null,
        measured: readouts(r.telemetry, from, to),
        ...ffmeasure(file, from, to), rmsDb: +rmsDb(wav.l, wav.rate, from, to).toFixed(1),
        clicks: clicks(wav.l, wav.rate, from, to) + clicks(wav.r, wav.rate, from, to),
        dropouts: dropouts(wav.l, wav.rate, from, to),
      };
      if (m.expect) Object.assign(phase, { expect: m.expect, checks: checkPhase(m, phase.rpmAtEnd, r.telemetry, from, to) });
      return phase;
    });
    const comparison = rollOnComparison(file, phases, r.telemetry);
    return {
      file: file.slice(root.length + 1), seconds: +r.seconds.toFixed(2), worklets: r.worklets, mainThreadNodes: r.scriptNodes, phases,
      ...(comparison ? { sameGearComparison: comparison } : {}), telemetry: r.telemetry,
    };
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
  /** Wait until the applied throttle (after Live Drive's pedal smoothing) reads `pct` ± `tol` %. */
  const waitThrottle = (pct, tol = 0, timeout = 3000) =>
    page.waitForFunction(([v, d]) => Math.abs((window.__read().throttle ?? NaN) - v) <= d, [pct, tol], { polling: 'raf', timeout })
      .catch(() => { throw new Error(`applied throttle did not reach ${pct} % (± ${tol})`); });
  /**
   * Pedal by keyboard, in its 10 % steps. Each step is taken from the pedal's shown (applied) value, so the next
   * press waits until the last one has been applied: back-to-back presses would otherwise land on a stale value.
   */
  const setPedal = async (pct) => {
    if (pct % 10 !== 0) throw new Error(`the keyboard pedal moves in 10 % steps; ${pct} % needs holdPedal`);
    const p = pedal();
    await p.focus();
    await p.press('Home');
    await waitThrottle(0);
    for (let v = 10; v <= pct; v += 10) {
      await p.press('ArrowUp');
      await waitThrottle(v);
    }
  };
  /**
   * Hold the throttle pedal with the pointer at `pct` % (any value): press at the matching height and keep the button
   * down (Pedal.tsx maps the height: value = (raw − 0.04) / 0.81, with raw = 1 − y / height); called again while
   * held, the pointer moves. Waits until the applied throttle reads `pct` ± 1 %.
   */
  let held = false;
  const holdPedal = async (pct) => {
    const p = pedal();
    await p.scrollIntoViewIfNeeded();
    const box = await p.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + (1 - ((pct / 100) * 0.81 + 0.04)) * box.height);
    if (!held) await page.mouse.down();
    held = true;
    await waitThrottle(pct, 1);
  };
  const releasePedal = async () => {
    if (held) await page.mouse.up();
    held = false;
    await waitThrottle(0);
  };
  /** Wait until the engine speed is at or above (`dir` 1) or at or below (`dir` -1) `rpm`; false on timeout. */
  const untilRpm = (rpm, timeout, dir = 1) =>
    page.waitForFunction(([x, d]) => { const v = window.__read().rpm; return v !== null && (d > 0 ? v >= x : v <= x); }, [rpm, dir], { polling: 'raf', timeout })
      .then(() => true, () => false);
  const untilGear = (gear, timeout) =>
    page.waitForFunction((g) => window.__read().gear === g, gear, { polling: 'raf', timeout }).then(() => true, () => false);
  const read = () => page.evaluate(() => window.__read());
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
  return { sleep, start, mark, stop, nav, sound, pickCar, pedal, setPedal, holdPedal, releasePedal, untilRpm, untilGear, read, mode, loadCar };
}

/** The code under test: this checkout's last commit to change src/ (and whether src/ has uncommitted changes); dist/ must be built from it. */
const git = (...a) => spawnSync('git', a, { cwd: root }).stdout.toString().trim();
const newest = (dir) => readdirSync(dir, { withFileTypes: true }).reduce((m, e) => Math.max(m, e.isDirectory() ? newest(join(dir, e.name)) : statSync(join(dir, e.name)).mtimeMs), 0);
const code = { head: git('rev-parse', '--short', 'HEAD'), srcCommit: git('log', '-1', '--format=%h', 'HEAD', '--', 'src'), srcModified: git('status', '--porcelain', '--', 'src') !== '' };
const distStale = statSync(join(root, 'dist/index.html')).mtimeMs < newest(join(root, 'src'));
if (distStale) console.warn('warning: dist/ is older than a file in src/: run npm run build first');
const report = { build: 'vite preview (production build)', code, distOlderThanSrc: distStale, chromium: browser.version(), listening: 'automated capture only (headless Chromium); no human listening in this run', runs: {} };
const errorsAll = [];
/** `--only fallback` re-runs just the AudioWorklet-failure check (written to app-check-fallback.json). */
const onlyFallback = args.only === 'fallback';
/** `--only rev-range` runs just the rev-range cars in Live Drive (written to app-check-rev-range.json). */
const onlyRevRange = args.only === 'rev-range';
try {
  if (onlyRevRange) {
    const { page, errors } = await openPage(false);
    const h = helpers(page);
    /** Bring the engine to `rpm0` in the current gear from below: brake under `below` if needed, then `pct` pedal. */
    const approach = async (rpm0, below, pct) => {
      if ((await h.read()).rpm > below) {
        await h.releasePedal();
        await page.keyboard.down('s');
        await h.untilRpm(below, 15_000, -1);
        await page.keyboard.up('s');
      }
      await h.holdPedal(pct);
      return h.untilRpm(rpm0, 15_000);
    };
    for (const [id, label, red] of REV_RANGE) {
      const rpm0 = Math.round(ROLL_ON.start * red), rpm1 = Math.round(ROLL_ON.end * red), below = Math.round(rpm0 - 0.04 * red);
      const rpmStart = [Math.round(rpm0 * 0.97), Math.round(rpm0 * 1.06)];
      await h.loadCar(id);
      await h.start();
      await h.mark('idle', { throttle: [0, 0] });
      await h.sleep(2000);
      await h.mark(`light pedal ${ROLL_ON.light} % (Auto)`, { throttle: [ROLL_ON.light - 1, ROLL_ON.light + 1], settleS: 0.3 });
      await h.holdPedal(ROLL_ON.light);
      await h.sleep(3000);
      await h.mark('lift and coast', { throttle: [0, 0], settleS: 0.3 });
      await h.releasePedal();
      await h.sleep(1500);
      await h.mark('full throttle (W held): pull through the gears near the red line', { throttle: [99, 100], settleS: 0.3 });
      await page.keyboard.down('w');
      await h.sleep(6000);
      await page.keyboard.up('w');
      await h.mark('lift-off and coast', { throttle: [0, 0], settleS: 0.3 });
      await h.sleep(2500);
      // Manual, 3rd gear: a light and a full-throttle roll-on over the same rpm band (as the offline roll-ons:
      // src/audio/scenarios.ts, 3rd from 25 % of the red line), each entered from below at the light pedal.
      // Into 3rd without a launch: Auto upshifts at the light pedal, then M holds the gear (a paddle upshift while the
      // launch clutch still slips at walking pace lugs 2nd, and Manual's stall protection rightly drops back to 1st).
      await h.mark(`setup: Reset, Auto at ${ROLL_ON.light} % into ${ROLL_ON.gear}, then Manual (M) holds it`);
      await page.getByRole('button', { name: 'Reset' }).click();
      await h.holdPedal(ROLL_ON.light);
      await h.untilGear(ROLL_ON.gear, 20_000);
      await page.keyboard.press('m');
      await h.sleep(300);
      for (let k = 0; k < 4 && (await h.read()).gear !== ROLL_ON.gear; k++) {
        await page.keyboard.press((await h.read()).gear > ROLL_ON.gear ? 'q' : 'e');
        await h.sleep(800);
      }
      await approach(rpm0, below, ROLL_ON.light);
      await h.mark(`Manual ${ROLL_ON.gear}: light roll-on ${ROLL_ON.light} % from ${rpm0} rpm`, { throttle: [ROLL_ON.light - 1, ROLL_ON.light + 1], gear: ROLL_ON.gear, rpmStart, rpmEnd: rpm1, settleS: 0.2, band: 'light' });
      await h.untilRpm(rpm1, 12_000);
      await h.mark(`setup: brake below ${below} rpm in ${ROLL_ON.gear}, ${ROLL_ON.light} % pedal back to ${rpm0} rpm`);
      await approach(rpm0, below, ROLL_ON.light);
      await h.mark(`Manual ${ROLL_ON.gear}: full-throttle roll-on from ${rpm0} rpm`, { throttle: [99, 100], gear: ROLL_ON.gear, rpmStart, rpmEnd: rpm1, settleS: 0.2, band: 'full' });
      await page.keyboard.down('w');
      await h.untilRpm(rpm1, 12_000);
      await page.keyboard.up('w');
      await h.mark('lift-off', { throttle: [0, 0], settleS: 0.3 });
      await h.releasePedal();
      await h.sleep(1200);
      await h.mode('Auto');
      await h.mark('end');
      await h.sleep(200);
      report.runs[`drive-${label}`] = await h.stop(`rev-range-${label}`);
    }
    errorsAll.push(...errors);
  }
  if (!onlyFallback && !onlyRevRange) {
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
  if (!onlyRevRange) {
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
  const failed = [];
  for (const [name, run] of Object.entries(report.runs)) {
    console.log(`${name} (${run.seconds} s, worklet voices ${run.worklets}, main-thread nodes ${run.mainThreadNodes})`);
    for (const p of run.phases) {
      const m = p.measured;
      const input = m?.throttlePct ? `throttle ${m.throttlePct.min}–${m.throttlePct.max} %  gears ${m.gears.join('/')}  ${m.rpm.start}→${m.rpm.end} rpm` : 'no Live Drive readouts';
      console.log(`  ${p.label.padEnd(66)} ${String(p.lufs).padStart(6)} LUFS  TP ${String(p.truePeakDb).padStart(6)}  clicks ${p.clicks}  dropouts ${p.dropouts}  ${input}`);
      for (const c of p.checks ?? []) {
        if (!c.ok) failed.push(`${name} / ${p.label}: ${c.what}: ${c.detail}`);
        console.log(`      ${c.ok ? 'ok  ' : 'FAIL'} ${c.what}: ${c.detail}`);
      }
    }
    const c = run.sameGearComparison;
    if (c) console.log(`  same gear ${c.gears.join('/')} over ${c.rpmBand[0]}–${c.rpmBand[1]} rpm: light ${c.light.lufs} LUFS (${c.light.seconds} s), full ${c.full.lufs} LUFS (${c.full.seconds} s), full − light ${c.fullMinusLightLu} LU (${c.levels})`);
  }
  report.failedChecks = failed;
  writeFileSync(join(out, onlyFallback ? 'app-check-fallback.json' : onlyRevRange ? 'app-check-rev-range.json' : 'app-check.json'), JSON.stringify(report, null, 1));
  console.log('page errors:', errorsAll);
  console.log('failed checks:', failed);
  if (failed.length || errorsAll.length) process.exitCode = 1;
  await browser.close();
  await server.close();
}
