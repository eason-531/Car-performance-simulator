import { describe, expect, it } from 'vitest';
import { LiveDriveLoop } from '../../assist/liveDrive';
import { findVehicle } from '../../data/vehicles';
import type { VehicleSpec } from '../../data/types';
import { lexus, sim, skoda } from '../../test-helpers';
import { FIXED_DT } from '../constants';
import { NEUTRAL_ENGAGE_GUARD_MS, NEUTRAL_ENGAGE_RPM_ABOVE_IDLE, VehicleSimulator, neutralTargetRpm } from '../simulator';
import type { DriverInput } from '../types';
import { msToKmh } from '../units';

/**
 * Neutral (owner request, December 12): N in Live Drive to rev the engine at a standstill, and also while
 * driving. Nothing drives the wheels; the accelerator asks for an engine speed (a rev governor) up to the rev
 * limiter; leaving N picks the gear for the road speed.
 */

const byId = (id: string): VehicleSpec => findVehicle(id)!;
const gr86 = byId('2022-toyota-gr86-premium-us-coupe-rwd-6mt');
const civic = byId('2022-honda-civic-sport-touring-1-5t-us-hatch-fwd-cvt');
const taycan = byId('2020-porsche-taycan-turbo-s-us-sedan-awd-ev2');
const lfa = byId('2012-lexus-lfa-us-coupe-rwd-6amt');

const run = (s: VehicleSimulator, seconds: number, input: DriverInput, each?: (s: VehicleSimulator) => void) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) {
    s.step(FIXED_DT, input);
    each?.(s);
  }
};
const FULL: DriverInput = { throttle: 1, brake: 0 };
const OFF: DriverInput = { throttle: 0, brake: 0 };

describe('neutral at a standstill', () => {
  for (const spec of [lexus, skoda, gr86, civic, lfa]) {
    it(`${spec.shortName}: the pedal floored revs to the limiter and bounces there; the car does not move`, () => {
      const s = new VehicleSimulator(sim(spec));
      // At rest on the brake (in D the car would creep), then N and off the brake.
      run(s, 1, { throttle: 0, brake: 1 });
      expect(s.setNeutral(true).ok).toBe(true);
      let reached: number | null = null;
      let cuts = 0;
      let lastCut = false;
      run(s, 4, FULL, (x) => {
        if (reached === null && x.state.fuelCut) reached = x.state.time;
        if (x.state.fuelCut && !lastCut) cuts++;
        lastCut = x.state.fuelCut;
        expect(x.state.speed).toBe(0);
        expect(x.state.engineRpm).toBeLessThan(spec.engine.revLimitRpm + 400);
      });
      // A free engine reaches its limiter within a couple of seconds (turbo engines a little later) and bounces on it.
      expect(reached).not.toBeNull();
      expect(reached! - 1).toBeLessThan(2.5);
      expect(cuts).toBeGreaterThan(3);
      expect(s.state.driveForceN).toBe(0);
      // Off the pedal it falls back to idle.
      run(s, 4, OFF);
      expect(s.state.engineRpm).toBeGreaterThan(spec.engine.idleRpm - 100);
      expect(s.state.engineRpm).toBeLessThan(spec.engine.idleRpm + 150);
    });
  }

  it('a part pedal holds a steady engine speed, higher with more pedal', () => {
    const held = [0.2, 0.4, 0.6].map((pedal) => {
      const s = new VehicleSimulator(sim(lexus));
      s.setNeutral(true);
      run(s, 5, { throttle: pedal, brake: 0 });
      const a = s.state.engineRpm;
      run(s, 1, { throttle: pedal, brake: 0 });
      // Steady: within 100 rpm over the last second, below the limiter, near what the pedal asks for.
      expect(Math.abs(s.state.engineRpm - a)).toBeLessThan(100);
      expect(s.state.fuelCut).toBe(false);
      const target = neutralTargetRpm(lexus.engine.idleRpm, lexus.engine.revLimitRpm, pedal);
      expect(s.state.engineRpm).toBeGreaterThan(target - 600);
      expect(s.state.engineRpm).toBeLessThan(target + 50);
      return s.state.engineRpm;
    });
    expect(held[1]).toBeGreaterThan(held[0] + 500);
    expect(held[2]).toBeGreaterThan(held[1] + 500);
  });

  it('paddles are refused in N', () => {
    const s = new VehicleSimulator(sim(skoda), 'manual');
    s.setNeutral(true);
    expect(s.requestShift(1)).toEqual({ ok: false, reason: expect.stringMatching(/neutral/i) });
  });
});

