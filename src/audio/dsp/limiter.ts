/**
 * Look-ahead true-peak limiter for the master bus (stereo-linked).
 *
 * Inter-sample peaks are estimated with Catmull-Rom interpolation at ¼, ½ and
 * ¾ between samples. The gain needed for each estimate is held for 2L+4
 * samples (sliding minimum), averaged over L samples (a smooth attack that is
 * complete before the peak leaves the look-ahead delay of L+2 samples) and
 * released exponentially. Below the ceiling the signal passes untouched
 * apart from the delay.
 */
export const LIMITER_CEILING_DBTP = -1;
/** Internal ceiling, a little under −1 dBTP so 4×-oversampled true-peak meters read ≤ −1 dBTP. */
const INTERNAL_CEILING_DB = -1.35;

export class TruePeakLimiter {
  private readonly ceiling: number;
  private readonly lookahead: number;
  private readonly holdLen: number;
  private readonly delayL: Float32Array;
  private readonly delayR: Float32Array;
  private delayIndex = 0;
  /** Last four input samples per channel, newest last. */
  private readonly histL = new Float64Array(4);
  private readonly histR = new Float64Array(4);
  /** Monotonic deque of (index, required gain) for the sliding minimum. */
  private readonly dequeIndex: Float64Array;
  private readonly dequeValue: Float64Array;
  private head = 0;
  private tail = 0;
  /** Box average of the held minimum. */
  private readonly box: Float64Array;
  private boxIndex = 0;
  private boxSum: number;
  private n = 0;
  private gain = 1;
  private readonly releaseK: number;
  /** Lowest gain applied since the last read (for meters and tests). */
  minGain = 1;

  constructor(sampleRate: number, releaseS = 0.08) {
    this.ceiling = 10 ** (INTERNAL_CEILING_DB / 20);
    this.lookahead = Math.max(8, Math.round(0.0015 * sampleRate));
    this.holdLen = 2 * this.lookahead + 4;
    this.delayL = new Float32Array(this.lookahead + 2);
    this.delayR = new Float32Array(this.lookahead + 2);
    const cap = this.holdLen + 2;
    this.dequeIndex = new Float64Array(cap);
    this.dequeValue = new Float64Array(cap);
    this.box = new Float64Array(this.lookahead).fill(1);
    this.boxSum = this.lookahead;
    this.releaseK = 1 - Math.exp(-1 / (releaseS * sampleRate));
  }

  /** Extra latency, samples. */
  get latency(): number {
    return this.lookahead + 2;
  }

  private static peakBetween(h: Float64Array): number {
    // Catmull-Rom through h[0..3]; the segment between h[1] and h[2].
    const p0 = h[0], p1 = h[1], p2 = h[2], p3 = h[3];
    let peak = Math.max(Math.abs(p1), Math.abs(p2));
    for (const t of [0.25, 0.5, 0.75]) {
      const t2 = t * t;
      const t3 = t2 * t;
      const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
      peak = Math.max(peak, Math.abs(v));
    }
    return peak;
  }

  /** Process two channels in place. */
  process(left: Float32Array, right: Float32Array, offset: number, count: number): void {
    const cap = this.dequeIndex.length;
    for (let i = offset; i < offset + count; i++) {
      const xl = left[i];
      const xr = right[i];
      const hl = this.histL;
      const hr = this.histR;
      hl[0] = hl[1]; hl[1] = hl[2]; hl[2] = hl[3]; hl[3] = xl;
      hr[0] = hr[1]; hr[1] = hr[2]; hr[2] = hr[3]; hr[3] = xr;
      const peak = Math.max(TruePeakLimiter.peakBetween(hl), TruePeakLimiter.peakBetween(hr), Math.abs(xl), Math.abs(xr));
      const need = peak > this.ceiling ? this.ceiling / peak : 1;

      // Sliding minimum over the hold window.
      const n = this.n++;
      while (this.tail !== this.head && this.dequeValue[(this.tail - 1 + cap) % cap] >= need) this.tail = (this.tail - 1 + cap) % cap;
      this.dequeIndex[this.tail] = n;
      this.dequeValue[this.tail] = need;
      this.tail = (this.tail + 1) % cap;
      while (this.dequeIndex[this.head] <= n - this.holdLen) this.head = (this.head + 1) % cap;
      const held = this.dequeValue[this.head];

      // Smooth attack (box average), exponential release.
      this.boxSum += held - this.box[this.boxIndex];
      this.box[this.boxIndex] = held;
      this.boxIndex = (this.boxIndex + 1) % this.lookahead;
      const target = Math.min(1, this.boxSum / this.lookahead);
      this.gain = target < this.gain ? target : this.gain + (target - this.gain) * this.releaseK;
      if (this.gain < this.minGain) this.minGain = this.gain;

      // Delay the audio so the gain is in place before the peak arrives.
      const d = this.delayIndex;
      const outL = this.delayL[d];
      const outR = this.delayR[d];
      this.delayL[d] = xl;
      this.delayR[d] = xr;
      this.delayIndex = (d + 1) % this.delayL.length;
      left[i] = outL * this.gain;
      right[i] = outR * this.gain;
    }
  }
}
