import { describe, expect, it } from 'vitest';
import { LiveDriveLoop } from '../../assist/liveDrive';
import { PLAYABLE } from '../../data/catalog';
import type { VehicleSpec } from '../../data/types';
import { lexus, sim, skoda } from '../../test-helpers';
import { FIXED_DT } from '../constants';
import { DOWNSHIFT_CONFIRM_S, autoShiftTarget, ecoFloorRpm, type DriveMode, type ShiftContext } from '../gearbox';
import { VehicleSimulator } from '../simulator';
import { kmhToMs } from '../units';

/**
 * The global drive mode (owner request, December 3): every car with gears, holding a steady speed that needs
 * little power, runs like a modern economy-minded automatic in Normal (the highest gear that keeps the engine
 * above its cruising floor with torque in reserve), and holds lower gears in Sport. Full throttle and kickdown
 * are the same in both, so timed runs and benchmarks do not change.
 */

const stepped = PLAYABLE.filter((spec) => {
  const v = sim(spec);
  return !v.electric && !v.transmission.cvt;
});
const cadillac = PLAYABLE.find((p) => p.id === '2022-cadillac-ct5-v-blackwing-10at-us-sedan-rwd-10at')!;
const taycan = PLAYABLE.find((p) => p.id.includes('taycan'))!;
const ioniqN = PLAYABLE.find((p) => p.id === '2025-hyundai-ioniq-5-n-us-cuv-awd-ev')!;

/**
 * Accelerate (pedal 0.6), hold the speed with the game's own cruise control, and watch the gear while it holds.
 * The first 15 s after SET are settling: the gear picked while the cruise pedal is still near zero can take one
 * load-based downshift when the controller finds the pedal it needs.
 */
function cruise(spec: VehicleSpec, mode: DriveMode, kmh: number, opts: { virtual?: boolean; holdS?: number } = {}) {
  const loop = new LiveDriveLoop(sim(spec), 'auto');
  loop.sim.driveMode = mode;
  if (opts.virtual) loop.sim.setVirtualShift(true);
  const s = loop.sim;
  const target = kmhToMs(kmh);
  let i = 0;
  for (; i < 60 / FIXED_DT && s.state.speed < target; i++) loop.step({ throttle: 0.6, brake: 0 });
  loop.cruiseSet();
  const settle = Math.round(15 / FIXED_DT);
  const hold = Math.round((opts.holdS ?? 15) / FIXED_DT);
  let changes = 0;
  let gear = -1;
  for (let k = 0; k < settle + hold; k++) {
    loop.step({ throttle: 0, brake: 0 });
    if (k === settle) gear = s.state.gear;
    else if (k > settle && s.state.gear !== gear) {
      changes++;
      gear = s.state.gear;
    }
  }
  return { gear: s.state.gear, top: s.gearCount, rpm: s.state.engineRpm, changes, pedal: loop.applied.throttle };
}

