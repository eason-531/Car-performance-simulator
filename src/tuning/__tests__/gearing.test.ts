import { describe, expect, it } from 'vitest';
import { findVehicle } from '../../data/vehicles';
import type { VehicleSpec } from '../../data/types';
import { topSpeedKmh } from '../../physics/dyno';
import { runAccelerationRun } from '../../physics/runners';
import { lexus, sim, skoda, VEHICLES } from '../../test-helpers';
import { buildSimVehicle, drivenWheelRadiusM } from '../buildSimVehicle';
import {
  GEARING_LIMITS,
  describeGearing,
  finalDriveBounds,
  gearRatioBounds,
  gearingKind,
  isStockGearing,
  sanitizeGearing,
  speedAtRpmKmh,
  stockBlockedBy,
  stockFinalDrive,
  stockGearing,
  tunedGearRatios,
  withFinalDrive,
  withGearRatio,
} from '../gearing';
import { defaultTuning, describeTuning, isStock, sanitizeTuning } from '../tuning';

const byId = (id: string): VehicleSpec => {
  const v = findVehicle(id);
  if (!v) throw new Error(`no car ${id}`);
  return v;
};
const taycan = byId('2020-porsche-taycan-turbo-s-us-sedan-awd-ev2');
const civic = byId('2022-honda-civic-sport-touring-1-5t-us-hatch-fwd-cvt');
const nsx = byId('2017-acura-nsx-us-coupe-awd-9dct');
const gt86 = byId('2022-toyota-gr86-premium-us-coupe-rwd-6mt');

const overall = (spec: VehicleSpec, ratios: readonly number[]) => ratios.map((r, i) => r * spec.transmission.finalDrive[i]);

