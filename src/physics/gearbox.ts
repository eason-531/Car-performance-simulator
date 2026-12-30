import type { Curve } from './curve';
import type { SimTransmission } from './types';
import { lerp } from './units';

/**
 * Gearbox helpers and the automatic shift schedule (TCU logic).
 */

/**
 * A continuous e-CVT (power split): no driver-selectable steps and no Step Shift program, so no Manual mode,
 * paddles or shift lights. Accepts the catalog transmission or the simulator's.
 */
export function isContinuousCvt(t: { cvt?: { simulatedSteps?: boolean } }): boolean {
  return t.cvt?.simulatedSteps === false;
}

/** Engine-side rpm of the gearbox input shaft for a wheel speed. */
export function inputRpmFromWheel(wheelRpm: number, transmission: SimTransmission, gear: number): number {
  return wheelRpm * transmission.overallRatios[gear - 1];
}

/**
 * Best full-throttle upshift points: for each gear, the rpm at which the wheel
 * force available in the next gear (at the same road speed) catches up with
 * the current gear. Falls back to the TCU's maximum upshift rpm.
 */
export function computeWotUpshiftRpms(
  torque: Curve,
  overallRatios: readonly number[],
  maxAutoUpshiftRpm: number,
  revLimitRpm: number,
): number[] {
  const result: number[] = [];
  for (let g = 0; g < overallRatios.length - 1; g++) {
    const current = overallRatios[g];
    const next = overallRatios[g + 1];
    let shiftRpm = maxAutoUpshiftRpm;
    for (let rpm = 2500; rpm <= maxAutoUpshiftRpm; rpm += 10) {
      const nextRpm = (rpm * next) / current;
      if (torque.at(nextRpm) * next >= torque.at(rpm) * current) {
        shiftRpm = rpm;
        break;
      }
    }
    result.push(shiftRpm);
  }
  result.push(revLimitRpm);
  return result;
}

/**
 * Drive mode: one global setting for every car. Today it only changes the
 * automatic gear choice; full throttle and kickdown are the same in both.
 *  · normal — economy: a steady, light pedal runs in the highest gear that
 *    keeps the engine above its cruising floor with torque in reserve;
 *  · sport — holds lower gears: later part-throttle upshifts, a higher rpm
 *    floor and earlier downshifts.
 */
export type DriveMode = 'normal' | 'sport';
export const DRIVE_MODES: readonly DriveMode[] = ['normal', 'sport'];

export interface ShiftContext {
  gear: number;
  /** Input-shaft rpm in the current gear (from road speed). */
  inputRpm: number;
  throttle: number;
  timeSinceShift: number;
  idleRpm: number;
  /** Drive mode (normal when omitted). */
  mode?: DriveMode;
  /** Brake pedal 0..1: no economy upshift while braking. */
  brake?: number;
  /**
   * Pedal (fraction of the available torque) the engine would need in gear `g`
   * at the same road speed to give the same wheel torque as now. Without it no
   * economy upshift is made.
   */
  loadIn?: (gear: number) => number;
  /** Lowest rpm the engine cruises at in Normal (economy) mode. */
  floorRpm?: number;
}

const PART_THROTTLE_UPSHIFT_RPM = 1700;
const MIN_RPM_AFTER_UPSHIFT = 1050;
const COAST_DOWNSHIFT_RPM = 1100;
const WOT_DOWNSHIFT_RPM = 3300;
/** Normal: the economy upshift runs on a steady pedal below this (above it the throttle map decides). */
const ECO_MAX_PEDAL = 0.6;
/** …and only after the gear has been held this long, s. */
const ECO_SETTLE_S = 1;
/** Normal: an economy upshift needs at most this pedal in the new gear (the rest is reserve). */
const ECO_UP_LOAD = 0.5;
/** Normal: the economy upshift lands this far above the new gear's downshift point… */
const ECO_HYSTERESIS = 1.12;
/** …even with this much more pedal than predicted (a cruise controller's correction after the shift). */
const ECO_LOAD_MARGIN = 0.1;
/** Normal: the default cruising floor, rpm (an engine idling high keeps 1.55 × idle). */
export const ECO_FLOOR_RPM = 1150;
/** Sport: part-throttle upshifts start here (or just under the full-throttle point), rpm. */
const SPORT_UPSHIFT_RPM = 3200;
/** Sport: below full throttle no upshift lands under this, rpm. */
const SPORT_FLOOR_RPM = 2000;
/** Sport: coasting downshift point (engine braking, ready to pull), rpm. */
const SPORT_COAST_DOWNSHIFT_RPM = 1800;

