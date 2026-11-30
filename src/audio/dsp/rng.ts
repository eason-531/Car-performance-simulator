/** Deterministic xorshift32 noise so renders (and loudness calibration) are reproducible. */
export class Noise {
  private s: number;
  private spare: number | null = null;
  constructor(seed: number) {
    this.s = (seed | 0) || 0x9e3779b9;
  }
  /** Uniform in [-1, 1). */
  next(): number {
    let s = this.s;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.s = s;
    return (s | 0) / 2147483648;
  }
  /** Uniform in [0, 1). */
  unit(): number {
    return 0.5 + 0.5 * this.next();
  }
  /** Standard normal (Box–Muller, cached pair). */
  gauss(): number {
    if (this.spare !== null) {
      const v = this.spare;
      this.spare = null;
      return v;
    }
    const u = Math.max(1e-9, this.unit());
    const v = this.unit();
    const r = Math.sqrt(-2 * Math.log(u));
    this.spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  }
}

/** Stable 32-bit hash of a string (FNV-1a) for per-car seeds. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
