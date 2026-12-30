import { describe, expect, it } from 'vitest';
import type { LeadView, TrafficCarView } from '../../../assist/liveDrive';
import { PLAYER_LENGTH_M, laneOf } from '../../../assist/traffic';
import { roadLayout, roadScene } from '../../roadGeometry';
import { LANE_BEHIND_M, LANE_FADE_M, LANE_RANGE_M, laneFade, laneProjection, laneScene, paintLane, renderLaneCanvas, type LaneInput, type LanePainter, type Quad } from '../laneView';
import { ACC_LAYOUT, LAYOUTS } from '../layouts';

/**
 * Regressions for the adaptive-cruise lane view (December 1 preview, iPad
 * Safari): car icons a fixed ~10 m deep overlapped in queues, the player's car
 * was drawn ~10 m ahead of where it is (cars just ahead appeared beside it),
 * cars piled up and flashed at the 130 m edge, targets beyond 130 m vanished,
 * and Safari repainted the per-car SVG rectangles from earlier frames.
 */

const BOX = LAYOUTS[ACC_LAYOUT].lane;

function car(id: number, dx: number, lat: number, o: Partial<TrafficCarView> = {}): TrafficCarView {
  return { id, dx, lengthM: 4.6, lat, speedKmh: 80, inLane: false, isLead: false, signal: 0, shade: 0, kind: 'car', courteous: true, bursting: false, ...o };
}
const lead = (id: number, gapM: number, cutIn = false): LeadView => ({ id, speedKmh: 80, gapM, timeGapS: 1.5, cutIn });
const input = (o: Partial<LaneInput> = {}): LaneInput => ({ lat: 1, cars: [], lead: null, targetM: 40, following: true, distanceM: 1234.5, ...o });
const ys = (q: Quad) => q.map((p) => p[1]);
const xs = (q: Quad) => q.map((p) => p[0]);

/** Overlap of two trapezoids whose top and bottom edges are horizontal (the lane view's bodies). */
function overlaps(a: Quad, b: Quad): boolean {
  const y0 = Math.max(Math.min(...ys(a)), Math.min(...ys(b)));
  const y1 = Math.min(Math.max(...ys(a)), Math.max(...ys(b)));
  if (y1 - y0 <= 1e-6) return false;
  // x span of a trapezoid at height y (its left and right sides are straight).
  const span = (q: Quad, y: number) => {
    const at = (p: [number, number], r: [number, number]) => p[0] + ((r[0] - p[0]) * (y - p[1])) / (r[1] - p[1] || 1);
    return [at(q[0], q[3]), at(q[1], q[2])];
  };
  for (const y of [y0 + 1e-6, y1 - 1e-6]) {
    const [al, ar] = span(a, y);
    const [bl, br] = span(b, y);
    if (Math.min(ar, br) - Math.max(al, bl) > 1e-6) return true;
  }
  return false;
}

