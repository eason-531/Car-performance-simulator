/**
 * ITU-R BS.1770-4 / EBU R128 loudness: K-weighting (high-shelf + RLB
 * high-pass, coefficients for any sample rate), 400 ms blocks with 75 %
 * overlap, absolute (−70 LUFS) and relative (−10 LU) gates. Used to level-match
 * every car's voice and to check the dynamics between idle, load and lift-off.
 */

function kWeightingCoefficients(fs: number) {
  // Pre-filter (head acoustics): high shelf.
  let f0 = 1681.974450955533;
  const g = 3.999843853973347;
  let q = 0.7071752369554196;
  let k = Math.tan((Math.PI * f0) / fs);
  const vh = 10 ** (g / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf = {
    b0: (vh + (vb * k) / q + k * k) / a0,
    b1: (2 * (k * k - vh)) / a0,
    b2: (vh - (vb * k) / q + k * k) / a0,
    a1: (2 * (k * k - 1)) / a0,
    a2: (1 - k / q + k * k) / a0,
  };
  // RLB weighting: high-pass.
  f0 = 38.13547087602444;
  q = 0.5003270373238773;
  k = Math.tan((Math.PI * f0) / fs);
  a0 = 1 + k / q + k * k;
  const highpass = { b0: 1, b1: -2, b2: 1, a1: (2 * (k * k - 1)) / a0, a2: (1 - k / q + k * k) / a0 };
  return [shelf, highpass];
}

function kWeight(samples: Float32Array, fs: number): Float64Array {
  const out = new Float64Array(samples.length);
  out.set(samples);
  for (const c of kWeightingCoefficients(fs)) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = c.b0 * x + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      out[i] = y;
    }
  }
  return out;
}

const toLufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);

/** Gated integrated loudness of one or two channels, LUFS (−Infinity for silence). */
export function integratedLoudness(channels: readonly Float32Array[], fs: number): number {
  const weighted = channels.map((c) => kWeight(c, fs));
  const block = Math.round(0.4 * fs);
  const step = Math.round(0.1 * fs);
  const length = weighted[0].length;
  const powers: number[] = [];
  for (let start = 0; start + block <= length; start += step) {
    let sum = 0;
    for (const w of weighted) {
      let s = 0;
      for (let i = start; i < start + block; i++) s += w[i] * w[i];
      sum += s / block;
    }
    powers.push(sum);
  }
  const absolute = powers.filter((p) => toLufs(p) > -70);
  if (absolute.length === 0) return -Infinity;
  const relativeGate = toLufs(absolute.reduce((a, b) => a + b, 0) / absolute.length) - 10;
  const gated = absolute.filter((p) => toLufs(p) > relativeGate);
  return toLufs(gated.reduce((a, b) => a + b, 0) / gated.length);
}

/** Loudest 400 ms (momentary) loudness, LUFS. */
export function maxMomentaryLoudness(channels: readonly Float32Array[], fs: number): number {
  const weighted = channels.map((c) => kWeight(c, fs));
  const block = Math.round(0.4 * fs);
  const step = Math.round(0.1 * fs);
  let best = -Infinity;
  for (let start = 0; start + block <= weighted[0].length; start += step) {
    let sum = 0;
    for (const w of weighted) {
      let s = 0;
      for (let i = start; i < start + block; i++) s += w[i] * w[i];
      sum += s / block;
    }
    best = Math.max(best, toLufs(sum));
  }
  return best;
}

/** Sample peak, dBFS. */
export function peakDb(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

/** 4× oversampling kernel: 48-tap windowed sinc per phase (BS.1770 true-peak style). */
const TP_TAPS = 24;
const TP_KERNEL = [0.25, 0.5, 0.75].map((frac) =>
  Float64Array.from({ length: 2 * TP_TAPS }, (_, j) => {
    const t = j - TP_TAPS + 1 - frac;
    const sinc = Math.abs(t) < 1e-12 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    return sinc * (0.5 + 0.5 * Math.cos((Math.PI * t) / (TP_TAPS + 1)));
  }),
);

/** True peak (4× oversampled), dBTP. */
export function truePeakDb(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const x of channels) {
    for (let i = 0; i < x.length; i++) {
      const a = Math.abs(x[i]);
      if (a > peak) peak = a;
      if (i < TP_TAPS - 1 || i + TP_TAPS >= x.length) continue;
      // Only look between samples that could matter (within 6 dB of the running peak).
      if (a < peak * 0.5 && Math.abs(x[i + 1]) < peak * 0.5) continue;
      for (const k of TP_KERNEL) {
        let v = 0;
        for (let j = 0; j < k.length; j++) v += x[i - TP_TAPS + 1 + j] * k[j];
        const m = Math.abs(v);
        if (m > peak) peak = m;
      }
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
