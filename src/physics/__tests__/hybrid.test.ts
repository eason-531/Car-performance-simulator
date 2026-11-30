import { describe, expect, it } from 'vitest';
import { findEntry } from '../../data/catalog';
import type { VehicleSpec } from '../../data/types';
import { sim } from '../../test-helpers';
import { axleLoads, axleTractionForce } from '../forces';
import { runAccelerationRun } from '../runners';
import { VehicleSimulator } from '../simulator';
import { msToKmh, rpmToRadS } from '../units';

const spec = (id: string) => findEntry(id)!.sim! as VehicleSpec;
const M5 = '2025-bmw-m5-touring-us-wagon-awd-8at';
const NSX = '2017-acura-nsx-us-coupe-awd-9dct';
const V60 = '2020-volvo-v60-t8-polestar-engineered-us-wagon-awd-8at';
const withoutHybrid = (s: VehicleSpec): VehicleSpec => ({ ...s, hybrid: undefined });

describe('hybrid drive on the engine path', () => {
  it('adds the motors to the engine and makes the car quicker', () => {
    for (const id of [M5, NSX, V60]) {
      const hy = runAccelerationRun(sim(spec(id)), { launch: 'brake-boost' });
      const ice = runAccelerationRun(sim(withoutHybrid(spec(id))), { launch: 'brake-boost' });
      expect(hy.metrics.quarterMileS!).toBeLessThan(ice.metrics.quarterMileS! - 0.1);
    }
  });

  it('holds motor output to the battery limit and engine + motors to the system rating', () => {
    for (const id of [M5, NSX, V60]) {
      const v = sim(spec(id));
      const h = v.hybrid!;
      const s = new VehicleSimulator(v);
      let maxMotor = 0;
      for (let i = 0; i < 20000 && msToKmh(s.state.speed) < 200; i++) {
        s.step(0.001, { throttle: 1, brake: 0 });
        maxMotor = Math.max(maxMotor, s.state.motorPowerKw);
        const engineW = Math.max(0, s.state.engineTorqueNm) * rpmToRadS(s.state.engineRpm);
        expect(s.state.motorPowerKw * 1000).toBeLessThanOrEqual(h.batteryPowerW + 1);
        expect(engineW + s.state.motorPowerKw * 1000).toBeLessThanOrEqual(Math.max(h.systemPowerW, engineW) * 1.001 + 1);
      }
      expect(maxMotor).toBeGreaterThan(10);
    }
  });

  it('gives no motor output with the accelerator up and cuts axle motors above their maximum speed', () => {
    const s = new VehicleSimulator(sim(spec(NSX)));
    s.advance(1, { throttle: 0, brake: 0 });
    expect(s.state.motorPowerKw).toBe(0);
    // The front motors (16,000 rpm through 8.05:1) stop adding above ≈ 245 km/h: only the direct-drive motor remains.
    const v = sim(spec(NSX));
    const fast = new VehicleSimulator(v);
    for (let i = 0; i < 60000 && msToKmh(fast.state.speed) < 252; i++) fast.step(0.001, { throttle: 1, brake: 0 });
    expect(msToKmh(fast.state.speed)).toBeGreaterThanOrEqual(252);
    fast.step(0.001, { throttle: 1, brake: 0 });
    expect(fast.state.motorPowerKw).toBeLessThanOrEqual(v.hybrid!.inputMotor!.peakPowerW / 1000 + 1e-6);
  });
});

const PRIUS = '2023-toyota-prius-limited-awd-us-liftback-awd-ecvt';
const SF90 = '2021-ferrari-sf90-stradale-assetto-fiorano-us-coupe-awd-8dct';

