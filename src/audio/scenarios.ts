import { PEDAL_RATE } from '../assist/liveDrive';
import type { VehicleSpec } from '../data/types';
import { FIXED_DT } from '../physics/constants';
import type { DriveMode } from '../physics/gearbox';
import { VehicleSimulator } from '../physics/simulator';
import { kmhToMs, msToKmh } from '../physics/units';
import { buildSimVehicle } from '../tuning/buildSimVehicle';
import type { SoundFrame } from './frames';

/**
 * Scripted drives through the real vehicle simulator, sampled at 60 Hz the way
 * Live Drive hands frames to the sound engine. Used by the sound tests and the
 * before/after review renders.
 */

export interface ScenarioFrame {
  t: number;
  frame: SoundFrame;
  speedKmh: number;
}

export interface Scenario {
  id: ScenarioId;
  title: string;
  frames: ScenarioFrame[];
  durationS: number;
  /** Shifts that started during the recording: start time (s), from → to gear, pedal at the start. */
  shifts: { t: number; from: number; to: number; throttle: number; durationS: number }[];
  /** Paddle requests made by the script, accepted or refused (with the simulator's reason). */
  requests: { t: number; direction: 1 | -1; ok: boolean; reason?: string }[];
}

export type ScenarioId = 'light-downshift' | 'kickdown' | 'wot-upshifts' | 'idle-rev-lift' | 'coast-downshifts' | 'paddle-downshifts';

const FRAME_S = 1 / 60;

export type Pedals = (t: number, speedKmh: number, cruise: number) => { throttle: number; brake: number };

/** Paddle requests at fixed times (manual mode from the start of the recording). */
export type Paddles = readonly { t: number; direction: 1 | -1 }[];

function record(spec: VehicleSpec, settleKmh: number | null, durationS: number, pedals: Pedals, paddles: Paddles = []): Omit<Scenario, 'id' | 'title'> {
  return recordDrive(spec, settleKmh, durationS, pedals, paddles);
}

/** A scripted drive (cruise speed to settle at, or a standing start when null), with optional paddle requests. */
export function recordDrive(spec: VehicleSpec, settleKmh: number | null, durationS: number, pedals: Pedals, paddles: Paddles = [], driveMode: DriveMode = 'normal'): Omit<Scenario, 'id' | 'title'> {
  const vehicle = buildSimVehicle(spec);
  const sim = new VehicleSimulator(vehicle, 'auto');
  sim.driveMode = driveMode;
  const requests: Scenario['requests'] = [];
  let nextPaddle = 0;
  const applied = { throttle: 0, brake: 0 };
  const step = (want: { throttle: number; brake: number }) => {
    const max = PEDAL_RATE * FIXED_DT;
    applied.throttle += Math.max(-max, Math.min(max, want.throttle - applied.throttle));
    applied.brake += Math.max(-max, Math.min(max, want.brake - applied.brake));
    sim.step(FIXED_DT, applied);
  };
  const target = kmhToMs(settleKmh ?? 0);
  // Speed-holding pedal (what a steady foot or cruise control would do).
  const cruise = () => {
    const v = sim.state.speed;
    return v < target - 2 ? 0.45 : Math.max(0, Math.min(0.5, 0.12 + 0.12 * (target - v)));
  };
  if (settleKmh !== null) {
    // Reach and hold the cruise speed (light throttle lets the gearbox settle into a high gear).
    for (let i = 0; i < 40_000; i++) {
      const v = sim.state.speed;
      step({ throttle: cruise(), brake: v > target + 1.5 ? 0.2 : 0 });
      if (i > 15_000 && Math.abs(v - target) < 0.3 && !sim.state.shift && sim.state.timeSinceShift > 4) break;
    }
  } else {
    for (let i = 0; i < 1000; i++) step({ throttle: 0, brake: 1 });
  }
  if (paddles.length > 0) {
    sim.shiftMode = 'manual';
    // Ready to use the paddles: a driver first steps down until the engine is pulling (≥ 2,000 rpm), whatever
    // gear the automatic chose for the steady cruise (Normal runs a high gear at low revs). Not recorded.
    for (let k = 0; k < 6 && sim.state.engineRpm < PADDLE_READY_RPM && sim.state.gear > 1; k++) {
      if (!sim.requestShift(-1).ok) break;
      for (let i = 0; i < 1500 && (sim.state.shift || sim.state.timeSinceShift < 0.6); i++) step({ throttle: cruise(), brake: 0 });
    }
  }
  const frames: ScenarioFrame[] = [];
  const shifts: Scenario['shifts'] = [];
  let next = 0;
  let t = 0;
  let wasShifting = false;
  const steps = Math.round(durationS / FIXED_DT);
  for (let i = 0; i <= steps; i++) {
    while (nextPaddle < paddles.length && paddles[nextPaddle].t <= t + 1e-9) {
      const r = sim.requestShift(paddles[nextPaddle].direction);
      requests.push({ t, direction: paddles[nextPaddle].direction, ok: r.ok, ...(r.reason ? { reason: r.reason } : {}) });
      nextPaddle++;
    }
    const s = sim.state;
    if (s.shift && !wasShifting) shifts.push({ t, from: s.shift.from, to: s.shift.to, throttle: applied.throttle, durationS: s.shift.duration });
    // A shift that starts the step after another ends still counts (consecutive accepted shifts).
    if (s.shift && wasShifting && shifts.length > 0 && (shifts[shifts.length - 1].from !== s.shift.from || shifts[shifts.length - 1].to !== s.shift.to)) {
      shifts.push({ t, from: s.shift.from, to: s.shift.to, throttle: applied.throttle, durationS: s.shift.duration });
    }
    wasShifting = !!s.shift;
    if (t >= next - 1e-9) {
      frames.push({
        t,
        speedKmh: msToKmh(s.speed),
        frame: {
          rpm: s.engineRpm,
          throttle: applied.throttle,
          boostBar: sim.boostBar,
          gear: s.gear,
          shift: s.shift ? { from: s.shift.from, to: s.shift.to, elapsedS: s.shift.elapsed, durationS: s.shift.duration } : null,
          fuelCut: s.fuelCut,
          powerKw: s.motorPowerKw,
        },
      });
      next += FRAME_S;
    }
    if (i < steps) step(pedals(t, msToKmh(s.speed), cruise()));
    t += FIXED_DT;
  }
  return { frames, shifts, requests, durationS };
}

