/**
 * Browser side of the rev-range voice review (see voices.mjs). Renders, through OfflineAudioContext, the app's
 * AudioWorklet voice, its loudness trim and the master bus (ambience, true-peak limiter):
 *   - "after": the working tree (src/audio)
 *   - "before": the base commit's src/audio, copied by voices.mjs into ./legacy-base/audio
 * from identical simulator frames (the working tree's VehicleSimulator, so physics and shift timing are shared).
 * Also measures, from the final output, half-order levels and the between-order floor by rpm band, band shares,
 * and draws a spectrogram with the engine-speed trace.
 */
import { PLAYABLE } from '../../src/data/catalog';
import { loudnessTrimDb } from '../../src/audio/calibration';
import { integratedLoudness, truePeakDb } from '../../src/audio/loudness';
import { soundProfile } from '../../src/audio/profile';
import { seedFor } from '../../src/audio/render';
import { scenario, type VoiceScenarioId } from '../../src/audio/scenarios';
import type { SoundFrame } from '../../src/audio/frames';
import { createBus, loadVoiceProcessor, PowertrainVoice } from '../../src/audio/voice';
import { voicingFor, voicingKey } from '../../src/audio/voicing';
// @ts-expect-error copied from the base commit by voices.mjs
import * as baseCalibration from './legacy-base/audio/calibration';
// @ts-expect-error copied from the base commit by voices.mjs
import * as baseProfile from './legacy-base/audio/profile';
// @ts-expect-error copied from the base commit by voices.mjs
import * as baseVoice from './legacy-base/audio/voice';
// @ts-expect-error copied from the base commit by voices.mjs
import * as baseVoicing from './legacy-base/audio/voicing';
// @ts-expect-error copied from the base commit by voices.mjs
import * as baseRender from './legacy-base/audio/render';

type Impl = 'before' | 'after';
const RATE = 48000;
const IMPL = {
  after: { loudnessTrimDb, soundProfile, seedFor, createBus, loadVoiceProcessor, PowertrainVoice, voicingFor, voicingKey },
  before: { ...baseCalibration, ...baseProfile, ...baseRender, ...baseVoice, ...baseVoicing },
} as const;

function specOf(id: string) {
  const spec = PLAYABLE.find((s) => s.id === id);
  if (!spec) throw new Error(`unknown car ${id}`);
  return spec;
}

/** One car's frames through one implementation: [pre-limiter mix, final output]. */
async function render(id: string, frames: { t: number; frame: SoundFrame }[], durationS: number, impl: Impl) {
  const m = IMPL[impl];
  const spec = specOf(id);
  const ctx = new OfflineAudioContext(4, Math.ceil(durationS * RATE), RATE);
  if (!(await m.loadVoiceProcessor(ctx))) throw new Error('AudioWorklet unavailable');
  const merger = ctx.createChannelMerger(4);
  merger.connect(ctx.destination);
  const post = ctx.createChannelSplitter(2);
  const pre = ctx.createChannelSplitter(2);
  post.connect(merger, 0, 2);
  post.connect(merger, 1, 3);
  pre.connect(merger, 0, 0);
  pre.connect(merger, 1, 1);
  const bus = m.createBus(ctx, true, post);
  bus.preLimiter.connect(pre);
  const voice = new m.PowertrainVoice(ctx, bus, m.voicingFor(spec), m.soundProfile(spec), {
    trimDb: m.loudnessTrimDb(spec), seed: m.seedFor(m.voicingKey(spec)), initial: frames[0]?.frame,
  });
  const quantum = 128 / RATE;
  const byQuantum = new Map<number, SoundFrame[]>();
  for (const { t, frame } of frames) {
    const q = Math.round(t / quantum);
    if (q * quantum >= durationS) continue;
    byQuantum.set(q, [...(byQuantum.get(q) ?? []), frame]);
  }
  for (const [q, list] of byQuantum) {
    if (q === 0) {
      list.forEach((f) => voice.update(f));
      continue;
    }
    void ctx.suspend(q * quantum).then(() => {
      list.forEach((f) => voice.update(f));
      void ctx.resume();
    });
  }
  const b = await ctx.startRendering();
  return { pre: [b.getChannelData(0), b.getChannelData(1)] as const, post: [b.getChannelData(2), b.getChannelData(3)] as const };
}

function wavBase64([l, r]: readonly [Float32Array, Float32Array]): string {
  const n = l.length;
  const bytes = new Uint8Array(44 + n * 4);
  const view = new DataView(bytes.buffer);
  const text = (o: number, s: string) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + n * 4, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true); view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 4, true); view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    view.setInt16(44 + i * 4, Math.max(-32768, Math.min(32767, Math.round(l[i] * 32767))), true);
    view.setInt16(46 + i * 4, Math.max(-32768, Math.min(32767, Math.round(r[i] * 32767))), true);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** In-place radix-2 FFT, returns power of bins 0..n/2. */