describe('ACC lane view scene', () => {
  it('the player’s car ends at its front bumper (distance 0), where the measured gap starts', () => {
    const s = laneScene(BOX, input({ cars: [car(7, 25, 1, { isLead: true })], lead: lead(7, 20.4) }));
    const p = laneProjection(BOX, 1);
    const own = s.cars.at(-1)!;
    expect(own.role).toBe('own');
    expect(Math.min(...ys(own.quad))).toBeCloseTo(p.y(0), 9);
    expect(Math.max(...ys(own.quad))).toBeCloseTo(p.y(-PLAYER_LENGTH_M), 9);
    expect(Math.max(...ys(s.band!.quad))).toBeCloseTo(p.y(0), 9);
    expect(Math.min(...ys(s.band!.quad))).toBeCloseTo(p.y(20.4), 9);
  });

  it('a car is drawn from its rear bumper to its front bumper, centred in its lane at that depth', () => {
    const s = laneScene(BOX, input({ lat: 1.3, cars: [car(3, 40, 2)] }));
    const p = laneProjection(BOX, 1.3);
    const c = s.cars.find((x) => x.id === 3)!;
    expect(Math.max(...ys(c.quad))).toBeCloseTo(p.y(40 - 4.6), 9);
    expect(Math.min(...ys(c.quad))).toBeCloseTo(p.y(40), 9);
    expect((c.quad[0][0] + c.quad[1][0]) / 2).toBeCloseTo(p.x(2, 35.4), 9);
    expect((c.quad[2][0] + c.quad[3][0]) / 2).toBeCloseTo(p.x(2, 40), 9);
  });

  it('a dense queue in every lane (1 m bumper gaps, out to the end of the road) draws no overlapping bodies', () => {
    const cars: TrafficCarView[] = [];
    let id = 1;
    for (const lat of [0, 1, 2]) for (let front = 1.5 + 4.6; front < 160; front += 5.6) cars.push(car(id++, front, lat, lat === 2 && id % 5 === 0 ? { kind: 'truck', lengthM: 4.6 } : {}));
    for (const playerLat of [1, 0, 2, 0.4]) {
      const s = laneScene(BOX, input({ lat: playerLat, cars }));
      const drawn = s.cars.filter((c) => c.role !== 'own');
      expect(drawn.length).toBeGreaterThan(50);
      for (let i = 0; i < s.cars.length; i++) for (let j = i + 1; j < s.cars.length; j++) expect(overlaps(s.cars[i].quad, s.cars[j].quad)).toBe(false);
    }
  });

  it('every body stays between the road edges, for every lane and player position (also mid lane change)', () => {
    for (const playerLat of [0, 0.3, 1, 1.5, 2]) {
      const cars = [0, 0.5, 1, 1.5, 2].flatMap((lat, i) => [car(10 + i, 3 + 9 * i, lat, { kind: i % 2 ? 'truck' : 'car', lengthM: i % 2 ? 10 : 4.6 }), car(20 + i, 60 + 15 * i, lat)]);
      const s = laneScene(BOX, input({ lat: playerLat, cars }));
      const edgeX = (e: [number, number, number, number], y: number) => e[0] + ((e[2] - e[0]) * (y - e[1])) / (e[3] - e[1]);
      for (const c of s.cars) for (const [x, y] of c.quad) {
        expect(x).toBeGreaterThan(edgeX(s.edges[0], y));
        expect(x).toBeLessThan(edgeX(s.edges[1], y));
      }
    }
  });

  it('a lane change moves the body continuously between lanes', () => {
    let prev: number | null = null;
    let worst = 0;
    for (let k = 0; k <= 100; k++) {
      const s = laneScene(BOX, input({ cars: [car(4, 30, 2 - k / 100)] }));
      const c = s.cars.find((x) => x.id === 4)!;
      const cx = xs(c.quad).reduce((a, b) => a + b) / 4;
      if (prev !== null) worst = Math.max(worst, Math.abs(cx - prev));
      prev = cx;
    }
    // One lane at 30 m is ~70 units: 1/100 of a lane per step.
    expect(worst).toBeLessThan(1.2);
  });

  it('distant cars fade by position (no flashing at the end of the road) and nothing is drawn beyond it', () => {
    expect(laneFade(LANE_RANGE_M - LANE_FADE_M - 1)).toBe(1);
    expect(laneFade(LANE_RANGE_M)).toBe(0);
    let prev = 1;
    for (let rear = 90; rear <= LANE_RANGE_M + 5; rear += 0.05) {
      const s = laneScene(BOX, input({ cars: [car(9, rear + 4.6, 0)] }));
      const a = s.cars.find((c) => c.id === 9)?.alpha ?? 0;
      expect(Math.abs(a - prev)).toBeLessThan(0.01);
      prev = a;
      if (rear >= LANE_RANGE_M) expect(s.cars.some((c) => c.id === 9)).toBe(false);
    }
    // A car beyond the end can still be the lead: only its distance is shown (as text), never a body at the horizon.
    const far = laneScene(BOX, input({ cars: [car(1, 200, 1, { isLead: true })], lead: lead(1, 195.4) }));
    expect(far.cars.map((c) => c.id)).toEqual(['own']);
  });

  it('the lead highlight goes to the lead’s id only, and follows it into another lane', () => {
    const cars = [car(1, 30, 1), car(2, 31, 0), car(3, 60, 1)];
    const s = laneScene(BOX, input({ cars, lead: lead(3, 55.4, true) }));
    expect(s.cars.filter((c) => c.role === 'lead').map((c) => c.id)).toEqual([3]);
    expect(s.cars.find((c) => c.id === 3)!.cutIn).toBe(true);
    const moved = laneScene(BOX, input({ cars: [car(1, 30, 1), car(2, 31, 0.4)], lead: lead(2, 26.4) }));
    expect(moved.cars.find((c) => c.role === 'lead')!.id).toBe(2);
    expect(laneScene(BOX, input({ cars, lead: lead(99, 20) })).cars.some((c) => c.role === 'lead')).toBe(false);
  });

  it('the selected target is its own mark (beyond the road: at the far end, flagged), separate from the measured gap', () => {
    const p = laneProjection(BOX, 1);
    const s = laneScene(BOX, input({ cars: [car(1, 50, 1)], lead: lead(1, 45.4), targetM: 31 }));
    expect(s.target.beyond).toBe(false);
    expect(s.target.y).toBeCloseTo(p.y(31), 9);
    expect(Math.min(...ys(s.band!.quad))).toBeCloseTo(p.y(45.4), 9);
    expect(s.band!.short).toBe(false);
    for (const t of [131, 250]) {
      const b = laneScene(BOX, input({ targetM: t }));
      expect(b.target.beyond).toBe(true);
      expect(b.target.y).toBeCloseTo(p.y(LANE_RANGE_M), 9);
    }
    expect(laneScene(BOX, input({ targetM: 130 })).target.beyond).toBe(false);
  });

  it('lane markings move with the distance driven (dash period as on the road strip), not with frames', () => {
    const a = laneScene(BOX, input({ distanceM: 100 }));
    const b = laneScene(BOX, input({ distanceM: 112 }));
    const c = laneScene(BOX, input({ distanceM: 106 }));
    expect(b.dashes).toEqual(a.dashes);
    expect(c.dashes).not.toEqual(a.dashes);
  });

  it('agrees with the road strip car for car: same ids, lanes and order by distance', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const l = roadLayout(870, 120);
    for (let trial = 0; trial < 40; trial++) {
      const cars: TrafficCarView[] = [];
      for (let i = 0; i < 25; i++) cars.push(car(i + 1, -20 + rnd() * 190, Math.round(rnd() * 20) / 10, rnd() < 0.15 ? { kind: 'truck', lengthM: 10 } : {}));
      const strip = roadScene(l, cars, 1, 80, null);
      const lane = laneScene(BOX, input({ cars }));
      const drawn = lane.cars.filter((c) => c.role !== 'own');
      // Every drawn car is a strip body at the same lane and bumpers; every strip body in range is drawn.
      for (const c of drawn) {
        const b = strip.bodies.find((x) => x.car.id === c.id)!;
        expect(b).toBeTruthy();
        expect(c.lat).toBe(b.car.lat);
        expect(c.frontM).toBe(b.car.dx);
      }
      for (const b of strip.bodies) if (b.car.dx > -LANE_BEHIND_M && b.car.dx - b.car.lengthM < LANE_RANGE_M - 2) expect(drawn.some((c) => c.id === b.car.id)).toBe(true);
      // In each lane, the order by distance is the strip's order from left to right.
      for (const lane of [0, 1, 2]) {
        const inLane = (lat: number) => laneOf(lat) === lane;
        const ordered = drawn.filter((c) => inLane(c.lat)).sort((u, v) => u.rearM - v.rearM);
        const byStrip = strip.bodies.filter((b) => inLane(b.car.lat) && ordered.some((c) => c.id === b.car.id)).sort((u, v) => u.x1 - v.x1).map((b) => b.car.id);
        expect(ordered.map((c) => c.id)).toEqual(byStrip);
        // Further along the road is higher up the view (rear edges clipped at the near end may share a height).
        for (let k = 1; k < ordered.length; k++) expect(Math.max(...ys(ordered[k].quad))).toBeLessThanOrEqual(Math.max(...ys(ordered[k - 1].quad)) + 1e-9);
      }
    }
  });

  it('paints the whole scene in one pass (every body, nothing carried over) and leaves the context as found', () => {
    const calls: string[] = [];
    let depth = 0;
    const rec = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => {
        if (k in t) return t[k];
        return (...args: unknown[]) => {
          calls.push(k);
          if (k === 'save') depth++;
          if (k === 'restore') depth--;
          if (k === 'setLineDash') t.dash = args[0];
        };
      },
      set: (t, k: string, v) => {
        t[k] = v;
        return true;
      },
    }) as unknown as LanePainter & { dash?: number[] };
    const s = laneScene(BOX, input({ cars: [car(1, 30, 1), car(2, 50, 0), car(3, 80, 2, { kind: 'truck', lengthM: 10 })], lead: lead(1, 25.4), targetM: 200 }));
    paintLane(rec, s, '#3987e5', 1);
    expect(depth).toBe(0);
    expect(rec.dash).toEqual([]);
    // Own lane, band, 4 bodies with their cabins.
    expect(calls.filter((c) => c === 'fill').length).toBe(1 + 1 + 4 + s.cars.filter((c) => c.roof).length);
  });

  it('leaving the lane view clears the whole canvas, whatever transform the last frame used (Codex P2)', () => {
    // A context that tracks its transform and records each clear in device pixels.
    const makeCtx = () => {
      let m = [1, 0, 0, 1, 0, 0];
      const clears: [number, number, number, number][] = [];
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (t, k: string) => {
          if (k === 'setTransform') return (a: number, b: number, c: number, d: number, e: number, f: number) => (m = [a, b, c, d, e, f]);
          if (k === 'clearRect') return (x: number, y: number, w: number, h: number) => clears.push([m[0] * x + m[4], m[3] * y + m[5], m[0] * w, m[3] * h]);
          if (k in t) return t[k];
          return () => {};
        },
        set: (t, k: string, v) => {
          t[k] = v;
          return true;
        },
      }) as unknown as Parameters<typeof renderLaneCanvas>[1];
      return { ctx, clears };
    };
    const scene = laneScene(BOX, input({ cars: [car(1, 30, 1)] }));
    for (const [cw, ch, dpr] of [
      [336, 121, 1],
      [336, 121, 2],
      [775, 279, 1],
      [722, 260, 2],
    ] as const) {
      const canvas = { width: 300, height: 150, clientWidth: cw, clientHeight: ch };
      const { ctx, clears } = makeCtx();
      expect(renderLaneCanvas(canvas, ctx, scene, '#3987e5', 1, dpr, 1000, 360)).toBe(true);
      expect(renderLaneCanvas(canvas, ctx, null, '#3987e5', 1, dpr, 1000, 360)).toBe(false);
      expect(canvas.width).toBe(Math.round(cw * dpr));
      // Every clear (each painted frame and the final one) covers the whole backing store.
      expect(clears.length).toBe(2);
      for (const c of clears) expect(c).toEqual([0, 0, canvas.width, canvas.height]);
    }
  });
});