const ramp = (t: number, t0: number, value: number) => (t < t0 ? null : value);

/** Engine speed a driver steps down to before a run of paddle downshifts, rpm. */
const PADDLE_READY_RPM = 2000;

export function scenario(spec: VehicleSpec, id: ScenarioId): Scenario {
  switch (id) {
    case 'light-downshift': {
      // Cruising at 65 km/h in a high gear, then a light, steady pedal asks for more: the lightest pedal
      // (30–65 %) that makes this car's gearbox take a part-throttle downshift (no kickdown).
      let run = null;
      let pedal = 0.3;
      for (; pedal <= 0.65 + 1e-9; pedal += 0.05) {
        const x = pedal;
        run = record(spec, 65, 5, (t, _v, hold) => ({ throttle: ramp(t, 1, x) ?? hold, brake: 0 }));
        if (run.shifts.some((s) => s.t >= 1 && s.to < s.from)) break;
      }
      return { id, title: `Light-pedal downshift (65 km/h, ${Math.round(Math.min(pedal, 0.65) * 100)} % pedal)`, ...run! };
    }
    case 'kickdown':
      // Cruising at 80 km/h, then the pedal to the floor: multi-gear kickdown and full-load pull.
      return { id, title: 'Full-throttle kickdown (80 km/h)', ...record(spec, 80, 5, (t, _v, hold) => ({ throttle: ramp(t, 1, 1) ?? hold, brake: 0 })) };
    case 'wot-upshifts':
      return { id, title: 'Standing start, full throttle through the gears', ...record(spec, null, 9, (t) => ({ throttle: t < 0.6 ? 0 : 1, brake: 0 })) };
    case 'idle-rev-lift':
      // Idle, full-throttle pull, lift (overrun, diverter valve), coast.
      return { id, title: 'Idle, full-throttle pull, lift-off and coast', ...record(spec, null, 8, (t) => ({ throttle: t < 1.5 ? 0 : t < 4.5 ? 1 : 0, brake: 0 })) };
    case 'paddle-downshifts': {
      // Manual mode at 100 km/h, light throttle: three accepted paddle downshifts in quick succession, plus a
      // request during a shift ("Shift in progress") and a final one into an over-rev ("Over-rev protection").
      return { id, title: 'Paddle downshifts (100 km/h, light throttle, with refused requests)', ...record(spec, 100, 5, PADDLE_PEDALS, PADDLE_REQUESTS) };
    }
    case 'coast-downshifts':
      // Off the pedal from 100 km/h with light braking: coasting downshifts.
      return { id, title: 'Coasting downshifts (100 km/h, light braking)', ...record(spec, 100, 7, (t, _v, hold) => ({ throttle: t < 0.8 ? hold : 0, brake: t < 0.8 ? 0 : 0.25 })) };
  }
}

/** The paddle scenario's requests: accepted downshifts in quick succession, plus requests the simulator refuses. */
export const PADDLE_REQUESTS: Paddles = [
  { t: 0.6, direction: -1 }, { t: 0.66, direction: -1 },
  { t: 1.08, direction: -1 }, { t: 2.2, direction: -1 }, { t: 2.25, direction: -1 },
  { t: 3.2, direction: -1 }, { t: 3.8, direction: -1 },
];
export const PADDLE_PEDALS: Pedals = (_t, _v, hold) => ({ throttle: Math.min(hold, 0.15), brake: 0 });

export const SCENARIO_IDS: readonly ScenarioId[] = ['light-downshift', 'kickdown', 'paddle-downshifts', 'wot-upshifts', 'idle-rev-lift', 'coast-downshifts'];