export function ecoFloorRpm(idleRpm: number): number {
  return Math.max(ECO_FLOOR_RPM, idleRpm * 1.55);
}

function upshiftRpm(t: SimTransmission, gear: number, throttle: number, mode: DriveMode): number {
  const wot = t.wotUpshiftRpm[gear - 1];
  if (throttle >= 0.9) return wot;
  if (mode === 'sport') return lerp(Math.min(SPORT_UPSHIFT_RPM, wot * 0.95), wot, (throttle / 0.9) ** 1.2);
  return lerp(PART_THROTTLE_UPSHIFT_RPM, wot, (throttle / 0.9) ** 1.6);
}

/** Below this input rpm the box shifts down (the same 3300 rpm at full throttle in every mode). */
function downshiftRpm(throttle: number, mode: DriveMode, floorRpm: number): number {
  if (mode === 'sport') return lerp(SPORT_COAST_DOWNSHIFT_RPM, WOT_DOWNSHIFT_RPM, throttle ** 1.3);
  return lerp(Math.min(COAST_DOWNSHIFT_RPM, floorRpm * 0.88), WOT_DOWNSHIFT_RPM, throttle ** 2);
}

/**
 * Automatic-mode shift decision. Returns the gear to shift to, or null.
 * Includes multi-gear kickdown at full throttle, and in Normal mode the
 * economy upshift: with a steady light pedal, the highest gear whose rpm stays
 * at or above the cruising floor, that needs no more than half the available
 * torque for the same wheel torque, and that lands clear of its own downshift
 * point (so the next decision cannot be a downshift back).
 */
export function autoShiftTarget(t: SimTransmission, ctx: ShiftContext): number | null {
  const n = t.overallRatios.length;
  const { gear, inputRpm, throttle, timeSinceShift } = ctx;
  const mode = ctx.mode ?? 'normal';
  const floor = ctx.floorRpm ?? ecoFloorRpm(ctx.idleRpm);
  const rpmIn = (g: number) => (inputRpm * t.overallRatios[g - 1]) / t.overallRatios[gear - 1];

  if (gear < n && timeSinceShift > 0.25) {
    const minAfter = mode === 'sport' && throttle < 0.9 ? SPORT_FLOOR_RPM : MIN_RPM_AFTER_UPSHIFT;
    if (inputRpm >= upshiftRpm(t, gear, throttle, mode) && rpmIn(gear + 1) >= minAfter) return gear + 1;
  }

  if (mode === 'normal' && ctx.loadIn && gear < n && throttle >= 0.02 && throttle < ECO_MAX_PEDAL && (ctx.brake ?? 0) < 0.05 && timeSinceShift > ECO_SETTLE_S) {
    for (let g = n; g > gear; g--) {
      const rpm = rpmIn(g);
      if (rpm < floor) continue;
      const load = ctx.loadIn(g);
      if (load <= ECO_UP_LOAD && rpm >= downshiftRpm(Math.min(1, load + ECO_LOAD_MARGIN), mode, floor) * ECO_HYSTERESIS) return g;
    }
  }

  if (gear > 1) {
    if (throttle >= 0.85 && timeSinceShift > 0.4) {
      for (let g = 1; g < gear; g++) {
        if (rpmIn(g) < t.wotUpshiftRpm[g - 1] * 0.9) return g;
      }
    }
    const cooldown = throttle < 0.05 ? 0.2 : 0.4;
    if (timeSinceShift > cooldown) {
      if (inputRpm < downshiftRpm(throttle, mode, floor) && rpmIn(gear - 1) < upshiftRpm(t, gear - 1, throttle, mode) * 0.9) return gear - 1;
    }
  }
  return null;
}

/**
 * How long a part-throttle downshift (pedal 0.1–0.85) must keep being asked for
 * before the box makes it, s: a TCU filters the pedal, so a brief overshoot of a
 * cruise controller or a foot is not a request. Kickdown and coasting
 * downshifts are immediate.
 */
export const DOWNSHIFT_CONFIRM_S: Readonly<Record<DriveMode, number>> = { normal: 0.6, sport: 0.25 };

/** Manual-mode safety: downshift automatically before the engine would lug below idle. */
export function manualStallProtection(ctx: ShiftContext): number | null {
  if (ctx.gear > 1 && ctx.inputRpm < ctx.idleRpm * 1.05 && ctx.timeSinceShift > 0.2) return ctx.gear - 1;
  return null;
}
