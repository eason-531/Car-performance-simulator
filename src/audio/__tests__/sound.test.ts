/// <reference types="node" />
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLAYABLE } from '../../data/catalog';
import { lexusIs200t2016Tw, skodaSuperbCombiLk280 } from '../../data/vehicles';
import type { VehicleSpec } from '../../data/types';
import { loudnessTrimDb, TARGET_LUFS } from '../calibration';
import { IDLE_CONTROLS, type Controls, type Voicing } from '../dsp/types';
import { FrameMapper } from '../frames';
import { integratedLoudness } from '../loudness';
import { soundProfile } from '../profile';
import { applyGainDb, createSynth, renderTimeline, seedFor, type TimedControls } from '../render';
import { PADDLE_PEDALS, PADDLE_REQUESTS, recordDrive, scenario, type ScenarioId } from '../scenarios';
import type { EngineVoicing } from '../dsp/types';
import { TruePeakLimiter } from '../dsp/limiter';
import { isOwnerVoiced, voicingFor, voicingKey } from '../voicing';

const RATE = 48000;

/** Iterative radix-2 FFT power spectrum of a Hann-windowed block (length rounded down to a power of two). */
function powerSpectrum(x: Float32Array): { power: Float64Array; binHz: number } {
  let n = 1;
  while (n * 2 <= x.length) n *= 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(a * k);
        const wi = Math.sin(a * k);
        const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k + len / 2] = re[i + k] - xr;
        im[i + k + len / 2] = im[i + k] - xi;
        re[i + k] += xr;
        im[i + k] += xi;
      }
    }
  }
  const power = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) power[i] = re[i] * re[i] + im[i] * im[i];
  return { power, binHz: RATE / n };
}

/** Frequency below which `share` of the 60 Hz–8 kHz energy lies. */
function rolloffHz(x: Float32Array, share = 0.95): number {
  const { power, binHz } = powerSpectrum(x);
  const lo = Math.ceil(60 / binHz);
  const hi = Math.floor(8000 / binHz);
  let total = 0;
  for (let i = lo; i <= hi; i++) total += power[i];
  let sum = 0;
  for (let i = lo; i <= hi; i++) {
    sum += power[i];
    if (sum >= share * total) return i * binHz;
  }
  return hi * binHz;
}

/** Energy in a band relative to 60 Hz–8 kHz, dB. */
function bandShareDb(x: Float32Array, from: number, to: number): number {
  const { power, binHz } = powerSpectrum(x);
  let band = 0;
  let total = 0;
  for (let i = Math.ceil(60 / binHz); i <= Math.floor(8000 / binHz); i++) {
    total += power[i];
    if (i * binHz >= from && i * binHz <= to) band += power[i];
  }
  return 10 * Math.log10(band / total);
}

/** RMS envelope (dB) in windows of `winS`, above 150 Hz (one-pole high-pass). */
function envelopeDb(x: Float32Array, winS: number): number[] {
  const n = Math.round(winS * RATE);
  const r = Math.exp((-2 * Math.PI * 150) / RATE);
  let x1 = 0;
  let y1 = 0;
  const out: number[] = [];
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    const y = x[i] - x1 + r * y1;
    x1 = x[i];
    y1 = y;
    acc += y * y;
    if ((i + 1) % n === 0) {
      out.push(10 * Math.log10(acc / n + 1e-20));
      acc = 0;
    }
  }
  return out;
}

const steady = (c: Partial<Controls>, durationS: number): TimedControls[] => [{ t: 0, controls: { ...IDLE_CONTROLS, ...c } }, { t: durationS, controls: { ...IDLE_CONTROLS, ...c } }];

function renderVoice(spec: VehicleSpec, timeline: TimedControls[], durationS: number, virtual = false, rate = RATE): [Float32Array, Float32Array] {
  const voicing = voicingFor(spec, virtual);
  const key = voicingKey(spec, virtual);
  const out = renderTimeline(createSynth(voicing, rate, seedFor(key)), timeline, durationS, rate);
  applyGainDb(out, loudnessTrimDb(spec, virtual));
  return out;
}

function renderScenario(spec: VehicleSpec, id: ScenarioId) {
  const sc = scenario(spec, id);
  const mapper = new FrameMapper(soundProfile(spec));
  const timeline = sc.frames.map((f) => ({ t: f.t, controls: mapper.controls(f.frame, f.t) }));
  return { sc, audio: renderVoice(spec, timeline, sc.durationS) };
}