describe('neutral while driving', () => {
  it('the car coasts like a car out of gear, the engine idles or revs freely, and drive comes back in a fitting gear', () => {
    const s = new VehicleSimulator(sim(lexus));
    run(s, 30, { throttle: 0.6, brake: 0 });
    const v0 = s.state.speed;
    expect(msToKmh(v0)).toBeGreaterThan(100);
    expect(s.setNeutral(true).ok).toBe(true);
    // Off the pedal: no engine braking, the engine drops to idle; the car slows only by drag and rolling resistance.
    run(s, 3, OFF);
    expect(s.state.engineRpm).toBeLessThan(lexus.engine.idleRpm + 150);
    const coastDecel = (v0 - s.state.speed) / 3;
    expect(coastDecel).toBeGreaterThan(0);
    expect(coastDecel).toBeLessThan(1);
    // The pedal now only revs the engine: no drive force, the car keeps slowing.
    const v1 = s.state.speed;
    run(s, 1.5, FULL, (x) => expect(x.state.driveForceN).toBe(0));
    expect(s.state.speed).toBeLessThan(v1);
    expect(s.state.engineRpm).toBeGreaterThan(5000);
    // Back to drive at speed (pedal still floored is fine when moving): a gear for the road speed, and it pulls again.
    expect(s.setNeutral(false).ok).toBe(true);
    expect(s.neutral).toBe(false);
    const g = s.state.gear;
    expect(g).toBeGreaterThan(2);
    expect(s.inputRpmInGear(g)).toBeLessThan(lexus.engine.revLimitRpm);
    const v2 = s.state.speed;
    run(s, 2, FULL);
    expect(s.state.speed).toBeGreaterThan(v2 + 1);
    expect(s.state.driveForceN).toBeGreaterThan(0);
  });

  it('a manual gearbox and a dual-clutch re-engage through their clutch at speed', () => {
    for (const spec of [gr86, skoda]) {
      const s = new VehicleSimulator(sim(spec));
      run(s, 12, FULL);
      s.setNeutral(true);
      run(s, 2, OFF);
      s.setNeutral(false);
      run(s, 1.5, { throttle: 0.5, brake: 0 });
      // Synchronised again: the engine turns with the wheels in the chosen gear.
      expect(Math.abs(s.state.engineRpm - s.inputRpmInGear(s.state.gear))).toBeLessThan(60);
      expect(s.state.coupling).toBe('locked');
    }
  });

  it('an electric car coasts in N (no drive, no regeneration, no creep) and drives again after', () => {
    const s = new VehicleSimulator(sim(taycan));
    s.setNeutral(true);
    run(s, 2, OFF);
    expect(s.state.speed).toBe(0);
    run(s, 1, FULL, (x) => expect(x.state.driveForceN).toBe(0));
    expect(s.state.speed).toBe(0);
    // An electric car has no engine to wait for: drive engages at once, pedal or not.
    expect(s.setNeutral(false).ok).toBe(true);
    expect(s.neutral).toBe(false);
    run(s, 2, FULL);
    expect(msToKmh(s.state.speed)).toBeGreaterThan(30);
  });
});