describe('gearing tuning model', () => {
  it('is stock by default and offers what each drive can change', () => {
    expect(defaultTuning(lexus).gearing).toEqual(stockGearing());
    expect(isStockGearing(defaultTuning(lexus).gearing)).toBe(true);
    expect(gearingKind(lexus)).toBe('stepped');
    expect(gearingKind(skoda)).toBe('stepped');
    expect(gearingKind(nsx)).toBe('stepped');
    expect(gearingKind(civic)).toBe('final-drive');
    expect(gearingKind(taycan)).toBe('reduction');
    expect(stockFinalDrive(taycan)).toBe(taycan.electric!.motors.find((m) => m.axle === 'rear')!.reductions[0]);
  });

  it('keeps every car stock-identical without gearing changes', () => {
    for (const spec of VEHICLES) {
      const a = buildSimVehicle(spec);
      const b = buildSimVehicle(spec, { ...defaultTuning(spec), gearing: { ratios: [], finalDrive: null } });
      expect(b.transmission.overallRatios).toEqual(spec.transmission.gearRatios.map((g, i) => g * spec.transmission.finalDrive[i]));
      expect(b).toEqual(a);
    }
  });

  it('sets one gear, rounds to three decimals and clears back to stock', () => {
    let g = withGearRatio(lexus, stockGearing(), 0, 4.90049);
    expect(g.ratios[0]).toBe(4.9);
    expect(g.ratios.slice(1).every((r) => r === null)).toBe(true);
    expect(tunedGearRatios(lexus, g)[0]).toBe(4.9);
    g = withGearRatio(lexus, g, 0, lexus.transmission.gearRatios[0]);
    expect(g).toEqual(stockGearing());
    expect(withGearRatio(lexus, withGearRatio(lexus, stockGearing(), 2, 2.5), 2, null)).toEqual(stockGearing());
  });

  it('keeps the gears in order: each overall ratio at least 1 % above the next, also across two output shafts', () => {
    for (const spec of [lexus, skoda, gt86]) {
      const n = spec.transmission.gearRatios.length;
      let g = stockGearing();
      // Push every gear as low as it may go, then as high, from both ends.
      for (let i = 0; i < n; i++) g = withGearRatio(spec, g, i, 0.01);
      for (let i = n - 1; i >= 0; i--) g = withGearRatio(spec, g, i, 99);
      for (let i = 0; i < n; i += 2) g = withGearRatio(spec, g, i, 0.01);
      const o = overall(spec, tunedGearRatios(spec, g));
      for (let i = 1; i < n; i++) expect(o[i - 1]).toBeGreaterThanOrEqual(o[i] * (1 + GEARING_LIMITS.minOverallStep) - 1e-9);
      // Every gear stays inside its own share of stock.
      tunedGearRatios(spec, g).forEach((r, i) => {
        expect(r).toBeGreaterThanOrEqual(spec.transmission.gearRatios[i] * GEARING_LIMITS.ratioScale.min - 1e-9);
        expect(r).toBeLessThanOrEqual(spec.transmission.gearRatios[i] * GEARING_LIMITS.ratioScale.max + 1e-9);
      });
      // The saved form survives validation unchanged.
      expect(sanitizeGearing(spec, JSON.parse(JSON.stringify(g)))).toEqual(g);
    }
  });

  it('bounds always contain the current ratio and never cross a neighbour', () => {
    // The Superb's 2nd and 3rd use different output shafts: 3rd's gear ratio is higher than 2nd's... overall is not.
    const g = stockGearing();
    for (let i = 0; i < skoda.transmission.gearRatios.length; i++) {
      const b = gearRatioBounds(skoda, g, i);
      expect(b.min).toBeLessThanOrEqual(skoda.transmission.gearRatios[i]);
      expect(b.max).toBeGreaterThanOrEqual(skoda.transmission.gearRatios[i]);
      expect(b.min).toBeLessThan(b.max);
    }
  });

  it('a single gear reset never inverts the gears: blocked until the neighbour moves (Codex P2 repro)', () => {
    const ordered = (spec: VehicleSpec, g: ReturnType<typeof stockGearing>) => {
      const o = overall(spec, tunedGearRatios(spec, g));
      return o.every((x, i) => i === 0 || o[i - 1] >= x * (1 + GEARING_LIMITS.minOverallStep) - 1e-9);
    };
    // Lexus: 2nd 3.000 then 3rd 2.790 (above stock 2nd 2.724).
    let g = withGearRatio(lexus, withGearRatio(lexus, stockGearing(), 1, 3.0), 2, 2.79);
    expect(tunedGearRatios(lexus, g).slice(1, 3)).toEqual([3, 2.79]);
    expect(stockBlockedBy(lexus, g, 1)).toBe(2);
    const reset2 = withGearRatio(lexus, g, 1, null);
    expect(reset2).toEqual(g);
    expect(ordered(lexus, reset2)).toBe(true);
    // Saved and loaded, nothing is lost.
    expect(sanitizeGearing(lexus, JSON.parse(JSON.stringify(reset2)))).toEqual(g);
    // Move 3rd back to stock first: then 2nd can reset, and every step stays ordered.
    expect(stockBlockedBy(lexus, g, 2)).toBeNull();
    g = withGearRatio(lexus, g, 2, null);
    expect(ordered(lexus, g)).toBe(true);
    expect(stockBlockedBy(lexus, g, 1)).toBeNull();
    g = withGearRatio(lexus, g, 1, null);
    expect(g).toEqual(stockGearing());
  });

  it('every single-gear reset from any reachable tune keeps the order (sweep, incl. two-shaft DCTs)', () => {
    for (const spec of [lexus, skoda, gt86, byId('2025-hyundai-elantra-n-dct-us-sedan-fwd-8dct')]) {
      const n = spec.transmission.gearRatios.length;
      // Push alternate gears to their limits, which makes some stock values unreachable for their neighbours.
      let g = stockGearing();
      for (let i = 1; i < n; i += 2) g = withGearRatio(spec, g, i, 99);
      for (let i = 0; i < n; i += 2) g = withGearRatio(spec, g, i, 0.01);
      for (let i = 0; i < n; i++) {
        const after = withGearRatio(spec, g, i, null);
        const o = overall(spec, tunedGearRatios(spec, after));
        for (let k = 1; k < n; k++) expect(o[k - 1]).toBeGreaterThanOrEqual(o[k] * (1 + GEARING_LIMITS.minOverallStep) - 1e-9);
        expect(sanitizeGearing(spec, JSON.parse(JSON.stringify(after)))).toEqual(after);
      }
    }
  });

  it('loading a tune whose stock gear now crosses a set one keeps the set ratios and moves the stock gear just enough', () => {
    // As stored by the earlier build after the inverting reset: 2nd stock (2.724), 3rd set to 2.790.
    const stored = { ratios: [null, null, 2.79, null, null, null, null, null], finalDrive: 3.3 };
    const g = sanitizeGearing(lexus, stored);
    expect(g.finalDrive).toBe(3.3);
    expect(g.ratios[2]).toBe(2.79);
    expect(g.ratios[1]).toBeCloseTo(2.818, 3);
    expect(g.ratios[1]! * lexus.transmission.finalDrive[1]).toBeGreaterThanOrEqual(2.79 * lexus.transmission.finalDrive[2] * 1.01 - 1e-9);
    // On a two-shaft DCT (overall ratios use each gear's own final drive) the same repair holds.
    const sk = skoda.transmission;
    // A 5th (second output shaft) set to 1.100, whose overall ratio (×3.444) now exceeds stock 4th's (0.778 ×4.769).
    const fifth = 1.1;
    expect(fifth * sk.finalDrive[4]).toBeGreaterThan(sk.gearRatios[3] * sk.finalDrive[3]);
    const r = sanitizeGearing(skoda, { ratios: sk.gearRatios.map((_, i) => (i === 4 ? fifth : null)), finalDrive: null });
    const o = overall(skoda, tunedGearRatios(skoda, r));
    expect(r.ratios[4]).toBe(fifth);
    expect(r.ratios[3]).toBeGreaterThan(sk.gearRatios[3]);
    for (let k = 1; k < o.length; k++) expect(o[k - 1]).toBeGreaterThanOrEqual(o[k] * 1.01 - 1e-9);
  });

  it('final drive scales every output shaft and clamps to its range', () => {
    const fd = withFinalDrive(skoda, stockGearing(), 5.2);
    const v = buildSimVehicle(skoda, { ...defaultTuning(skoda), gearing: fd });
    const k = 5.2 / skoda.transmission.finalDrive[0];
    v.transmission.finalDrive.forEach((f, i) => expect(f).toBeCloseTo(skoda.transmission.finalDrive[i] * k, 9));
    const { min, max } = finalDriveBounds(skoda);
    expect(withFinalDrive(skoda, stockGearing(), 99).finalDrive).toBe(max);
    expect(withFinalDrive(skoda, stockGearing(), 0).finalDrive).toBe(min);
    expect(withFinalDrive(skoda, fd, stockFinalDrive(skoda)).finalDrive).toBeNull();
  });

  it('validates untrusted gearing', () => {
    const n = lexus.transmission.gearRatios.length;
    expect(sanitizeGearing(lexus, null)).toEqual(stockGearing());
    expect(sanitizeGearing(lexus, { ratios: 'x', finalDrive: 'y' })).toEqual(stockGearing());
    // Wrong length (the car's data changed since it was saved): gears dropped, final drive kept.
    expect(sanitizeGearing(lexus, { ratios: [4, 3], finalDrive: 3.3 })).toEqual({ ratios: [], finalDrive: 3.3 });
    // Out of order: gears dropped as a whole.
    const swapped = [...lexus.transmission.gearRatios].reverse();
    expect(sanitizeGearing(lexus, { ratios: swapped, finalDrive: null })).toEqual(stockGearing());
    // Out of range: clamped to the gear's own share of stock.
    const wild = lexus.transmission.gearRatios.map((r, i) => (i === 0 ? 1000 : r));
    const s = sanitizeGearing(lexus, { ratios: wild, finalDrive: 1e6 });
    expect(s.ratios[0]).toBeCloseTo(lexus.transmission.gearRatios[0] * GEARING_LIMITS.ratioScale.max, 2);
    expect(s.finalDrive).toBe(finalDriveBounds(lexus).max);
    expect(s.ratios).toHaveLength(n);
    // Values equal to stock are stored as stock.
    expect(sanitizeGearing(lexus, { ratios: [...lexus.transmission.gearRatios], finalDrive: lexus.transmission.finalDrive[0] })).toEqual(stockGearing());
    // CVT and electric cars take no per-gear ratios.
    expect(sanitizeGearing(civic, { ratios: civic.transmission.gearRatios.map((r) => r * 1.1), finalDrive: null })).toEqual(stockGearing());
    // A whole tune from before gearing existed loads as stock gearing.
    const legacy: Partial<ReturnType<typeof defaultTuning>> = { ...defaultTuning(lexus) };
    delete legacy.gearing;
    expect(sanitizeTuning(lexus, legacy).gearing).toEqual(stockGearing());
  });

  it('counts as tuning in the summary and the stock check', () => {
    const t = { ...defaultTuning(lexus), gearing: withFinalDrive(lexus, withGearRatio(lexus, stockGearing(), 0, 5.5), 3.4) };
    expect(isStock(lexus, t)).toBe(false);
    expect(describeGearing(lexus, t.gearing)).toBe('Custom gears · Final drive 3.40');
    expect(describeTuning(lexus, t)).toContain('Final drive 3.40');
    expect(describeGearing(taycan, withFinalDrive(taycan, stockGearing(), stockFinalDrive(taycan) * 1.1))).toMatch(/^Reduction /);
  });
});

