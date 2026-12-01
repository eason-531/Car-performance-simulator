import { describe, expect, it } from 'vitest';
import { speedDial } from '../../../lib/speedDial';
import { pointAt } from '../geometry';
import { fracOf, labelSeparation, placeLabels, type LabelScale } from '../labels';
import { LAYOUTS, LAYOUT_COUNT, layoutAt, type ScaleGeo } from '../layouts';

const plain = String;
const speedScale = (vmax: number): LabelScale => {
  const d = speedDial(vmax);
  return { min: 0, max: d.max, majorStep: d.step, format: plain };
};
/** The ranges the catalogue produces: speed dials 280–540 km/h, tachs 6–10 ×1000, EV power to 1500 kW, boost. */
const SCALES: Record<'speed' | 'drive' | 'aux', LabelScale[]> = {
  speed: [250, 300, 322, 340, 400, 420, 500].map(speedScale),
  drive: [
    ...[6, 7, 8, 9, 10].map((m) => ({ min: 0, max: m, majorStep: 1, format: plain })),
    ...[200, 500, 800, 1100, 1500].map((m) => ({ min: 0, max: m, majorStep: 100, format: plain })),
  ],
  aux: [{ min: -1, max: 3, majorStep: 1, format: (v: number) => (v > 0 ? `+${v}` : String(v)) }],
};

function visibleOverlap(g: ScaleGeo, d: LabelScale): number {
  const shown = placeLabels(g, d).filter((l) => g.labelOpacity * l.opacity >= 0.5);
  let worst = Infinity;
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) worst = Math.min(worst, labelSeparation(shown[i], shown[j]));
  return worst;
}

describe('cluster tick labels', () => {
  it('no two shown labels overlap on any layout, for every scale range the catalogue uses', () => {
    for (const [i, g] of LAYOUTS.entries()) {
      for (const which of ['speed', 'drive', 'aux'] as const) {
        const s = g[which];
        if (s.opacity < 0.5 || s.labelOpacity < 0.5) continue;
        for (const d of SCALES[which]) {
          const sep = visibleOverlap(s, d);
          if (sep <= 0) throw new Error(`layout ${i} ${which} 0–${d.max}: shown labels overlap (${sep.toFixed(1)})`);
        }
      }
    }
  });

  it('the angular layout shows every label on the Cadillac (360 km/h, 7 ×1000 rpm) with room around the bends', () => {
    // IMG_1613: 160/200 km/h and 3/4 ×1000 rpm crowded together at the bends.
    const g = LAYOUTS[1];
    const speed = placeLabels(g.speed, speedScale(322));
    const tach = placeLabels(g.drive, { min: 0, max: 7, majorStep: 1, format: plain });
    for (const l of [...speed, ...tach]) expect(l.opacity).toBe(1);
    const at = (ls: typeof speed, v: number) => ls.find((l) => l.value === v)!;
    expect(labelSeparation(at(speed, 160), at(speed, 200))).toBeGreaterThan(0.4 * g.speed.labelSize);
    expect(labelSeparation(at(tach, 3), at(tach, 4))).toBeGreaterThan(0.4 * g.drive.labelSize);
  });

  it('every label sits on its own tick: on the tick’s normal, at the layout’s label distance', () => {
    for (const g of LAYOUTS) {
      for (const which of ['speed', 'drive'] as const) {
        const s = g[which];
        const d = which === 'speed' ? speedScale(322) : { min: 0, max: 8, majorStep: 1, format: plain };
        for (const l of placeLabels(s, d)) {
          const p = pointAt(s.pts, fracOf(d, l.value));
          expect(l.x).toBeCloseTo(p.x + p.nx * s.side * s.label, 9);
          expect(l.y).toBeCloseTo(p.y + p.ny * s.side * s.label, 9);
        }
      }
    }
  });

  it('a long scale on a dial keeps every second label (from zero) instead of overlapping', () => {
    const ls = placeLabels(LAYOUTS[0].drive, { min: 0, max: 1500, majorStep: 100, format: plain });
    for (const l of ls) expect(l.opacity).toBe(l.value % 200 === 0 ? 1 : 0);
  });

  it('labels never pop while a scale reshapes between layouts (opacity changes continuously)', () => {
    const d = speedScale(322);
    let prev: number[] | null = null;
    let worst = 0;
    for (let k = 0; k <= LAYOUT_COUNT * 1000; k++) {
      const g = layoutAt(k / 1000).speed;
      const ops = placeLabels(g, d).map((l) => l.opacity * g.labelOpacity * (g.opacity >= 0.01 ? 1 : 0));
      if (prev) for (let i = 0; i < ops.length; i++) worst = Math.max(worst, Math.abs(ops[i] - prev[i]));
      prev = ops;
    }
    expect(worst).toBeLessThan(0.05);
  });
});
