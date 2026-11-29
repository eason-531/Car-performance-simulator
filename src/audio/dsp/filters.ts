/**
 * Small, allocation-free DSP building blocks shared by the engine and motor
 * synthesizers. Everything runs per sample on plain numbers so the same code
 * renders in an AudioWorklet, a ScriptProcessor fallback and Node tests.
 */

const TAU = 2 * Math.PI;

export type BiquadKind = 'lowpass' | 'highpass' | 'bandpass' | 'peaking' | 'lowshelf' | 'highshelf';

/** RBJ-cookbook biquad, transposed direct form II. */
export class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private z1 = 0;
  private z2 = 0;

  constructor(
    private readonly sampleRate: number,
    readonly kind: BiquadKind,
    frequency: number,
    q = 0.707,
    gainDb = 0,
  ) {
    this.set(frequency, q, gainDb);
  }

  set(frequency: number, q = 0.707, gainDb = 0): void {
    const f = Math.min(Math.max(frequency, 10), this.sampleRate * 0.45);
    const w = (TAU * f) / this.sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * Math.max(q, 0.05));
    const a = 10 ** (gainDb / 40);
    let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
    switch (this.kind) {
      case 'lowpass':
        b1 = 1 - cos;
        b0 = b2 = b1 / 2;
        a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'highpass':
        b1 = -(1 + cos);
        b0 = b2 = (1 + cos) / 2;
        a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'bandpass':
        // Constant 0 dB peak gain.
        b0 = alpha; b1 = 0; b2 = -alpha;
        a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
        break;
      case 'peaking':
        b0 = 1 + alpha * a; b1 = -2 * cos; b2 = 1 - alpha * a;
        a0 = 1 + alpha / a; a1 = -2 * cos; a2 = 1 - alpha / a;
        break;
      case 'lowshelf': {
        const s = 2 * Math.sqrt(a) * alpha;
        b0 = a * (a + 1 - (a - 1) * cos + s);
        b1 = 2 * a * (a - 1 - (a + 1) * cos);
        b2 = a * (a + 1 - (a - 1) * cos - s);
        a0 = a + 1 + (a - 1) * cos + s;
        a1 = -2 * (a - 1 + (a + 1) * cos);
        a2 = a + 1 + (a - 1) * cos - s;
        break;
      }
      case 'highshelf': {
        const s = 2 * Math.sqrt(a) * alpha;
        b0 = a * (a + 1 + (a - 1) * cos + s);
        b1 = -2 * a * (a - 1 + (a + 1) * cos);
        b2 = a * (a + 1 + (a - 1) * cos - s);
        a0 = a + 1 - (a - 1) * cos + s;
        a1 = 2 * (a - 1 - (a + 1) * cos);
        a2 = a + 1 - (a - 1) * cos - s;
        break;
      }
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = a1 / a0;
    this.a2 = a2 / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  reset(): void {
    this.z1 = this.z2 = 0;
  }
}

/** One-pole low-pass (6 dB/oct). */
export class OnePole {
  private a = 1;
  y = 0;
  constructor(private readonly sampleRate: number, frequency: number) {
    this.set(frequency);
  }
  set(frequency: number): void {
    this.a = 1 - Math.exp((-TAU * Math.min(frequency, this.sampleRate * 0.45)) / this.sampleRate);
  }
  process(x: number): number {
    this.y += this.a * (x - this.y);
    return this.y;
  }
}

/** First-order high-pass (radiation from an open pipe end / DC removal). */
export class OnePoleHighpass {
  private r = 0;
  private x1 = 0;
  private y1 = 0;
  constructor(sampleRate: number, frequency: number) {
    this.r = Math.exp((-TAU * frequency) / sampleRate);
  }
  process(x: number): number {
    const y = x - this.x1 + this.r * this.y1;
    this.x1 = x;
    this.y1 = y;
    return y;
  }
}

/**
 * Feedback comb with a damped loop: a pipe whose round trip takes `delayS`.
 * Positive feedback models a closed-end reflection, negative an open end.
 * The resonances stay fixed while engine harmonics sweep through them,
 * which is what makes a pulse train sound like gas in a pipe.
 */
export class PipeComb {
  private readonly buffer: Float32Array;
  private index = 0;
  private damp = 0;
  private readonly dampA: number;
  constructor(sampleRate: number, delayS: number, private readonly feedback: number, dampingHz = 3500) {
    this.buffer = new Float32Array(Math.max(2, Math.round(delayS * sampleRate)));
    this.dampA = 1 - Math.exp((-TAU * dampingHz) / sampleRate);
  }
  process(x: number): number {
    const delayed = this.buffer[this.index];
    this.damp += this.dampA * (delayed - this.damp);
    const y = x + this.feedback * this.damp;
    this.buffer[this.index] = y;
    if (++this.index >= this.buffer.length) this.index = 0;
    return y;
  }
}

/** Fixed fractional delay line (linear interpolation) for stereo offsets. */
export class Delay {
  private readonly buffer: Float32Array;
  private index = 0;
  private readonly whole: number;
  private readonly frac: number;
  constructor(sampleRate: number, delayS: number) {
    const d = Math.max(0, delayS * sampleRate);
    this.whole = Math.floor(d);
    this.frac = d - this.whole;
    this.buffer = new Float32Array(this.whole + 2);
  }
  process(x: number): number {
    const n = this.buffer.length;
    this.buffer[this.index] = x;
    const i0 = (this.index - this.whole + n) % n;
    const i1 = (i0 - 1 + n) % n;
    const y = this.buffer[i0] * (1 - this.frac) + this.buffer[i1] * this.frac;
    if (++this.index >= n) this.index = 0;
    return y;
  }
}

/** Per-sample exponential smoothing toward a target with a time constant. */
export function smoothingCoeff(sampleRate: number, tauS: number): number {
  return 1 - Math.exp(-1 / (Math.max(tauS, 1e-5) * sampleRate));
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Smooth bump centred on `c` with half-width `w` (raised cosine), 0 outside. */
export function bell(x: number, c: number, w: number): number {
  const d = Math.abs(x - c) / w;
  return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d);
}
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