describe('gearing in the physics', () => {
  it('a shorter final drive accelerates harder and lowers a rev-limited top speed', () => {
    // The Superb (AWD, not traction-bound after launch) gains in every gear; the Civic Type R is rev-limited in 6th.
    const shorter = (spec: VehicleSpec) => sim(spec, { speedLimiter: false, gearing: withFinalDrive(spec, stockGearing(), stockFinalDrive(spec) * 1.2) });
    const t100 = (v: ReturnType<typeof sim>) => runAccelerationRun(v, { launch: 'brake-boost', targetSpeedKmh: 100 }).metrics.zeroTo100KmhS!;
    expect(t100(shorter(skoda))).toBeLessThan(t100(sim(skoda)) - 0.05);
    const typeR = byId('2023-honda-civic-type-r-us-hatch-fwd-6mt');
    expect(topSpeedKmh(shorter(typeR))).toBeLessThan(topSpeedKmh(sim(typeR, { speedLimiter: false })) - 10);
    // The automatic's full-throttle shift points are recomputed for the new ratios.
    const s = shorter(skoda);
    expect(s.transmission.wotUpshiftRpm).toHaveLength(skoda.transmission.gearRatios.length);
    expect(s.transmission.overallRatios[0]).toBeCloseTo(sim(skoda).transmission.overallRatios[0] * 1.2, 2);
  });

  it('per-gear speed at the limit matches the simulator gearing', () => {
    const t = { ...defaultTuning(gt86), gearing: withGearRatio(gt86, stockGearing(), 5, gt86.transmission.gearRatios[5] * 0.85) };
    const v = buildSimVehicle(gt86, t);
    const kmh = speedAtRpmKmh(gt86.engine.revLimitRpm, v.transmission.overallRatios[5], drivenWheelRadiusM(gt86, t));
    const fromSim = ((gt86.engine.revLimitRpm / 60) * 2 * Math.PI * v.wheelRadiusM * 3.6) / v.transmission.overallRatios[5];
    expect(kmh).toBeCloseTo(fromSim, 9);
    expect(v.transmission.gearRatios[5]).toBeCloseTo(gt86.transmission.gearRatios[5] * 0.85, 3);
  });

  it('an electric reduction scales every motor and keeps a two-speed change at the same motor speed', () => {
    const k = 1.2;
    const stock = buildSimVehicle(taycan);
    const v = buildSimVehicle(taycan, { ...defaultTuning(taycan), gearing: withFinalDrive(taycan, stockGearing(), stockFinalDrive(taycan) * k) });
    v.electric!.motors.forEach((m, i) => {
      m.reductions.forEach((r, j) => expect(r).toBeCloseTo(stock.electric!.motors[i].reductions[j] * k, 2));
      if (m.upshiftMs !== null) expect(m.upshiftMs * m.reductions[0]).toBeCloseTo(stock.electric!.motors[i].upshiftMs! * stock.electric!.motors[i].reductions[0], 6);
    });
    expect(topSpeedKmh({ ...v, speedLimitMs: null })).toBeLessThan(topSpeedKmh({ ...stock, speedLimitMs: null }) + 1e-9);
  });

  it('a CVT takes the final drive only; a hybrid keeps its axle-motor reductions', () => {
    const fd = civic.transmission.finalDrive[0] * 1.1;
    const v = buildSimVehicle(civic, { ...defaultTuning(civic), gearing: withFinalDrive(civic, stockGearing(), fd) });
    expect(v.transmission.gearRatios).toEqual([...civic.transmission.gearRatios]);
    expect(v.transmission.finalDrive[0]).toBeCloseTo(fd, 2);
    const h = buildSimVehicle(nsx, { ...defaultTuning(nsx), gearing: withFinalDrive(nsx, stockGearing(), nsx.transmission.finalDrive[0] * 1.1) });
    expect(h.hybrid!.axleMotors).toEqual(buildSimVehicle(nsx).hybrid!.axleMotors);
  });
});