function power(block: Float64Array): Float64Array {
  const n = block.length;
  const re = block;
  const im = new Float64Array(n);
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
        const wr = Math.cos(a * k), wi = Math.sin(a * k);
        const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k + len / 2] = re[i + k] - xr;
        im[i + k + len / 2] = im[i + k] - xi;
        re[i + k] += xr;
        im[i + k] += xi;
      }
    }
  }
  const p = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

/** Short-time power spectra of the mono mix (Hann). */
function stft(x: Float32Array, n: number, hop: number) {
  const win = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  const cols: { t: number; p: Float64Array }[] = [];
  for (let s = 0; s + n <= x.length; s += hop) {
    const b = new Float64Array(n);
    for (let i = 0; i < n; i++) b[i] = x[s + i] * win[i];
    cols.push({ t: (s + n / 2) / RATE, p: power(b) });
  }
  return { cols, binHz: RATE / n };
}

const rpmAt = (frames: { t: number; frame: SoundFrame }[], t: number) => {
  let i = 0;
  while (i + 1 < frames.length && frames[i + 1].t <= t) i++;
  return frames[i].frame.rpm;
};
const db = (x: number) => 10 * Math.log10(x + 1e-30);

/**
 * Half-order levels (re the strongest half order of each analysis frame) and the median between-order floor,
 * averaged over frames whose engine speed is inside each band and whose pedal is above `minThrottle`.
 */
function orderBands(mono: Float32Array, frames: { t: number; frame: SoundFrame }[], bands: [number, number][], minThrottle: number) {
  const { cols, binHz } = stft(mono, 8192, 1024);
  return bands.map(([lo, hi]) => {
    const orders = Array.from({ length: 16 }, (_, k) => 0.5 * (k + 1));
    const sums = new Array(orders.length).fill(0);
    let floor = 0;
    let count = 0;
    for (const { t, p } of cols) {
      const rpm = rpmAt(frames, t);
      const thr = frames.reduce((a, f) => (f.t <= t ? f.frame.throttle : a), 0);
      if (rpm < lo || rpm >= hi || thr < minThrottle) continue;
      const h = rpm / 60;
      const lv = orders.map((o) => {
        let m = 0;
        for (let i = Math.floor(((o - 0.12) * h) / binHz); i <= Math.ceil(((o + 0.12) * h) / binHz); i++) m = Math.max(m, p[i]);
        return db(m);
      });
      const top = Math.max(...lv);
      const mids = orders.map((o) => (o + 0.25) * h).filter((hz) => hz > 80 && hz < 3000).map((hz) => db(p[Math.round(hz / binHz)])).sort((a, b) => a - b);
      lv.forEach((v, i) => (sums[i] += v - top));
      floor += mids[Math.floor(mids.length / 2)] - top;
      count++;
    }
    return { band: [lo, hi], frames: count, floorDb: count ? floor / count : null, orders: Object.fromEntries(orders.map((o, i) => [o, count ? +(sums[i] / count).toFixed(1) : null])) };
  });
}

/** Share of 60 Hz–8 kHz energy in a band over a time window, dB. */
function bandShare(mono: Float32Array, t0: number, t1: number, from: number, to: number) {
  const { cols, binHz } = stft(mono.subarray(Math.round(t0 * RATE), Math.round(t1 * RATE)), 8192, 2048);
  let band = 0, total = 0;
  for (const { p } of cols) for (let i = Math.ceil(60 / binHz); i <= Math.floor(8000 / binHz); i++) {
    total += p[i];
    if (i * binHz >= from && i * binHz <= to) band += p[i];
  }
  return db(band) - db(total);
}

const MAGMA = [[0, 0, 4], [28, 16, 68], [79, 18, 123], [129, 37, 129], [181, 54, 122], [229, 80, 100], [251, 135, 97], [254, 194, 135], [252, 253, 191]];
function colour(v: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, v)) * (MAGMA.length - 1);
  const i = Math.min(MAGMA.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((k) => Math.round(MAGMA[i][k] * (1 - f) + MAGMA[i + 1][k] * f)) as [number, number, number];
}