describe('drive modes: steady cruising', () => {
  it(`every car with gears (${stepped.length}) at 80 km/h: Normal holds an economy gear, Sport a lower one; neither hunts`, () => {
    const rows: string[] = [];
    for (const spec of stepped) {
      const n = cruise(spec, 'normal', 80);
      const sp = cruise(spec, 'sport', 80);
      rows.push(`${spec.id} N g${n.gear}/${n.top} ${Math.round(n.rpm)} · S g${sp.gear} ${Math.round(sp.rpm)}`);
      expect(n.changes, spec.id).toBe(0);
      expect(sp.changes, spec.id).toBe(0);
      expect(n.gear, spec.id).toBeGreaterThanOrEqual(sp.gear);
      expect(n.rpm, spec.id).toBeLessThanOrEqual(sp.rpm + 1);
      // Normal: below 2,000 rpm unless the gearing cannot (top gear), Sport: keeps the engine up.
      if (n.gear < n.top) expect(n.rpm, spec.id).toBeLessThan(2000);
      if (sp.gear < sp.top) expect(sp.rpm, spec.id).toBeGreaterThan(1800);
    }
    expect(rows.length).toBe(stepped.length);
  }, 180_000);

  it.each([
    ['Cadillac CT5-V 10-speed', cadillac],
    ['Lexus IS 200t 8-speed', lexus],
    ['Škoda Superb DSG', skoda],
  ] as [string, VehicleSpec][])('%s: economy gears at 50, 80 and 110 km/h in Normal', (_, spec) => {
    for (const kmh of [50, 80, 110]) {
      const n = cruise(spec, 'normal', kmh);
      const sp = cruise(spec, 'sport', kmh);
      expect(n.changes + sp.changes).toBe(0);
      expect(n.gear).toBeGreaterThan(sp.gear);
      // Above the cruising floor (no lugging) and well below Sport.
      expect(n.rpm).toBeGreaterThan(ecoFloorRpm(sim(spec).engine.idleRpm) * 0.95);
      expect(sp.rpm - n.rpm).toBeGreaterThan(400);
    }
    // The Cadillac's 10-speed: 9th or higher at 80 km/h (it used to sit in 7th at ~1,870 rpm).
    if (spec === cadillac) expect(cruise(spec, 'normal', 80).gear).toBeGreaterThanOrEqual(9);
  }, 120_000);

  it('the simulated e-Shift gears (Ioniq 5 N) follow the drive mode too', () => {
    const n = cruise(ioniqN, 'normal', 80, { virtual: true });
    const sp = cruise(ioniqN, 'sport', 80, { virtual: true });
    expect(n.changes + sp.changes).toBe(0);
    expect(n.gear).toBeGreaterThan(sp.gear);
  }, 60_000);

  it('the Taycan’s two-speed axle: Normal cruises in second, Sport keeps first below the change speed (Porsche)', () => {
    expect(cruise(taycan, 'normal', 80).gear).toBe(2);
    expect(cruise(taycan, 'sport', 80).gear).toBe(1);
    // A gentle start in Normal is in second; a deep pedal from rest uses first in both modes.
    for (const [mode, pedal, gear] of [['normal', 0.3, 2], ['normal', 1, 1], ['sport', 0.3, 1], ['sport', 1, 1]] as [DriveMode, number, number][]) {
      const s = new VehicleSimulator(sim(taycan), 'auto');
      s.driveMode = mode;
      for (let i = 0; i < 300; i++) s.step(FIXED_DT, { throttle: pedal, brake: 0 });
      expect(s.state.gear, `${mode} ${pedal}`).toBe(gear);
    }
  }, 60_000);
});

