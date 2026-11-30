import { findEntry } from '../data/catalog';
import type { TransmissionType, VehicleSpec } from '../data/types';

export type EngineLayout = 'inline' | 'v' | 'flat' | 'w' | 'electric';

/** What the sound model reads from a vehicle spec (engine layout, induction, gearbox timing). */
export interface SoundProfile {
  /** Cylinders in the four-stroke cycle. Zero selects the electric motor voice. */
  cylinders: number;
  layout: EngineLayout;
  /** V8 with a cross-plane crank (uneven firing per bank). */
  crossPlane: boolean;
  displacementCc: number;
  idleRpm: number;
  redlineRpm: number;
  maxRpm: number;
  turboCount: number;
  supercharged: boolean;
  /** Peak full-load boost, gauge bar. */
  maxBoostBar: number;
  transmission: TransmissionType;
  upshiftS: number;
  downshiftS: number;
  motorCount: number;
  motorPowerKw: number;
  /** Port-only fuel injection (no direct-injector tick). */
  portInjection: boolean;
  /** CVT with a step-shift program (simulated steps under hard acceleration and paddles). */
  cvtSteps: boolean;
  /** Electric drive gears (2 for a two-speed axle), 1 for single-speed, 0 for combustion. */
  evGears: number;
  /** Simulated engine on an electric car (N e-Shift): its load follows motor power, not manifold pressure. */
  electricLoad: boolean;
}

/** Flat-plane V8s whose spec text does not say so. */
const FLAT_PLANE_CODES = /^(F154|M840T|LT6|Koenigsegg)/i;

export function soundProfile(spec: VehicleSpec, virtualShift = false): SoundProfile {
  const e = spec.engine;
  const virtual = virtualShift ? spec.electric?.virtualShift : null;
  if (spec.electric && !virtual) {
    return {
      cylinders: 0, layout: 'electric', crossPlane: false, displacementCc: 0,
      idleRpm: 0, redlineRpm: e.redlineRpm, maxRpm: e.revLimitRpm, turboCount: 0, supercharged: false, maxBoostBar: 0,
      transmission: 'direct-drive', upshiftS: spec.transmission.upshiftTimeS, downshiftS: spec.transmission.downshiftTimeS,
      motorCount: spec.electric.motors.length, motorPowerKw: spec.electric.systemPowerKw, portInjection: false,
      cvtSteps: false, evGears: Math.max(1, ...spec.electric.motors.map((m) => m.reductions?.length ?? 1)), electricLoad: false,
    };
  }

  // Reuse existing engine labels, including entries whose spec description only names the engine family.
  const description = `${e.description} ${findEntry(spec.id)?.engineLabel ?? ''}`;
  const match = description.match(/\b(flat|boxer|inline|[ivw])[- ]?(\d{1,2})\b/i);
  const word = (match?.[1] ?? 'i').toLowerCase();
  const cylinders = virtual ? 4 : Number(match?.[2] ?? 4);
  const layout: EngineLayout = virtual ? 'inline' : word === 'flat' || word === 'boxer' ? 'flat' : word === 'v' ? 'v' : word === 'w' ? 'w' : 'inline';
  const flatPlane = /flat-plane/i.test(description) || FLAT_PLANE_CODES.test(e.code);
  const crossPlane = cylinders === 8 && layout === 'v' && !flatPlane;
  const turboCount = virtual || e.aspiration === 'na' || e.aspiration === 'supercharged'
    ? (virtual ? 1 : 0)
    : /quad-turbo|4 turbos/i.test(description) ? 4 : e.aspiration === 'twin-turbo' ? 2 : 1;
  const boost = e.boostCurveBar.reduce((m, [, b]) => Math.max(m, b), 0);
  const vs = virtual;
  return {
    cylinders,
    layout,
    crossPlane,
    displacementCc: vs ? 1998 : e.displacementCc,
    idleRpm: vs?.idleRpm ?? e.idleRpm,
    redlineRpm: vs?.redlineRpm ?? e.redlineRpm,
    maxRpm: vs?.revLimitRpm ?? e.revLimitRpm,
    turboCount,
    supercharged: !vs && (e.aspiration === 'supercharged' || /supercharged/i.test(description)),
    maxBoostBar: vs ? 1.2 : Math.max(0, boost),
    transmission: vs ? 'dual-clutch' : spec.transmission.type,
    upshiftS: vs?.upshiftTimeS ?? spec.transmission.upshiftTimeS,
    downshiftS: vs?.upshiftTimeS ?? spec.transmission.downshiftTimeS,
    motorCount: 0,
    motorPowerKw: vs ? spec.electric!.systemPowerKw : 0,
    portInjection: !vs && PORT_INJECTED.test(e.code),
    cvtSteps: !vs && spec.transmission.type === 'cvt' && (spec.transmission.cvt?.stepThrottle ?? 2) <= 1,
    evGears: 0,
    electricLoad: !!vs,
  };
}

/** Port-injected engines in the roster (no direct-injector tick at idle). */
const PORT_INJECTED = /^(B18C5|F20C|2JZ-GTE|4B11T|EJ257|1LR-GUE|BMW S70|Carrera GT V10|Koenigsegg|W16)/i;