describe('leaving neutral near a standstill', () => {
  it('waits for the revs to drop, closing the throttle even with the pedal held, then drives', () => {
    for (const pedalHeld of [false, true]) {
      const s = new VehicleSimulator(sim(lexus));
      s.setNeutral(true);
      run(s, 2, FULL);
      expect(s.state.fuelCut || s.state.engineRpm > 5500).toBe(true);
      // Selecting drive is never refused; it engages once the engine is back near idle, with no drive meanwhile.
      expect(s.setNeutral(false).ok).toBe(true);
      expect(s.engagingDrive).toBe(true);
      expect(s.neutral).toBe(true);
      const input = pedalHeld ? FULL : OFF;
      let engagedAtRpm: number | null = null;
      let waited = 0;
      run(s, 5, input, (x) => {
        if (engagedAtRpm === null) {
          if (!x.neutral) engagedAtRpm = x.state.engineRpm;
          else {
            waited += FIXED_DT;
            expect(x.state.driveForceN).toBe(0);
          }
        }
      });
      expect(engagedAtRpm).not.toBeNull();
      expect(engagedAtRpm!).toBeLessThanOrEqual(lexus.engine.idleRpm + NEUTRAL_ENGAGE_RPM_ABOVE_IDLE + 50);
      // From the limiter the engine needs about three seconds to come down on its own friction.
      expect(waited).toBeLessThan(3.5);
      expect(s.engagingDrive).toBe(false);
      // With the pedal still held, the car then drives off from idle; released, it creeps.
      if (pedalHeld) expect(msToKmh(s.state.speed)).toBeGreaterThan(20);
      else expect(msToKmh(s.state.speed)).toBeLessThan(10);
    }
  });

  it('choosing N again cancels a pending engagement', () => {
    const s = new VehicleSimulator(sim(lexus));
    s.setNeutral(true);
    run(s, 1, FULL);
    s.setNeutral(false);
    expect(s.engagingDrive).toBe(true);
    s.setNeutral(true);
    expect(s.engagingDrive).toBe(false);
    run(s, 4, OFF);
    expect(s.neutral).toBe(true);
  });

  it('above walking pace it engages at once, whatever the revs', () => {
    const s = new VehicleSimulator(sim(skoda));
    run(s, 3, FULL);
    expect(s.state.speed).toBeGreaterThan(NEUTRAL_ENGAGE_GUARD_MS);
    s.setNeutral(true);
    run(s, 0.5, FULL);
    expect(s.setNeutral(false).ok).toBe(true);
    expect(s.neutral).toBe(false);
  });

  it('Reset leaves neutral', () => {
    const s = new VehicleSimulator(sim(lexus));
    s.setNeutral(true);
    s.reset();
    expect(s.neutral).toBe(false);
  });
});

describe('neutral in Live Drive', () => {
  it('selecting N cancels Auto Drive and cruise (the set speed stays), and they are refused while in N', () => {
    const loop = new LiveDriveLoop(sim(skoda));
    for (let i = 0; i < Math.round(8 / FIXED_DT); i++) loop.step({ throttle: 0.7, brake: 0 });
    expect(loop.cruiseSet().ok).toBe(true);
    expect(loop.engage()).toBe(true);
    expect(loop.automated).toBe(true);
    expect(loop.setNeutral(true).ok).toBe(true);
    expect(loop.automated).toBe(false);
    expect(loop.cruise.setKmh).not.toBeNull();
    expect(loop.engage()).toBe(false);
    expect(loop.cruiseSet()).toEqual({ ok: false, message: 'In neutral: select drive (N) first' });
    expect(loop.cruiseResume()).toEqual({ ok: false, message: 'In neutral: select drive (N) first' });
    // Coasting in N on the open road, then back to drive.
    const v = loop.sim.state.speed;
    for (let i = 0; i < Math.round(2 / FIXED_DT); i++) loop.step({ throttle: 0, brake: 0 });
    expect(loop.sim.state.speed).toBeLessThan(v);
    expect(loop.setNeutral(false).ok).toBe(true);
    expect(loop.engage()).toBe(true);
    expect(msToKmh(loop.sim.state.speed)).toBeGreaterThan(10);
  });
});