describe('drive modes: full throttle is the same in both', () => {
  it(`every playable car (${PLAYABLE.length}): a full-throttle run from rest is identical in Normal and Sport`, () => {
    for (const spec of PLAYABLE) {
      const trace = (mode: DriveMode) => {
        const s = new VehicleSimulator(sim(spec), 'auto');
        s.driveMode = mode;
        const out: number[] = [];
        for (let i = 0; i < 12 / FIXED_DT; i++) {
          s.step(FIXED_DT, { throttle: 1, brake: 0 });
          if (i % 100 === 0) out.push(s.state.speed, s.state.gear, s.state.engineRpm);
        }
        return out;
      };
      expect(trace('sport'), spec.id).toEqual(trace('normal'));
    }
  }, 120_000);

  /**
   * A rolling full-throttle request from a matched state: the same gentle drive-away (in Normal, so both runs share
   * it), then the drive mode, an optional time since the last shift (inside or past the boxes' shift cooldowns),
   * and the pedal to the floor. Returns the gear it was in, the shifts made (step: from→to) and a trace.
   */
  function rollingFullThrottle(spec: VehicleSpec, mode: DriveMode, kmh: number, sinceShiftS: number | null, seconds = 3) {
    const s = new VehicleSimulator(sim(spec), 'auto');
    for (let i = 0; i < 30 / FIXED_DT && s.state.speed < kmhToMs(kmh); i++) s.step(FIXED_DT, { throttle: 0.4, brake: 0 });
    s.driveMode = mode;
    if (sinceShiftS !== null) s.state.timeSinceShift = sinceShiftS;
    const gear = s.state.gear;
    const shifts: string[] = [];
    const trace: number[] = [];
    for (let i = 0; i < seconds / FIXED_DT; i++) {
      s.step(FIXED_DT, { throttle: 1, brake: 0 });
      if (s.state.shift && s.state.shift.elapsed <= FIXED_DT * 1.5) shifts.push(`${i}: ${s.state.shift.from}→${s.state.shift.to}`);
      if (i % 50 === 0) trace.push(s.state.speed, s.state.gear, s.state.engineRpm);
    }
    return { gear, shifts, trace };
  }

  it('the Taycan’s two-speed axle: a rolling kickdown from second is the same in Normal and Sport, inside or past the shift cooldown', () => {
    for (const since of [0.1, 0.39, 0.6, null]) {
      const n = rollingFullThrottle(taycan, 'normal', 36, since);
      const sp = rollingFullThrottle(taycan, 'sport', 36, since);
      expect(n.gear, `since ${since}`).toBe(2);
      // First gear at once in both (Codex P2: Normal used to wait until 0.4 s after the last shift).
      expect(n.shifts[0], `since ${since}`).toBe('0: 2→1');
      expect(sp.shifts, `since ${since}`).toEqual(n.shifts);
      expect(sp.trace, `since ${since}`).toEqual(n.trace);
    }
  }, 60_000);

  it(`every playable car (${PLAYABLE.length}): a rolling full-throttle request from a matched state is identical in Normal and Sport`, () => {
    for (const spec of PLAYABLE) {
      for (const since of [0.1, null]) {
        const n = rollingFullThrottle(spec, 'normal', 45, since, 2.5);
        const sp = rollingFullThrottle(spec, 'sport', 45, since, 2.5);
        expect(sp.shifts, `${spec.id} since ${since}`).toEqual(n.shifts);
        expect(sp.trace, `${spec.id} since ${since}`).toEqual(n.trace);
      }
    }
  }, 240_000);

  it('a kickdown from an economy cruise is immediate (no part-throttle downshift on the way, no confirmation wait)', () => {
    const loop = new LiveDriveLoop(sim(lexus), 'auto');
    const s = loop.sim;
    for (let i = 0; i < 40 / FIXED_DT && s.state.speed < kmhToMs(80); i++) loop.step({ throttle: 0.6, brake: 0 });
    for (let i = 0; i < 15 / FIXED_DT; i++) loop.step({ throttle: 0.2, brake: 0 });
    const before = s.state.gear;
    const shifts: { from: number; to: number; pedal: number }[] = [];
    for (let i = 0; i < 1.5 / FIXED_DT; i++) {
      loop.step({ throttle: 1, brake: 0 });
      if (s.state.shift && s.state.shift.elapsed <= FIXED_DT * 1.5) shifts.push({ from: s.state.shift.from, to: s.state.shift.to, pedal: loop.applied.throttle });
    }
    expect(shifts.length).toBe(1);
    expect(shifts[0].from).toBe(before);
    expect(before - shifts[0].to).toBeGreaterThanOrEqual(2);
    expect(shifts[0].pedal).toBeGreaterThanOrEqual(0.85);
  }, 60_000);
});