describe('through-the-road hybrid traction (per axle)', () => {
  it('splits the engine force within its range and loses only a saturated axle\'s surplus', () => {
    // Engine on the front only: the front saturates, the rear motor still drives within the rear grip.
    expect(axleTractionForce(5000, 0, 1500, 3000, 4000, [1, 1])).toBe(3000 + 1500);
    // A variable split sends the surplus to the axle with grip left.
    expect(axleTractionForce(5000, 0, 1500, 3000, 4000, [0, 1])).toBe(6500);
    // Front share at least 0.5: best at the front's breakpoint (front 3000, rear 2000 + 1500).
    expect(axleTractionForce(5000, 0, 1500, 3000, 4000, [0.5, 1])).toBe(6500);
    // Both axles saturated: the two grips.
    expect(axleTractionForce(20000, 2000, 2000, 3000, 4000, [0, 1])).toBe(7000);
    // No engine force: the motors alone, each within its axle.
    expect(axleTractionForce(0, 3500, 1000, 3000, 4000, [1, 1])).toBe(3000 + 1000);
    // Engine drag in a shift's torque cut is carried on its axle.
    expect(axleTractionForce(-500, 0, 2000, 3000, 4000, [1, 1])).toBe(-500 + 2000);
  });

  it('deploys a rear axle motor through the rear grip when the engine already saturates the front', () => {
    // V60 T8: engine on the front, ERAD on the rear. Moving the same motor to the front axle (already saturated
    // at launch) leaves it nothing to add, so the rear-motor car is quicker off the line.
    const base = spec(V60);
    const frontMotor: VehicleSpec = { ...base, hybrid: { ...base.hybrid!, axleMotors: base.hybrid!.axleMotors!.map((m) => ({ ...m, axle: 'front' as const })) } };
    const rear = runAccelerationRun(sim(base), { launch: 'brake-boost' });
    const front = runAccelerationRun(sim(frontMotor), { launch: 'brake-boost' });
    expect(front.metrics.sixtyFootS!).toBeGreaterThan(rear.metrics.sixtyFootS! + 0.05);
    expect(front.metrics.zeroTo100KmhS!).toBeGreaterThan(rear.metrics.zeroTo100KmhS! + 0.1);
    // Traction-limited at launch in both, but the rear-motor car transmits more than the front axle's grip alone.
    const s = new VehicleSimulator(sim(base));
    s.advance(0.3, { throttle: 1, brake: 0 });
    expect(s.state.tractionLimited).toBe(true);
    const v = sim(base);
    const frontGrip = v.tireMu * axleLoads(v, s.state.accelFiltered).front;
    expect(s.state.driveForceN).toBeGreaterThan(frontGrip * 0.9);
  });

  it('keeps the front motors driving when the engine saturates the rear axle (NSX, low grip)', () => {
    const base = spec(NSX);
    const slick: VehicleSpec = { ...base, tires: { ...base.tires, gripScale: 0.6 } };
    const v = sim(slick);
    const s = new VehicleSimulator(v);
    s.advance(0.4, { throttle: 1, brake: 0 });
    expect(s.state.tractionLimited).toBe(true);
    const rearGrip = v.tireMu * axleLoads(v, s.state.accelFiltered).rear;
    // More than the saturated rear axle can carry: the Twin Motor Unit adds through the front tires.
    expect(s.state.driveForceN).toBeGreaterThan(rearGrip * 1.05);
  });

  it('holds the battery and system limits on every through-the-road hybrid (Prius, SF90 included)', () => {
    for (const id of [PRIUS, SF90]) {
      const v = sim(spec(id));
      const h = v.hybrid!;
      expect(h.engineFrontShare).not.toBeNull();
      const s = new VehicleSimulator(v);
      for (let i = 0; i < 15000 && msToKmh(s.state.speed) < 160; i++) {
        s.step(0.001, { throttle: 1, brake: 0 });
        const engineW = Math.max(0, s.state.engineTorqueNm) * rpmToRadS(s.state.engineRpm);
        expect(s.state.motorPowerKw * 1000).toBeLessThanOrEqual(h.batteryPowerW + 1);
        expect(engineW + s.state.motorPowerKw * 1000).toBeLessThanOrEqual(Math.max(h.systemPowerW, engineW) * 1.001 + 1);
      }
    }
  });

  it('leaves cars without axle motors on the pooled traction limit', () => {
    expect(sim(spec(M5)).hybrid!.engineFrontShare).toBeNull();
  });
});
