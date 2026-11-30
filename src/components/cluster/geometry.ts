/**
 * Cluster geometry: every scale (speed, engine/motor, auxiliary) is a
 * polyline of N points in the cluster's 1000 × 360 drawing space. A layout
 * places each scale as an arc, an angular wing or a straight bar; switching
 * layouts interpolates the points, so a dial straightens into a bar (or
 * bends into a wing) while ticks, labels, the value fill and the needle are
 * derived from the interpolated line at every frame.
 */
export const W = 1000;
export const H = 360;
export const N = 49;

export type Pts = Float64Array;

/** Clockwise arc (SVG angles: 0° = +x, increasing clockwise on screen). */
export function arc(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number): Pts {
  const p = new Float64Array(2 * N);
  for (let i = 0; i < N; i++) {
    const a = ((startDeg + (sweepDeg * i) / (N - 1)) * Math.PI) / 180;
    p[2 * i] = cx + r * Math.cos(a);
    p[2 * i + 1] = cy + r * Math.sin(a);
  }
  return p;
}

/** Polyline through the given corners, resampled at equal arc length. */
export function poly(corners: readonly (readonly [number, number])[]): Pts {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < corners.length; i++) {
    const d = Math.hypot(corners[i][0] - corners[i - 1][0], corners[i][1] - corners[i - 1][1]);
    seg.push(d);
    total += d;
  }
  const p = new Float64Array(2 * N);
  for (let i = 0; i < N; i++) {
    let s = (total * i) / (N - 1);
    let k = 0;
    while (k < seg.length - 1 && s > seg[k]) {
      s -= seg[k];
      k++;
    }
    const u = seg[k] > 0 ? Math.min(1, s / seg[k]) : 0;
    p[2 * i] = corners[k][0] + (corners[k + 1][0] - corners[k][0]) * u;
    p[2 * i + 1] = corners[k][1] + (corners[k + 1][1] - corners[k][1]) * u;
  }
  return p;
}

export function lerpPts(a: Pts, b: Pts, t: number): Pts {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const p = new Float64Array(2 * N);
  for (let i = 0; i < 2 * N; i++) p[i] = a[i] + (b[i] - a[i]) * t;
  return p;
}

export interface PathPoint {
  x: number;
  y: number;
  /** Unit normal: the tangent turned +90° (towards the centre of a clockwise arc). */
  nx: number;
  ny: number;
}

/** Point and normal at fraction `f` (0…1) along the line. */
export function pointAt(p: Pts, f: number): PathPoint {
  const idx = Math.min(N - 1, Math.max(0, f * (N - 1)));
  const i = Math.min(N - 2, Math.floor(idx));
  const u = idx - i;
  const x0 = p[2 * i];
  const y0 = p[2 * i + 1];
  const x1 = p[2 * i + 2];
  const y1 = p[2 * i + 3];
  const tx = x1 - x0;
  const ty = y1 - y0;
  const len = Math.hypot(tx, ty) || 1;
  return { x: x0 + tx * u, y: y0 + ty * u, nx: -ty / len, ny: tx / len };
}

/** SVG path data of the line between fractions f0 and f1 (empty when they meet). */
export function subPath(p: Pts, f0: number, f1: number): string {
  const a = Math.max(0, Math.min(1, Math.min(f0, f1)));
  const b = Math.max(0, Math.min(1, Math.max(f0, f1)));
  if (b - a < 1e-4) return '';
  const s = pointAt(p, a);
  let d = `M${s.x.toFixed(1)} ${s.y.toFixed(1)}`;
  const i0 = Math.floor(a * (N - 1)) + 1;
  const i1 = Math.ceil(b * (N - 1)) - 1;
  for (let i = i0; i <= i1; i++) d += `L${p[2 * i].toFixed(1)} ${p[2 * i + 1].toFixed(1)}`;
  const e = pointAt(p, b);
  return `${d}L${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Smoothstep: zero slope at both ends. */
export const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