describe('drive modes: the shift rules', () => {
  const t = sim(lexus).transmission;
  const base: ShiftContext = { gear: 4, inputRpm: 2000, throttle: 0.2, timeSinceShift: 5, idleRpm: 700, brake: 0 };

  it('Normal upshifts (economy) into a gear that keeps the floor and torque in reserve; Sport does not', () => {
    // Pedal needed in gear g scales with the ratio (a flat engine): 0.2 in 4th.
    const loadIn = (g: number) => (0.2 * t.overallRatios[3]) / t.overallRatios[g - 1];
    const target = autoShiftTarget(t, { ...base, loadIn });
    expect(target).not.toBeNull();
    const rpm = (g: number) => (2000 * t.overallRatios[g - 1]) / t.overallRatios[3];
    expect(target!).toBeGreaterThan(4);
    expect(rpm(target!)).toBeGreaterThanOrEqual(ecoFloorRpm(700));
    expect(loadIn(target!)).toBeLessThanOrEqual(0.5);
    expect(autoShiftTarget(t, { ...base, loadIn, mode: 'sport' })).toBeNull();
    // Not while braking, not straight after a shift, not with a deep pedal, not when the engine would need more than half.
    expect(autoShiftTarget(t, { ...base, loadIn, brake: 0.3 })).toBeNull();
    expect(autoShiftTarget(t, { ...base, loadIn, timeSinceShift: 0.5 })).toBeNull();
    // A deep pedal is not an economy case: no upshift (here the box downshifts for the load instead).
    expect(autoShiftTarget(t, { ...base, loadIn, throttle: 0.7 }) ?? 0).toBeLessThan(4);
    expect(autoShiftTarget(t, { ...base, loadIn: () => 0.8 })).toBeNull();
  });

  it('an economy upshift never lands where the next decision would be a downshift back (hysteresis)', () => {
    for (let rpm = 1200; rpm <= 3500; rpm += 50) {
      for (let pedal = 0.02; pedal < 0.6; pedal += 0.02) {
        const loadIn = (g: number) => (pedal * t.overallRatios[3]) / t.overallRatios[g - 1];
        const g = autoShiftTarget(t, { ...base, inputRpm: rpm, throttle: pedal, loadIn });
        if (g === null || g <= 4) continue;
        const rpmNew = (rpm * t.overallRatios[g - 1]) / t.overallRatios[3];
        // In the new gear, with the pedal it needs there (plus a cruise controller's correction), no downshift.
        const back = autoShiftTarget(t, { ...base, gear: g, inputRpm: rpmNew, throttle: Math.min(0.84, loadIn(g) + 0.1), timeSinceShift: 2, loadIn: (h) => (loadIn(g) * t.overallRatios[g - 1]) / t.overallRatios[h - 1] });
        expect(back === null || back > g, `${rpm} rpm pedal ${pedal.toFixed(2)}: ${g} then ${back}`).toBe(true);
      }
    }
  });

  it('a brief part-throttle stab does not downshift; a held one does (the box filters the pedal)', () => {
    const run = (stabS: number) => {
      const loop = new LiveDriveLoop(sim(lexus), 'auto');
      const s = loop.sim;
      for (let i = 0; i < 40 / FIXED_DT && s.state.speed < kmhToMs(70); i++) loop.step({ throttle: 0.6, brake: 0 });
      for (let i = 0; i < 15 / FIXED_DT; i++) loop.step({ throttle: 0.18, brake: 0 });
      const gear = s.state.gear;
      let lowest = gear;
      for (let i = 0; i < stabS / FIXED_DT; i++) {
        loop.step({ throttle: 0.7, brake: 0 });
        lowest = Math.min(lowest, s.state.gear);
      }
      for (let i = 0; i < 0.5 / FIXED_DT; i++) {
        loop.step({ throttle: 0.18, brake: 0 });
        lowest = Math.min(lowest, s.state.gear);
      }
      return { before: gear, lowest };
    };
    const brief = run(DOWNSHIFT_CONFIRM_S.normal * 0.5);
    expect(brief.lowest).toBe(brief.before);
    const held = run(1.5);
    expect(held.lowest).toBeLessThan(held.before);
  }, 60_000);
});
