import { describe, expect, it } from 'vitest';
import { H, N, W, pointAt } from '../geometry';
import { ACC_LAYOUT, LAYOUTS, LAYOUT_COUNT, TEXT_IDS, layoutAt, type LayoutGeo, type ScaleGeo } from '../layouts';

/** How far a scale bends: 0 for a straight bar, more for arcs. */
function bend(g: ScaleGeo): number {
  const a = pointAt(g.pts, 0);
  const b = pointAt(g.pts, 1);
  let worst = 0;
  for (let i = 0; i < N; i++) {
    const x = g.pts[2 * i];
    const y = g.pts[2 * i + 1];
    const d = Math.abs((b.y - a.y) * x - (b.x - a.x) * y + b.x * a.y - b.y * a.x) / Math.hypot(b.x - a.x, b.y - a.y);
    worst = Math.max(worst, d);
  }
  return worst;
}

const REQUIRED = ['speed', 'unit', 'gear', 'mode', 'assist'] as const;

describe('cluster layouts', () => {
  it('has five layouts', () => {
    expect(LAYOUT_COUNT).toBe(5);
  });

  it.each(LAYOUTS.map((g, i) => [i, g] as [number, LayoutGeo]))('layout %i keeps speed, units, gear/drive state, rpm or power, warnings and the assist status on screen', (_, g) => {
    for (const id of REQUIRED) {
      const t = g.text[id];
      expect(t.opacity).toBeGreaterThan(0.5);
      expect(t.x).toBeGreaterThan(0);
      expect(t.x).toBeLessThan(W);
      expect(t.y).toBeGreaterThan(0);
      expect(t.y).toBeLessThanOrEqual(H);
      expect(t.size).toBeGreaterThanOrEqual(13);
    }
    // rpm / power: a visible scale or its digital reading.
    expect(g.drive.opacity > 0.5 || g.text.drive.opacity > 0.5).toBe(true);
    expect(g.warnings.opacity).toBeGreaterThan(0.5);
    expect(g.warnings.size).toBeGreaterThanOrEqual(0.8);
    expect(g.text.speed.size).toBeGreaterThanOrEqual(40);
  });

  it('the layouts differ in composition, not only styling', () => {
    const signature = LAYOUTS.map((g) => ({
      speedAt: [Math.round(g.text.speed.x / 50), Math.round(g.text.speed.y / 50)].join(','),
      speedBend: bend(g.speed) > 20 ? 'arc' : 'line',
      driveBend: bend(g.drive) > 20 ? 'arc' : 'line',
      speedSize: Math.round(g.text.speed.size / 20),
      lane: g.lane.opacity > 0.5,
      telemetry: g.telemetry.opacity > 0.5,
    }));
    expect(new Set(signature.map((s) => JSON.stringify(s))).size).toBe(5);
    // Concepts: two round dials · angular mirrored scales · one dominant central dial · horizontal bar · lead-car view.
    expect(signature[0]).toMatchObject({ speedBend: 'arc', driveBend: 'arc' });
    expect(LAYOUTS[0].speed.pts[0]).toBeLessThan(W / 2);
    expect(LAYOUTS[0].drive.pts[0]).toBeGreaterThan(W / 2);
    expect(LAYOUTS[1].speed.side).toBe(-LAYOUTS[1].drive.side); // mirrored
    expect(LAYOUTS[1].text.speed.x).toBe(W / 2);
    expect(LAYOUTS[2].drive.needleLen).toBeGreaterThan(LAYOUTS[2].speed.needleLen);
    expect(bend(LAYOUTS[3].drive)).toBeLessThan(1);
    expect(LAYOUTS[3].text.speed.size).toBe(Math.max(...LAYOUTS.map((g) => g.text.speed.size)));
    expect(LAYOUTS[3].telemetry.opacity).toBe(1);
    const acc = LAYOUTS[ACC_LAYOUT];
    expect(acc.lane.opacity).toBe(1);
    expect(acc.gapSel.opacity).toBe(1);
    for (const id of ['set', 'lead', 'target'] as const) expect(acc.text[id].opacity).toBe(1);
    // Selected target and measured lead distance are separate readouts.
    expect(acc.text.lead.y).not.toBe(acc.text.target.y);
    for (const [i, g] of LAYOUTS.entries()) if (i !== ACC_LAYOUT) expect(g.gapSel.opacity).toBe(0);
  });

  it('the cluster changes continuously between and across layouts (no jump at the boundaries)', () => {
    const close = (a: LayoutGeo, b: LayoutGeo, tol: number) => {
      for (const id of TEXT_IDS) {
        expect(Math.abs(a.text[id].x - b.text[id].x)).toBeLessThan(tol);
        expect(Math.abs(a.text[id].size - b.text[id].size)).toBeLessThan(tol);
      }
      for (let i = 0; i < 2 * N; i++) expect(Math.abs(a.drive.pts[i] - b.drive.pts[i])).toBeLessThan(tol);
    };
    for (let k = -5; k <= 10; k++) {
      close(layoutAt(k - 1e-6), layoutAt(k + 1e-6), 0.01);
      for (let f = 0; f < 1; f += 0.05) close(layoutAt(k + f), layoutAt(k + f + 0.001), 2);
    }
    // The ring repeats: layout 5 is layout 0.
    expect(layoutAt(5)).toBe(LAYOUTS[0]);
    expect(layoutAt(-1)).toBe(LAYOUTS[4]);
  });
});
