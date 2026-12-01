import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { N, arc, pointAt, valuePath } from '../geometry';
import { LAYOUTS, LAYOUT_COUNT, layoutAt, type ScaleGeo } from '../layouts';

/**
 * Regressions for the December 1 preview (Cadillac CT5-V on iPad Safari):
 *  · the needle took its direction from one polyline segment, so on a dial it
 *    pointed up to 2.8° away from the value and snapped by 5.6° at every
 *    vertex — also at steady input when the rpm hovered at a vertex;
 *  · the value fill had round caps, so it ran on by half its stroke width past
 *    the value (9 drawing units past the digital layout's bar marker);
 *  · the angular layout's sharp bends crowded the labels either side of them.
 */

const deg = (r: number) => (r * 180) / Math.PI;
const diff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const pathPoints = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);

describe('cluster pointer and value fill', () => {
  it('a dial needle points along the radius at every value (no per-segment direction)', () => {
    const [cx, cy, r] = [500, 196, 160];
    const p = arc(cx, cy, r, 135, 270);
    let worst = 0;
    for (let k = 0; k <= 4800; k++) {
      const q = pointAt(p, k / 4800);
      worst = Math.max(worst, diff(deg(Math.atan2(q.ny, q.nx)), deg(Math.atan2(cy - q.y, cx - q.x))));
    }
    // Before: up to half a segment's angle (2.8°), also at rest at the minimum.
    expect(worst).toBeLessThan(0.05);
  });

  it('steady input: a tiny change of value turns the needle by a tiny angle, also across a vertex', () => {
    const p = arc(500, 196, 160, 135, 270);
    let worst = 0;
    for (let k = 1; k < N - 1; k++) {
      const f = k / (N - 1);
      const a = pointAt(p, f - 1e-4);
      const b = pointAt(p, f + 1e-4);
      worst = Math.max(worst, diff(deg(Math.atan2(a.ny, a.nx)), deg(Math.atan2(b.ny, b.nx))));
    }
    // The value moves 2e-4 of the scale (0.054° of a 270° dial); before, the needle snapped 5.6° here.
    expect(worst).toBeLessThan(0.06);
  });

  it('on every layout, at rest and mid-transition, the fill ends at the value, cut square along the needle', () => {
    const scales = (pos: number): ScaleGeo[] => {
      const g = layoutAt(pos);
      return [g.speed, g.drive, g.aux].filter((s) => s.opacity > 0.01);
    };
    let checked = 0;
    for (let pos = 0; pos < LAYOUT_COUNT; pos += 0.125) {
      for (const g of scales(pos)) {
        for (const f of [0.002, 0.03, 0.1, 0.37, 0.5, 0.731, 0.99, 1]) {
          for (const origin of [0, 0.25]) {
            if (f <= origin) continue;
            const pts = pathPoints(valuePath(g.pts, origin, f));
            const end = pointAt(g.pts, f);
            const start = pointAt(g.pts, origin);
            const [ex, ey] = pts[pts.length - 1];
            const [px, py] = pts[pts.length - 2];
            expect(Math.hypot(ex - end.x, ey - end.y)).toBeLessThan(0.01);
            expect(Math.hypot(pts[0][0] - start.x, pts[0][1] - start.y)).toBeLessThan(0.01);
            // The butt cap is square to the last segment: that segment must lie along the tangent, i.e. square to the
            // needle's normal, so the fill's end edge is the needle's own line (checked where the fill is long enough
            // for its lead-out not to be dominated by the paths' 0.01-unit rounding).
            const len = Math.hypot(ex - px, ey - py);
            if (len >= 0.5) expect(Math.abs(((ex - px) * end.nx + (ey - py) * end.ny) / len)).toBeLessThan(0.03);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(500);
  });

  it('near the origin: nothing drawn at the origin itself, a short exact fill just past it, and fills below a mid-scale origin', () => {
    const p = LAYOUTS[2].drive.pts;
    expect(valuePath(p, 0, 0)).toBe('');
    const tiny = pathPoints(valuePath(p, 0, 0.001));
    const e = pointAt(p, 0.001);
    expect(Math.hypot(tiny.at(-1)![0] - e.x, tiny.at(-1)![1] - e.y)).toBeLessThan(0.01);
    // Boost below zero: from the origin (0 bar) back to the value.
    const aux = LAYOUTS[2].aux.pts;
    const below = pathPoints(valuePath(aux, 0.25, 0.1));
    expect(Math.hypot(below[0][0] - pointAt(aux, 0.1).x, below[0][1] - pointAt(aux, 0.1).y)).toBeLessThan(0.01);
    expect(Math.hypot(below.at(-1)![0] - pointAt(aux, 0.25).x, below.at(-1)![1] - pointAt(aux, 0.25).y)).toBeLessThan(0.01);
  });

  it('the fill and the track are butt-capped (a round cap runs on past the value by half the stroke width)', () => {
    const css = readFileSync(resolve(__dirname, '../../../styles/global.css'), 'utf8');
    const rule = (sel: string) => css.match(new RegExp(`\\n\\${sel} \\{([^}]*)\\}`))?.[1] ?? '';
    expect(rule('.cluster__value')).toMatch(/stroke-linecap:\s*butt/);
    expect(rule('.cluster__track')).toMatch(/stroke-linecap:\s*butt/);
  });

  it('the angular layout turns through rounded bends (no corner for the labels and ticks to crowd into)', () => {
    for (const g of [LAYOUTS[1].speed, LAYOUTS[1].drive]) {
      let worst = 0;
      for (let i = 1; i < N - 1; i++) {
        const a = Math.atan2(g.pts[2 * i + 1] - g.pts[2 * i - 1], g.pts[2 * i] - g.pts[2 * i - 2]);
        const b = Math.atan2(g.pts[2 * i + 3] - g.pts[2 * i + 1], g.pts[2 * i + 2] - g.pts[2 * i]);
        worst = Math.max(worst, diff(deg(a), deg(b)));
      }
      // A sharp corner turned ~32° on each side of the chamfer segment; the rounded bend turns a few degrees per segment.
      expect(worst).toBeLessThan(8);
      // Still an angular layout: straight legs either side of the bend.
      const leg = (i: number) => Math.atan2(g.pts[2 * i + 3] - g.pts[2 * i + 1], g.pts[2 * i + 2] - g.pts[2 * i]);
      expect(diff(deg(leg(0)), deg(leg(8)))).toBeLessThan(0.01);
      expect(diff(deg(leg(N - 2)), deg(leg(N - 8)))).toBeLessThan(0.01);
    }
  });
});