const slice = (x: Float32Array, a: number, b: number) => x.subarray(Math.round(a * RATE), Math.round(b * RATE));
const lufs = (ch: [Float32Array, Float32Array], a: number, b: number) => integratedLoudness([slice(ch[0], a, b), slice(ch[1], a, b)], RATE);
const mono = (ch: [Float32Array, Float32Array]) => ch[0].map((v, i) => 0.5 * (v + ch[1][i]));

describe('loudness meter (BS.1770)', () => {
  it('reads a stereo 1 kHz sine at −23 dBFS as −23 LUFS (EBU Tech 3341)', () => {
    const n = RATE * 5;
    const a = 10 ** (-23 / 20);
    const s = Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * 1000 * i) / RATE));
    expect(integratedLoudness([s, s], RATE)).toBeCloseTo(-23, 1);
  });

  it('gates silence', () => {
    expect(integratedLoudness([new Float32Array(RATE)], RATE)).toBe(-Infinity);
  });
});

describe('synthesizer', () => {
  it('renders identically from the same seed and stays finite under extreme controls', () => {
    const v = voicingFor(lexusIs200t2016Tw);
    const timeline = steady({ rpm: 4000, throttle: 1, map: 2.1 }, 1);
    const a = renderTimeline(createSynth(v, RATE, 5), timeline, 1, RATE)[0];
    const b = renderTimeline(createSynth(v, RATE, 5), timeline, 1, RATE)[0];
    expect(a).toEqual(b);
    for (const spec of [lexusIs200t2016Tw, PLAYABLE.find((s) => s.electric)!]) {
      for (const c of [{ rpm: 0 }, { rpm: 40000, throttle: 1, map: 6, power: 1 }, { rpm: 300, map: 0.05, shift: 0.5, shiftFrom: 3, shiftTo: 1, shiftDuration: 0 }]) {
        const [l, r] = renderTimeline(createSynth(voicingFor(spec), RATE, 1), steady(c, 0.3), 0.3, RATE);
        expect(l.every(Number.isFinite) && r.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('keeps electric cars silent at rest', () => {
    for (const spec of PLAYABLE.filter((s) => s.electric)) {
      const [l, r] = renderTimeline(createSynth(voicingFor(spec), RATE, 1), steady({ rpm: 0, throttle: 0.3, power: 0 }, 0.5), 0.5, RATE);
      expect(Math.max(...l.map(Math.abs), ...r.map(Math.abs))).toBe(0);
    }
  });

  it('is sample-rate independent to within 0.5 LU', () => {
    for (const spec of [lexusIs200t2016Tw, skodaSuperbCombiLk280, PLAYABLE.find((s) => s.electric)!]) {
      const t = steady({ rpm: spec.electric ? 9000 : 4500, throttle: 1, map: 2, power: 1 }, 2);
      const at = (rate: number) => integratedLoudness(renderVoice(spec, t, 2, false, rate), rate);
      expect(Math.abs(at(44100) - at(48000)), spec.id).toBeLessThan(0.5);
    }
  });

  it('keeps the spectral envelope fixed while rpm sweeps (the cause of the old flute-like downshifts)', () => {
    // The pre-rebuild voice was one band-limited periodic waveform: its whole spectrum scaled with rpm,
    // so every downshift was a pitched glide. Exhaust formants and flow noise must not follow the pitch.
    for (const spec of [lexusIs200t2016Tw, skodaSuperbCombiLk280]) {
      const at = (rpm: number) => rolloffHz(mono(renderVoice(spec, steady({ rpm, throttle: 0.4, map: 0.75 }, 1.2), 1.2)).subarray(RATE * 0.4));
      const ratio = at(3600) / at(1800);
      expect(ratio, spec.id).toBeLessThan(1.6);
    }
  });
});

describe('dynamics and level match across the roster', () => {
  const VOICES = PLAYABLE.flatMap((spec) => [{ spec, virtual: false }, ...(spec.electric?.virtualShift ? [{ spec, virtual: true }] : [])]);
  const report: Record<string, { idle: number; cruise: number; liftOff: number }> = {};

  it.each(VOICES.map((v) => [voicingKey(v.spec, v.virtual), v] as const))('%s: idle < cruise < full load, lift-off well below full load', (key, { spec, virtual }) => {
    const voicing: Voicing = voicingFor(spec, virtual);
    if (voicing.kind === 'motor') {
      const max = voicing.maxRpm;
      const cruise = integratedLoudness(renderVoice(spec, steady({ rpm: 0.35 * max, throttle: 0.2, power: 0.12, map: 1 }, 2), 2, virtual), RATE);
      const lift = integratedLoudness(renderVoice(spec, steady({ rpm: 0.5 * max, throttle: 0, power: 0, map: 1 }, 2), 2, virtual), RATE);
      report[key] = { idle: -Infinity, cruise: cruise - TARGET_LUFS, liftOff: lift - TARGET_LUFS };
      expect(cruise).toBeLessThan(TARGET_LUFS - 2);
      expect(lift).toBeLessThan(TARGET_LUFS - 5);
      return;
    }
    const idle = integratedLoudness(renderVoice(spec, steady({ rpm: voicing.idleRpm, throttle: 0, map: 0.33 }, 2), 2, virtual), RATE);
    const cruise = integratedLoudness(renderVoice(spec, steady({ rpm: 0.4 * voicing.redlineRpm, throttle: 0.25, map: 0.65 }, 2), 2, virtual), RATE);
    // Full load, then the pedal lifts: measure the overrun after the first 0.3 s.
    const wotRpm = 0.65 * voicing.redlineRpm;
    const lift = renderVoice(spec, [
      { t: 0, controls: { ...IDLE_CONTROLS, rpm: wotRpm, throttle: 1, map: voicing.maxMapBar } },
      { t: 1, controls: { ...IDLE_CONTROLS, rpm: wotRpm * 0.97, throttle: 0, map: 0.3 } },
    ], 3, virtual);
    const liftOff = lufs(lift, 1.3, 3);
    report[key] = { idle: idle - TARGET_LUFS, cruise: cruise - TARGET_LUFS, liftOff: liftOff - TARGET_LUFS };
    expect(idle).toBeLessThan(cruise);
    expect(cruise).toBeLessThan(TARGET_LUFS - 2);
    expect(idle).toBeLessThan(TARGET_LUFS - 8);
    expect(liftOff).toBeLessThan(TARGET_LUFS - 5);
    expect(idle).toBeGreaterThan(TARGET_LUFS - 30);
  });

  it('writes the dynamics report when AUDIO_REPORT is set', () => {
    if (process.env.AUDIO_REPORT) writeFileSync(process.env.AUDIO_REPORT, JSON.stringify({ targetLufs: TARGET_LUFS, voices: report }, null, 1));
    expect(Object.keys(report).length).toBe(VOICES.length);
  });
});

describe('owner cars: downshifts and shift handoff', () => {
  const shiftAt = (sc: ReturnType<typeof scenario>, pred: (s: ReturnType<typeof scenario>['shifts'][number]) => boolean) => {
    const s = sc.shifts.find(pred);
    if (!s) throw new Error(`no matching shift in ${sc.id}: ${JSON.stringify(sc.shifts)}`);
    return s;
  };

  it('Lexus IS 200t: a full-throttle kickdown is far louder and brighter than a light-pedal downshift', () => {
    const light = renderScenario(lexusIs200t2016Tw, 'light-downshift');
    const kick = renderScenario(lexusIs200t2016Tw, 'kickdown');
    const ls = shiftAt(light.sc, (s) => s.to < s.from && s.t >= 1);
    // Kickdown: a downshift with the pedal past the kickdown threshold (0.85).
    const ks = shiftAt(kick.sc, (s) => s.to < s.from && s.throttle >= 0.85);
    // Each event by the pull it leads to: the 0.8 s after its shift completes. The automatic now makes one
    // clean kickdown when the pedal is floored from a cruise (it used to take a light-pedal downshift on the way
    // down and the kickdown 0.45 s later, with boost already built); from an economy cruise the turbo spools
    // during the kickdown itself, so its first moments are not yet the full-load sound.
    const pull = (x: { t: number; durationS: number }) => [x.t + x.durationS, x.t + x.durationS + 0.8] as const;
    const lightL = lufs(light.audio, ...pull(ls));
    const kickL = lufs(kick.audio, ...pull(ks));
    expect(kickL - lightL).toBeGreaterThan(5);
    const brightLight = bandShareDb(slice(mono(light.audio), ...pull(ls)), 1000, 4000);
    const brightKick = bandShareDb(slice(mono(kick.audio), ...pull(ks)), 1000, 4000);
    expect(brightKick - brightLight).toBeGreaterThan(4);
    // The light-pedal downshift stays smooth through the converter: no dip, no surge in the shift itself.
    const env = envelopeDb(slice(mono(light.audio), ls.t - 0.2, ls.t + ls.durationS + 0.3), 0.02);
    const pre = env.slice(0, 8).reduce((a, b) => a + b, 0) / 8;
    const during = env.slice(10, 10 + Math.round(ls.durationS / 0.02));
    expect(Math.min(...during)).toBeGreaterThan(pre - 3);
  });

  it('Škoda Superb 280: the DSG cuts and recovers within 90 ms on a loaded upshift; the Lexus converter dips over 200 ms later', () => {
    const recovery = (spec: VehicleSpec) => {
      const { sc, audio } = renderScenario(spec, 'wot-upshifts');
      const s = shiftAt(sc, (x) => x.to > x.from && x.from === 1);
      const env = envelopeDb(slice(mono(audio), s.t - 0.15, s.t + s.durationS + 0.4), 0.005);
      const post = [...env.slice(-40)].sort((a, b) => a - b)[20];
      const start = 30;
      let min = start;
      for (let i = start; i < start + Math.round(s.durationS / 0.005); i++) if (env[i] < env[min]) min = i;
      let back = min;
      while (back < env.length && env[back] < post - 2) back++;
      return { recoveredS: (back - start) * 0.005, dipAtS: (min - start) * 0.005 };
    };
    const dsg = recovery(skodaSuperbCombiLk280);
    const tc = recovery(lexusIs200t2016Tw);
    expect(dsg.recoveredS).toBeLessThan(0.09);
    expect(tc.recoveredS).toBeGreaterThan(0.2);
    expect(dsg.dipAtS).toBeLessThan(tc.dipAtS);
  });

  /** Rev-match blip of each accepted downshift: rise above the pre-shift level and width at −3 dB (10 ms windows). */
  const blips = (spec: VehicleSpec, id: ScenarioId) => {
    const { sc, audio } = renderScenario(spec, id);
    const env = envelopeDb(mono(audio), 0.01);
    return sc.shifts.filter((x) => x.to < x.from).map((x) => {
      const i0 = Math.round(x.t / 0.01);
      const n = Math.round(x.durationS / 0.01);
      const pre = [...env.slice(i0 - 15, i0)].sort((a, b) => a - b)[7];
      const seg = env.slice(i0, i0 + n);
      const peak = Math.max(...seg);
      return { riseDb: peak - pre, widthMs: seg.filter((v) => v >= peak - 3).length * 10 };
    });
  };
  const median = (a: number[]) => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)];

  it('every downshift gets a rev match: the Lexus converter a rounder one, the Superb DSG a quicker one', () => {
    for (const id of ['coast-downshifts', 'paddle-downshifts'] as const) {
      const lexus = blips(lexusIs200t2016Tw, id);
      const skoda = blips(skodaSuperbCombiLk280, id);
      for (const b of [...lexus, ...skoda]) expect(b.riseDb, id).toBeGreaterThan(3);
      expect(median(lexus.map((b) => b.widthMs)), id).toBeGreaterThan(1.8 * median(skoda.map((b) => b.widthMs)));
    }
  });

  it('consecutive accepted paddle downshifts each get their own rev match; refused requests make no sound', () => {
    for (const spec of [lexusIs200t2016Tw, skodaSuperbCombiLk280]) {
      const full = recordDrive(spec, 100, 5, PADDLE_PEDALS, PADDLE_REQUESTS);
      const refused = full.requests.filter((r) => !r.ok);
      const accepted = full.requests.filter((r) => r.ok);
      expect(refused.length, spec.id).toBeGreaterThanOrEqual(2);
      expect(refused.some((r) => r.reason === 'Shift in progress') && refused.some((r) => r.reason === 'Over-rev protection'), spec.id).toBe(true);
      expect(full.shifts.length).toBe(accepted.length);
      // The same drive with only the accepted requests: identical frames, so identical sound.
      const only = recordDrive(spec, 100, 5, PADDLE_PEDALS, accepted.map((r) => ({ t: r.t, direction: r.direction })));
      expect(only.frames).toEqual(full.frames);
      const render = (frames: typeof full.frames) => {
        const mapper = new FrameMapper(soundProfile(spec));
        return renderVoice(spec, frames.map((f) => ({ t: f.t, controls: mapper.controls(f.frame, f.t) })), 5)[0];
      };
      expect(render(only.frames)).toEqual(render(full.frames));
    }
    for (const spec of [lexusIs200t2016Tw, skodaSuperbCombiLk280]) {
      const b = blips(spec, 'paddle-downshifts');
      expect(b.length).toBeGreaterThanOrEqual(3);
      for (const x of b) expect(x.riseDb, spec.id).toBeGreaterThan(3);
    }
  });
});

/** Half-order levels of a steady render (mono) relative to its strongest half order, and the median between-order floor, dB. */
function orderProfile(x: Float32Array, rpm: number): { level: (order: number) => number; floorDb: number } {
  const { power, binHz } = powerSpectrum(x);
  const h = rpm / 60;
  const peak = (hz: number) => {
    let m = 0;
    for (let i = Math.max(1, Math.round((hz - 3) / binHz)); i <= Math.round((hz + 3) / binHz); i++) m = Math.max(m, power[i]);
    return m;
  };
  const orders = Array.from({ length: 24 }, (_, k) => 0.5 * (k + 1)).filter((o) => o * h < 3000);
  const top = Math.max(...orders.map((o) => peak(o * h)));
  const between = orders.map((o) => (o + 0.25) * h).filter((hz) => hz > 80 && hz < 3000).map((hz) => {
    const bins: number[] = [];
    for (let i = Math.round((hz - 0.1 * h) / binHz); i <= Math.round((hz + 0.1 * h) / binHz); i++) bins.push(power[i]);
    return bins.sort((a, b) => a - b)[Math.floor(bins.length / 2)];
  }).sort((a, b) => a - b);
  return { level: (o) => 10 * Math.log10(peak(o * h) / top), floorDb: 10 * Math.log10(between[Math.floor(between.length / 2)] / top) };
}

/** Render a voicing (optionally modified) through the controls of a scripted scenario, with the car's trim. */
function renderWith(spec: VehicleSpec, voicing: Voicing, id: ScenarioId) {
  const sc = scenario(spec, id);
  const mapper = new FrameMapper(soundProfile(spec));
  const timeline = sc.frames.map((f) => ({ t: f.t, controls: mapper.controls(f.frame, f.t) }));
  const out = renderTimeline(createSynth(voicing, RATE, seedFor(voicingKey(spec))), timeline, sc.durationS, RATE);
  applyGainDb(out, loudnessTrimDb(spec));
  return { sc, audio: out };
}

describe('rev range: high-rpm howl (LFA, Huracán) and the load-opened flap (TT RS)', () => {
  const byId = (id: string) => PLAYABLE.find((s) => s.id === id)!;
  const LFA = byId('2012-lexus-lfa-us-coupe-rwd-6amt');
  const HURACAN = byId('2018-lamborghini-huracan-performante-lp-640-4-us-coupe-awd-7dct');
  const TTRS = byId('2018-audi-tt-rs-coupe-us-coupe-awd-7dct');
  const engine = (spec: VehicleSpec) => voicingFor(spec) as EngineVoicing;
  /** The same voicing without one tuning field. */
  const without = (v: EngineVoicing, key: 'howl' | 'flap'): EngineVoicing => {
    const copy = { ...v };
    delete copy[key];
    return copy;
  };
  const steadyMono = (spec: VehicleSpec, v: Voicing, c: Partial<Controls>) =>
    mono(renderTimeline(createSynth(v, RATE, seedFor(voicingKey(spec))), steady(c, 1.9), 1.9, RATE)).subarray(Math.round(0.5 * RATE));

  it.each([[LFA, 0.94], [HURACAN, 0.94]] as const)('%s howls near the red line at full load: tonal, with the bank order next to the firing order', (spec, at) => {
    const v = engine(spec);
    const rpm = at * v.redlineRpm;
    const full = orderProfile(steadyMono(spec, v, { rpm, throttle: 1, map: v.maxMapBar }), rpm);
    // Without the tuning (same cylinders) the intake roar and flow noise fill the gaps between the orders.
    const untuned = without(v, 'howl');
    const plain = orderProfile(steadyMono(spec, untuned, { rpm, throttle: 1, map: v.maxMapBar }), rpm);
    expect(full.floorDb, spec.id).toBeLessThan(-33);
    expect(full.floorDb, spec.id).toBeLessThan(plain.floorDb - 5);
    // A V10's bank order (2.5) and firing order (5) lead; the half orders between them are heard too.
    expect(Math.max(full.level(2.5), full.level(5)), spec.id).toBeCloseTo(0, 5);
    expect(Math.min(full.level(2.5), full.level(5)), spec.id).toBeGreaterThan(-6);
    expect(full.level(3.5), spec.id).toBeGreaterThan(-30);
  });

  it('the howl needs load: at the same rpm, part throttle renders as the untuned voice would within 1 LU', () => {
    for (const spec of [LFA, HURACAN]) {
      const v = engine(spec);
      const untuned = without(v, 'howl');
      const c = { rpm: 0.9 * v.redlineRpm, throttle: 0.12, map: 0.32 };
      const a = integratedLoudness([steadyMono(spec, v, c)], RATE);
      const b = integratedLoudness([steadyMono(spec, untuned, c)], RATE);
      expect(Math.abs(a - b), spec.id).toBeLessThan(1);
    }
  });

  it('TT RS: the flap opens under load at low rpm and adds its 550–850 Hz resonance; the light roll-on and the low-rpm cruise in the same gear are unchanged', () => {
    const v = engine(TTRS);
    const closed = without(v, 'flap');
    expect(v.flap).toBeDefined();
    // Same gear (3rd), same rpm window (1,900–2,800 rpm), light vs heavy pedal.
    const window = (sc: ReturnType<typeof scenario>) => {
      const inBand = sc.frames.filter((f) => f.t > 1 && f.frame.rpm >= 1900 && f.frame.rpm <= 2800);
      return [inBand[0].t, inBand[inBand.length - 1].t] as const;
    };
    const share = (id: ScenarioId, voicing: Voicing) => {
      const { sc, audio } = renderWith(TTRS, voicing, id);
      return bandShareDb(slice(mono(audio), ...window(sc)), 550, 850);
    };
    const heavy = share('rollon-heavy', v);
    const light = share('rollon-light', v);
    const heavyClosed = share('rollon-heavy', closed);
    const lightClosed = share('rollon-light', closed);
    expect(heavy - heavyClosed).toBeGreaterThan(5);
    expect(heavy - light).toBeGreaterThan(lightClosed - heavyClosed + 6);
    for (const id of ['rollon-light', 'low-cruise', 'idle'] as const) {
      expect(renderWith(TTRS, v, id).audio[0], id).toEqual(renderWith(TTRS, closed, id).audio[0]);
    }
  });

  it('only the batch carries the tuning: every other voice (owner cars included) has no howl or flap', () => {
    const tuned = PLAYABLE.filter((s) => {
      const v = voicingFor(s);
      return v.kind === 'engine' && (v.howl || v.flap);
    }).map((s) => s.id).sort();
    expect(tuned).toEqual([LFA.id, HURACAN.id, TTRS.id].sort());
    for (const spec of [lexusIs200t2016Tw, skodaSuperbCombiLk280]) {
      const v = voicingFor(spec) as EngineVoicing;
      expect(v.howl === undefined && v.flap === undefined, spec.id).toBe(true);
    }
  });
});

describe('voice start, limiter, electric shifts and steps', () => {
  it('starts a voice at the current car state: no sweep up from 0 rpm', () => {
    const v = voicingFor(lexusIs200t2016Tw);
    const run = steady({ rpm: 5000, throttle: 1, map: 2.1 }, 1);
    const [l] = renderTimeline(createSynth(v, RATE, 3), run, 1, RATE);
    const early = rolloffHz(l.subarray(0, RATE * 0.08));
    const settled = rolloffHz(l.subarray(RATE * 0.5, RATE * 0.58));
    expect(early / settled).toBeGreaterThan(0.75);
    const motor = renderTimeline(createSynth(voicingFor(PLAYABLE.find((s) => s.electric)!), RATE, 3), steady({ rpm: 12000, throttle: 1, power: 1, map: 1 }, 1), 1, RATE)[0];
    expect(rolloffHz(motor.subarray(0, RATE * 0.08)) / rolloffHz(motor.subarray(RATE * 0.5, RATE * 0.58))).toBeGreaterThan(0.75);
  });

  it('holds the master output under −1 dBTP (4× oversampled) and passes quiet audio unchanged', () => {
    const n = RATE;
    const l = Float32Array.from({ length: n }, (_, i) => 2.2 * Math.sin((2 * Math.PI * 997 * i) / RATE) * (i % 9000 < 4500 ? 1 : 0.2) + 0.4 * Math.sin(i * 1.7));
    const r = Float32Array.from(l, (v, i) => v * 0.8 + 0.3 * Math.sin(i * 2.3));
    const limiter = new TruePeakLimiter(RATE);
    limiter.process(l, r, 0, n);
    // 4× oversampling with a windowed-sinc interpolator (64 taps), as a true-peak meter does.
    const truePeak = (x: Float32Array) => {
      let peak = 0;
      for (let i = 32; i < x.length - 32; i++) {
        for (let k = 0; k < 4; k++) {
          const frac = k / 4;
          let v = 0;
          for (let j = -31; j <= 32; j++) {
            const t = j - frac;
            const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
            const w = 0.5 + 0.5 * Math.cos((Math.PI * t) / 33);
            v += x[i + j] * sinc * w;
          }
          peak = Math.max(peak, Math.abs(v));
        }
      }
      return 20 * Math.log10(peak);
    };
    expect(truePeak(l.subarray(RATE * 0.1, RATE * 0.4))).toBeLessThanOrEqual(-1);
    expect(truePeak(r.subarray(RATE * 0.1, RATE * 0.4))).toBeLessThanOrEqual(-1);
    const quiet = Float32Array.from({ length: 4096 }, (_, i) => 0.3 * Math.sin(i * 0.05));
    const q = new TruePeakLimiter(RATE);
    const ql = quiet.slice();
    const qr = quiet.slice();
    q.process(ql, qr, 0, ql.length);
    const d = q.latency;
    for (let i = d; i < ql.length; i++) expect(ql[i]).toBeCloseTo(quiet[i - d], 6);
  });

  it('Taycan: the rear two-speed shift dips the motor and takes up; single-speed cars never shift', () => {
    const taycan = PLAYABLE.find((s) => s.id.includes('taycan'))!;
    const mapper = new FrameMapper(soundProfile(taycan));
    const c = mapper.controls({ rpm: 9000, throttle: 1, boostBar: 0, gear: 2, powerKw: 400, shift: { from: 1, to: 2, elapsedS: 0.05, durationS: 0.25 } }, 0);
    expect(c).toMatchObject({ shiftFrom: 1, shiftTo: 2 });
    const t: TimedControls[] = [
      { t: 0, controls: { ...IDLE_CONTROLS, rpm: 9000, throttle: 1, power: 0.8, map: 1 } },
      { t: 0.6, controls: { ...IDLE_CONTROLS, rpm: 9000, throttle: 1, power: 0.8, map: 1, shift: 0, shiftFrom: 1, shiftTo: 2, shiftDuration: 0.3 } },
    ];
    const env = envelopeDb(renderVoice(taycan, t, 1)[0], 0.02);
    const before = env.slice(20, 29).reduce((a, b) => a + b, 0) / 9;
    expect(Math.min(...env.slice(30, 45))).toBeLessThan(before - 3);
    const single = new FrameMapper(soundProfile(PLAYABLE.find((s) => s.id.includes('plaid'))!));
    expect(single.controls({ rpm: 9000, throttle: 1, boostBar: 0, gear: 1, shift: { from: 1, to: 2, elapsedS: 0, durationS: 0.2 } }, 0).shift).toBe(-1);
  });

  it('Ioniq 5 N e-Shift: the simulated engine load follows motor power', () => {
    const ioniq = PLAYABLE.find((s) => s.electric?.virtualShift)!;
    const mapper = new FrameMapper(soundProfile(ioniq, true));
    const full = mapper.controls({ rpm: 5000, throttle: 1, boostBar: -0.66, gear: 3, powerKw: ioniq.electric!.systemPowerKw }, 0);
    const lift = mapper.controls({ rpm: 5000, throttle: 0, boostBar: -0.66, gear: 3, powerKw: 0 }, 0.1);
    expect(full.map).toBeGreaterThan(2);
    expect(lift.map).toBeCloseTo(0.3, 3);
  });
});

describe('voicing and frames', () => {
  it('voices every playable car, with its own family for the owner cars', () => {
    for (const spec of PLAYABLE) {
      const v = voicingFor(spec);
      expect(v.kind).toBe(spec.electric ? 'motor' : 'engine');
      if (v.kind === 'engine') {
        expect(v.slots.length).toBe(soundProfile(spec).cylinders);
        expect(v.slots.every((s) => s.phase >= 0 && s.phase < 1)).toBe(true);
      }
    }
    const lexus = voicingFor(lexusIs200t2016Tw);
    const skoda = voicingFor(skodaSuperbCombiLk280);
    expect(isOwnerVoiced(lexusIs200t2016Tw.id) && isOwnerVoiced(skodaSuperbCombiLk280.id)).toBe(true);
    expect(lexus.kind === 'engine' && lexus.gearbox.handoff).toBe('converter');
    expect(skoda.kind === 'engine' && skoda.gearbox.handoff).toBe('dual-clutch');
    const ioniq = PLAYABLE.find((s) => s.electric?.virtualShift)!;
    expect(voicingFor(ioniq, true)).toMatchObject({ kind: 'engine', gearbox: { handoff: 'dual-clutch' } });
  });

  it('maps live shifts, infers playback shifts at the playback speed, and sanitizes values', () => {
    const live = new FrameMapper(soundProfile(lexusIs200t2016Tw));
    const c = live.controls({ rpm: 3000, throttle: 0.5, boostBar: 0.4, gear: 3, shift: { from: 4, to: 3, elapsedS: 0.1, durationS: 0.4 } }, 0);
    expect(c).toMatchObject({ rpm: 3000, throttle: 0.5, shift: 0.25, shiftFrom: 4, shiftTo: 3, shiftDuration: 0.4 });
    expect(c.map).toBeCloseTo(1.413, 3);

    const playback = new FrameMapper(soundProfile(skodaSuperbCombiLk280), 4);
    playback.controls({ rpm: 6000, throttle: 1, boostBar: 1.2, gear: 1 }, 0);
    const up = playback.controls({ rpm: 4000, throttle: 1, boostBar: 1.2, gear: 2 }, 1);
    expect(up).toMatchObject({ shift: 0, shiftFrom: 1, shiftTo: 2 });
    expect(up.shiftDuration).toBeCloseTo(0.16 / 4, 6);
    expect(playback.controls({ rpm: 4100, throttle: 1, boostBar: 1.2, gear: 2 }, 1.05).shift).toBe(-1);

    // Civic CVT: smooth operation only moves the displayed step (no shift); a step from the program or a paddle shifts.
    const civic = PLAYABLE.find((s) => s.transmission.type === 'cvt' && s.transmission.cvt!.stepThrottle <= 1)!;
    const smooth = new FrameMapper(soundProfile(civic));
    smooth.controls({ rpm: 3000, throttle: 0.4, boostBar: 0, gear: 1, shift: null, cvtStep: false }, 0);
    expect(smooth.controls({ rpm: 3000, throttle: 0.4, boostBar: 0, gear: 2, shift: null, cvtStep: false }, 0.1).shift).toBe(-1);
    const stepping = new FrameMapper(soundProfile(civic));
    stepping.controls({ rpm: 6200, throttle: 1, boostBar: 0, gear: 1, shift: null, cvtStep: true }, 0);
    expect(stepping.controls({ rpm: 5000, throttle: 1, boostBar: 0, gear: 2, shift: null, cvtStep: true }, 0.1)).toMatchObject({ shift: 0, shiftFrom: 1, shiftTo: 2 });
    // A power-split e-CVT without a step program (Prius) never shifts, even in playback.
    const prius = new FrameMapper(soundProfile(PLAYABLE.find((s) => s.transmission.type === 'cvt' && s.transmission.cvt!.stepThrottle > 1)!));
    prius.controls({ rpm: 3000, throttle: 1, boostBar: 0, gear: 1 }, 0);
    expect(prius.controls({ rpm: 3000, throttle: 1, boostBar: 0, gear: 2 }, 0.1).shift).toBe(-1);

    const bad = live.controls({ rpm: Number.NaN, throttle: 4, boostBar: Number.NaN, gear: 1, shift: null }, 0);
    expect(bad).toMatchObject({ rpm: 0, throttle: 1, map: 0.3, shift: -1 });
  });
});
