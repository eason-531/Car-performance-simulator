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

export type ScenarioId = 'light-downshift' | 'kickdown' | 'wot-upshifts' | 'idle-rev-lift' | 'coast-downshifts' | 'paddle-downshifts' | VoiceScenarioId;

/**
 * Voice review across the rev range (idle, low-rpm cruise, light and heavy roll-ons from the same gear and rpm,
 * a full pull with an upshift at the red line and the lift-off after it).
 */
export type VoiceScenarioId = 'idle' | 'low-cruise' | 'rollon-light' | 'rollon-heavy' | 'full-pull';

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

/** Gear of the low-rpm cruise and roll-ons. */
export const ROLL_ON_GEAR = 3;
/** Engine speed of the low-rpm cruise and the start of the roll-ons, as a fraction of the red line (at least 1.5 × idle). */
export const ROLL_ON_START = 0.25;
/** The roll-ons end here (fraction of the red line), or after 6 s of pedal. */
export const ROLL_ON_END = 0.62;
/** Light and heavy roll-on pedal. */
export const ROLL_ON_PEDAL = { light: 0.35, heavy: 1 } as const;

/**
 * A drive in a gear the driver holds (manual mode): settle at `startRpm` in `gear` with a speed-holding pedal, then
 * record from t = 0 while `pedal(t, rpm)` drives (null keeps the speed-holding pedal). Optional upshift request when
 * `upshiftAt(t, rpm)` first returns true. Stops when `stop(t, rpm)` returns true or at `maxS`.
 */
export function fixedGearDrive(
  spec: VehicleSpec,
  gear: number,
  startRpm: number,
  maxS: number,
  pedal: (t: number, rpm: number) => number | null,
  stop: (t: number, rpm: number) => boolean = () => false,
  upshiftAt?: (t: number, rpm: number) => boolean,
): Omit<Scenario, 'id' | 'title'> {
  const vehicle = buildSimVehicle(spec);
  const sim = new VehicleSimulator(vehicle, 'auto');
  const applied = { throttle: 0, brake: 0 };
  const step = (want: { throttle: number; brake: number }) => {
    const max = PEDAL_RATE * FIXED_DT;
    applied.throttle += Math.max(-max, Math.min(max, want.throttle - applied.throttle));
    applied.brake += Math.max(-max, Math.min(max, want.brake - applied.brake));
    sim.step(FIXED_DT, applied);
  };
  const ratio = vehicle.transmission.overallRatios[Math.min(gear, vehicle.transmission.overallRatios.length) - 1];
  const target = ((startRpm * 2 * Math.PI) / 60) * vehicle.wheelRadiusM / ratio;
  const hold = () => Math.max(0, Math.min(0.6, 0.18 + 0.25 * (target - sim.state.speed)));
  for (let i = 0; i < 60_000 && sim.state.speed < target - 0.5; i++) step({ throttle: 0.6, brake: 0 });
  sim.shiftMode = 'manual';
  for (let k = 0; k < 10 && sim.state.gear !== gear; k++) {
    sim.requestShift(gear > sim.state.gear ? 1 : -1);
    for (let i = 0; i < 2500 && (sim.state.shift || sim.state.timeSinceShift < 0.3); i++) step({ throttle: hold(), brake: 0 });
  }
  for (let i = 0; i < 4000; i++) step({ throttle: hold(), brake: sim.state.speed > target + 1 ? 0.2 : 0 });
  const frames: ScenarioFrame[] = [];
  const shifts: Scenario['shifts'] = [];
  const requests: Scenario['requests'] = [];
  let next = 0;
  let t = 0;
  let wasShifting = false;
  let upshifted = false;
  for (;;) {
    const s = sim.state;
    if (upshiftAt && !upshifted && !s.shift && upshiftAt(t, s.engineRpm)) {
      upshifted = true;
      const r = sim.requestShift(1);
      requests.push({ t, direction: 1, ok: r.ok, ...(r.reason ? { reason: r.reason } : {}) });
    }
    if (s.shift && !wasShifting) shifts.push({ t, from: s.shift.from, to: s.shift.to, throttle: applied.throttle, durationS: s.shift.duration });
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
    if (t >= maxS - 1e-9 || stop(t, s.engineRpm)) break;
    const p = pedal(t, s.engineRpm);
    step({ throttle: p ?? hold(), brake: 0 });
    t += FIXED_DT;
  }
  return { frames, shifts, requests, durationS: t };
}

/** Engine speed of the low-rpm cruise and the start of the roll-ons, rpm. */
export function rollOnStartRpm(spec: VehicleSpec): number {
  return Math.max(spec.engine.idleRpm * 1.5, ROLL_ON_START * spec.engine.redlineRpm);
}

function voiceScenario(spec: VehicleSpec, id: VoiceScenarioId): Scenario {
  const red = spec.engine.redlineRpm;
  const r0 = rollOnStartRpm(spec);
  const g = ROLL_ON_GEAR;
  const at = (rpm: number) => `${Math.round(rpm / 100) * 100} rpm`;
  switch (id) {
    case 'idle':
      return { id, title: 'Idle (parked)', ...record(spec, null, 3, () => ({ throttle: 0, brake: 1 })) };
    case 'low-cruise':
      return { id, title: `Low-rpm cruise (gear ${g}, ${at(r0)}, speed-holding pedal)`, ...fixedGearDrive(spec, g, r0, 3, () => null) };
    case 'rollon-light':
    case 'rollon-heavy': {
      const pedal = id === 'rollon-light' ? ROLL_ON_PEDAL.light : ROLL_ON_PEDAL.heavy;
      return {
        id,
        title: `${id === 'rollon-light' ? 'Light' : 'Heavy'} roll-on (gear ${g} from ${at(r0)}, ${Math.round(pedal * 100)} % pedal)`,
        ...fixedGearDrive(spec, g, r0, 7, (t) => (t < 1 ? null : pedal), (t, rpm) => t > 1 && rpm > ROLL_ON_END * red),
      };
    }
    case 'full-pull': {
      // Full throttle in 2nd from 30 % of the red line, upshift at the red line, 1.4 s in 3rd, then lift-off.
      let shiftT = -1;
      return {
        id,
        title: `Full pull (gear 2 from ${at(0.3 * red)}), upshift at the red line, lift-off`,
        ...fixedGearDrive(
          spec, 2, 0.3 * red, 14,
          (t) => (t < 0.5 ? null : shiftT >= 0 && t > shiftT + 1.4 ? 0 : 1),
          (t) => shiftT >= 0 && t > shiftT + 3.9,
          (t, rpm) => {
            const go = rpm >= 0.985 * red;
            if (go) shiftT = t;
            return go;
          },
        ),
      };
    }
  }
}

/** Engine speed a driver steps down to before a run of paddle downshifts, rpm. */
const PADDLE_READY_RPM = 2000;

export function scenario(spec: VehicleSpec, id: ScenarioId): Scenario {
  switch (id) {
    case 'idle':
    case 'low-cruise':
    case 'rollon-light':
    case 'rollon-heavy':
    case 'full-pull':
      return voiceScenario(spec, id);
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
export const VOICE_SCENARIO_IDS: readonly VoiceScenarioId[] = ['idle', 'low-cruise', 'rollon-light', 'rollon-heavy', 'full-pull'];
