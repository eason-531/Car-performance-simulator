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

/**
 * Polyline through the given corners, resampled at equal arc length. With
 * `radius`, every interior corner is rounded by a circular fillet of that
 * radius (limited to half of each leg): the line keeps a continuous direction,
 * so ticks, labels and the pointer turn smoothly through the bend instead of
 * converging on one point inside a sharp corner.
 */
export function poly(corners: readonly (readonly [number, number])[], radius = 0): Pts {
  const path = radius > 0 ? fillet(corners, radius) : corners;
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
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
    p[2 * i] = path[k][0] + (path[k + 1][0] - path[k][0]) * u;
    p[2 * i + 1] = path[k][1] + (path[k + 1][1] - path[k][1]) * u;
  }
  return p;
}

/** The corners with each interior corner replaced by a densely sampled circular arc tangent to both legs. */
function fillet(corners: readonly (readonly [number, number])[], radius: number): (readonly [number, number])[] {
  const out: (readonly [number, number])[] = [corners[0]];
  for (let i = 1; i < corners.length - 1; i++) {
    const [ax, ay] = corners[i - 1];
    const [bx, by] = corners[i];
    const [cx, cy] = corners[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay);
    const l2 = Math.hypot(cx - bx, cy - by);
    const u1 = [(bx - ax) / l1, (by - ay) / l1];
    const u2 = [(cx - bx) / l2, (cy - by) / l2];
    const turn = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
    if (turn < 1e-3) {
      out.push(corners[i]);
      continue;
    }
    // Tangent length from the corner, kept within half of each leg.
    const t = Math.min(radius * Math.tan(turn / 2), l1 / 2, l2 / 2);
    const r = t / Math.tan(turn / 2);
    const side = Math.sign(u1[0] * u2[1] - u1[1] * u2[0]);
    const p1 = [bx - u1[0] * t, by - u1[1] * t];
    const centre = [p1[0] - side * u1[1] * r, p1[1] + side * u1[0] * r];
    const v0 = [p1[0] - centre[0], p1[1] - centre[1]];
    const steps = Math.max(4, Math.ceil(turn / 0.05));
    for (let k = 0; k <= steps; k++) {
      const a = (side * turn * k) / steps;
      const c = Math.cos(a);
      const s = Math.sin(a);
      out.push([centre[0] + v0[0] * c - v0[1] * s, centre[1] + v0[0] * s + v0[1] * c]);
    }
  }
  out.push(corners[corners.length - 1]);
  return out;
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

/**
 * Unit tangent at vertex `k`, the direction of a smooth curve through the
 * points: a central difference, and at the two ends a second-order one-sided
 * difference (−3·p0 + 4·p1 − p2), so a needle resting at the minimum or the
 * maximum is not tilted by half a segment's angle either.
 */
function vertexTangent(p: Pts, k: number): [number, number] {
  let tx: number;
  let ty: number;
  if (k === 0) {
    tx = -3 * p[0] + 4 * p[2] - p[4];
    ty = -3 * p[1] + 4 * p[3] - p[5];
  } else if (k === N - 1) {
    const e = 2 * (N - 1);
    tx = 3 * p[e] - 4 * p[e - 2] + p[e - 4];
    ty = 3 * p[e + 1] - 4 * p[e - 1] + p[e - 3];
  } else {
    tx = p[2 * k + 2] - p[2 * k - 2];
    ty = p[2 * k + 3] - p[2 * k - 1];
  }
  const len = Math.hypot(tx, ty) || 1;
  return [tx / len, ty / len];
}

/**
 * Point and normal at fraction `f` (0…1) along the line. The point lies on the
 * drawn polyline (where the value fill ends); the normal is interpolated
 * between the vertices' smooth normals, so a needle, tick or label turns
 * continuously with the value instead of keeping one segment's direction and
 * then snapping by a whole segment's angle (5.6° on a 270° dial) at each vertex.
 */
export function pointAt(p: Pts, f: number): PathPoint {
  const idx = Math.min(N - 1, Math.max(0, f * (N - 1)));
  const i = Math.min(N - 2, Math.floor(idx));
  const u = idx - i;
  const x0 = p[2 * i];
  const y0 = p[2 * i + 1];
  const x1 = p[2 * i + 2];
  const y1 = p[2 * i + 3];
  const [ax, ay] = vertexTangent(p, i);
  const [bx, by] = vertexTangent(p, i + 1);
  let tx = ax + (bx - ax) * u;
  let ty = ay + (by - ay) * u;
  const len = Math.hypot(tx, ty);
  if (len < 1e-9) {
    // Opposite vertex tangents (a degenerate fold): fall back to the segment's own direction.
    tx = x1 - x0;
    ty = y1 - y0;
  }
  const tl = Math.hypot(tx, ty) || 1;
  return { x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, nx: -ty / tl, ny: tx / tl };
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

/**
 * The value fill between fractions f0 and f1, drawn with butt caps: each end
 * is cut square to the smooth normal at that end — the needle's own line — so
 * the fill stops exactly where the pointer is (a round cap would run on by half
 * the stroke width). A short lead-in and lead-out along the smooth tangent set
 * the cap direction. Empty when the ends meet.
 */
export function valuePath(p: Pts, f0: number, f1: number): string {
  const a = Math.max(0, Math.min(1, Math.min(f0, f1)));
  const b = Math.max(0, Math.min(1, Math.max(f0, f1)));
  if (b - a < 1e-5) return '';
  const s = pointAt(p, a);
  const e = pointAt(p, b);
  const pts: [number, number][] = [[s.x, s.y]];
  const i0 = Math.floor(a * (N - 1)) + 1;
  const i1 = Math.ceil(b * (N - 1)) - 1;
  for (let i = i0; i <= i1; i++) pts.push([p[2 * i], p[2 * i + 1]]);
  pts.push([e.x, e.y]);
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  // Lead-in / lead-out along the tangent (the normal turned −90°), never longer than a third of the fill; vertices
  // inside them are dropped, so the path never doubles back.
  const lead = Math.min(1, length / 3);
  const f2 = (v: number) => v.toFixed(2);
  let d = `M${f2(s.x)} ${f2(s.y)}`;
  if (lead > 0.01) d += `L${f2(s.x + s.ny * lead)} ${f2(s.y - s.nx * lead)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    if (lead > 0.01 && (Math.hypot(pts[i][0] - s.x, pts[i][1] - s.y) <= lead || Math.hypot(pts[i][0] - e.x, pts[i][1] - e.y) <= lead)) continue;
    d += `L${f2(pts[i][0])} ${f2(pts[i][1])}`;
  }
  if (lead > 0.01) d += `L${f2(e.x - e.ny * lead)} ${f2(e.y + e.nx * lead)}`;
  return `${d}L${f2(e.x)} ${f2(e.y)}`;
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Smoothstep: zero slope at both ends. */
export const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