/** Before/after spectrograms (0–fmax Hz, 60 dB range re the louder of the two) with the engine-speed trace, as a JPEG data URL. */
function spectrogram(panels: { title: string; mono: Float32Array }[], frames: { t: number; frame: SoundFrame }[], fmax: number, title: string): string {
  const W = 960, H = 260, top = 58, left = 58, gap = 44, bottom = 120;
  const canvas = document.createElement('canvas');
  canvas.width = left + W + 20;
  canvas.height = top + panels.length * (H + gap) + bottom;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.font = '15px sans-serif';
  g.fillStyle = '#111';
  g.fillText(title, left, 22);
  const specs = panels.map((p) => stft(p.mono, 4096, 256));
  const binsMax = Math.floor(fmax / specs[0].binHz);
  let peak = -Infinity;
  for (const s of specs) for (const c of s.cols) for (let i = 1; i <= binsMax; i++) peak = Math.max(peak, db(c.p[i]));
  const duration = Math.max(...frames.map((f) => f.t));
  panels.forEach((panel, k) => {
    const y0 = top + k * (H + gap);
    const s = specs[k];
    const img = g.createImageData(W, H);
    for (let x = 0; x < W; x++) {
      const col = s.cols[Math.min(s.cols.length - 1, Math.floor((x / W) * s.cols.length))];
      for (let y = 0; y < H; y++) {
        const bin = Math.max(1, Math.round(((H - 1 - y) / H) * binsMax));
        const [r, gg, b] = colour((db(col.p[bin]) - (peak - 60)) / 60);
        const o = (y * W + x) * 4;
        img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, left, y0);
    g.fillStyle = '#111';
    g.font = '13px sans-serif';
    g.fillText(panel.title, left, y0 - 6);
    for (let hz = 0; hz <= fmax; hz += fmax >= 2500 ? 500 : 250) {
      const y = y0 + H - (hz / fmax) * H;
      g.fillText(`${hz}`, 8, y + 4);
      g.fillRect(left - 4, y, 4, 1);
    }
  });
  // Engine speed under the panels.
  const y0 = top + panels.length * (H + gap) - 10;
  const rmax = Math.max(...frames.map((f) => f.frame.rpm)) * 1.05;
  g.strokeStyle = '#1f5fbf';
  g.lineWidth = 2;
  g.beginPath();
  frames.forEach((f, i) => {
    const x = left + (f.t / duration) * W;
    const y = y0 + 90 - (f.frame.rpm / rmax) * 90;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  g.stroke();
  g.strokeStyle = '#999';
  g.lineWidth = 1;
  g.beginPath();
  frames.forEach((f, i) => {
    const x = left + (f.t / duration) * W;
    const y = y0 + 90 - f.frame.throttle * 90;
    if (i) g.lineTo(x, y);
    else g.moveTo(x, y);
  });
  g.stroke();
  g.fillStyle = '#111';
  g.fillText(`engine speed (blue, 0–${Math.round(rmax)} rpm) · pedal (grey, 0–100 %) · time 0–${duration.toFixed(1)} s · Hz on the left`, left, y0 + 108);
  return canvas.toDataURL('image/jpeg', 0.85);
}

const monoOf = ([l, r]: readonly [Float32Array, Float32Array]) => Float32Array.from(l, (v, i) => 0.5 * (v + r[i]));

const review = {
  /** One voice scenario through both implementations: WAVs, levels, sample-level difference and measures. */
  async compare(id: string, scenarioId: VoiceScenarioId, opts: { bands?: [number, number][]; minThrottle?: number; share?: { from: number; to: number; rpm: [number, number] }; fmax?: number; picture?: boolean }) {
    const spec = specOf(id);
    const sc = scenario(spec, scenarioId);
    const frames = sc.frames.map((f) => ({ t: f.t, frame: f.frame }));
    const out: Record<string, unknown> = { title: sc.title, durationS: sc.durationS, shifts: sc.shifts, rpm: [Math.round(frames[0].frame.rpm), Math.round(Math.max(...frames.map((f) => f.frame.rpm)))] };
    const monos: Partial<Record<Impl, Float32Array>> = {};
    const posts: Partial<Record<Impl, readonly [Float32Array, Float32Array]>> = {};
    for (const impl of ['before', 'after'] as const) {
      const r = await render(id, frames, sc.durationS, impl);
      const mono = monoOf(r.post);
      monos[impl] = mono;
      posts[impl] = r.post;
      const res: Record<string, unknown> = {
        wav: wavBase64(r.post),
        preLimiterLufs: +integratedLoudness([...r.pre], RATE).toFixed(2),
        outputTruePeakDb: +truePeakDb([...r.post]).toFixed(2),
      };
      if (opts.bands) res.orderBands = orderBands(mono, frames, opts.bands, opts.minThrottle ?? 0.9);
      if (opts.share) {
        const inBand = frames.filter((f) => f.t > 1 && f.frame.rpm >= opts.share!.rpm[0] && f.frame.rpm <= opts.share!.rpm[1]);
        if (inBand.length > 2) res.bandShareDb = +bandShare(mono, inBand[0].t, inBand[inBand.length - 1].t, opts.share.from, opts.share.to).toFixed(1);
      }
      out[impl] = res;
    }
    let diff = 0;
    for (let c = 0; c < 2; c++) for (let i = 0; i < posts.before![c].length; i++) diff = Math.max(diff, Math.abs(posts.before![c][i] - posts.after![c][i]));
    out.maxSampleDifference = diff;
    if (opts.picture) {
      out.image = spectrogram([{ title: 'before (base)', mono: monos.before! }, { title: 'after', mono: monos.after! }], frames, opts.fmax ?? 3000, `${spec.shortName}: ${sc.title}`);
    }
    return out;
  },
};

Object.assign(window, { review });
document.body.dataset.ready = 'true';
