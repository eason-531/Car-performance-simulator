/**
 * Shared types for the procedural powertrain synthesizers.
 *
 * A *voicing* describes one car's sound (engine family, exhaust, induction,
 * gearbox handoff). *Controls* are the live values the simulation feeds in.
 * Both are plain data so they cross into an AudioWorklet unchanged.
 */

/** How the gearbox hands torque over during a shift (drives the shift choreography). */
export type Handoff =
  /** Torque-converter automatic: smooth ignition-retard dips, converter flare on kickdown, no clunk. */
  | 'converter'
  /** Dual-clutch: brief ignition cut and blat on loaded upshifts, crisp blipped downshifts, tight engagement. */
  | 'dual-clutch'
  /** Wet start-off clutch with planetary gearset (AMG MCT): like a dual-clutch, slightly longer cut. */
  | 'multi-clutch'
  /** Single-clutch automated manual: long cut, crack on re-engagement. */
  | 'single-clutch'
  /** Manual: driver lifts during the shift (overrun timbre, blow-off), optional rev-match blip. */
  | 'clutch'
  /** Belt CVT / e-CVT: no stepped shifts. */
  | 'cvt';

export interface FiringSlot {
  /** Exhaust-valve timing of this firing within the 720° cycle, 0..1. */
  phase: number;
  /** Exhaust bank (left 0, right 1). Inline engines use one bank. */
  bank: 0 | 1;
  /** Extra pulse arrival delay from unequal-length headers, s. */
  delayS: number;
  /** Pulse amplitude weight (cylinder-to-cylinder imbalance). */
  weight: number;
}

export interface EngineVoicing {
  kind: 'engine';
  /** Human-readable family, e.g. "Turbo inline-4 (luxury)". */
  family: string;
  slots: FiringSlot[];
  /** Separate left/right exhaust per bank (V/flat engines); otherwise one collector feeding both tips. */
  dualExhaust: boolean;
  /** X/H-pipe mixing between the two banks, 0..0.5. */
  crossFeed: number;
  idleRpm: number;
  redlineRpm: number;
  limitRpm: number;
  /** Full-load manifold pressure at peak boost, bar absolute. */
  maxMapBar: number;
  /** Exhaust blowdown pulse decay in crank degrees (shorter at load; the front sharpens with load too). */
  pulse: { idleDeg: number; loadDeg: number; overrunDeg: number };
  /** Cycle-to-cycle combustion variability (coefficient of variation). */
  cov: { idle: number; load: number };
  /** Header/collector and full-system pipe reflections. */
  header: { lengthM: number; feedback: number };
  system: { lengthM: number; feedback: number };
  /** Muffler absorption corner (closed at light load, open at full load / valve open). */
  muffler: { closedHz: number; openHz: number; q: number };
  /** Fixed resonator/muffler formants. */
  formants: { hz: number; q: number; db: number }[];
  /** Tailpipe radiation high-pass corner, Hz. */
  tailHz: number;
  /** Turbulent flow noise (grit) riding on each pulse. */
  rasp: number;
  /** Exhaust damping through turbine housings, 0 (NA) .. 1. */
  turbine: number;
  intake: { level: number; hz: number; noiseHz: number };
  mech: { level: number; hz: number; tick: number; injector: number };
  turbo: {
    whistle: number;
    whoosh: number;
    whistleHz: readonly [number, number];
    /** Diverter / blow-off valve on lift: level, band centre, compressor flutter amount. */
    bov: number;
    bovHz: number;
    flutter: number;
  } | null;
  /** Positive-displacement or centrifugal supercharger whine: level and order (whine Hz = rpm/60 × order). */
  supercharger: { level: number; order: number } | null;
  /** Overrun afterfire (pops and crackle), 0..1. */
  pops: number;
  /**
   * High-rpm induction/collector tuning of a high-revving engine (the LFA's and Huracán's howl near the red line).
   * Under load the low firing orders sweep into a fixed resonance; near the red line the harmonics are spaced
   * wider than its bandwidth, so one or two of them dominate (a howl rather than a roar), and flow noise gives way
   * to the tonal pulses. Absent: no change to the voice.
   */
  howl?: {
    /** Resonance centre, Hz, and its sharpness. */
    hz: number;
    q: number;
    /** Peak gain at full load at the red line, dB. */
    db: number;
    /** Fraction of the red line where the tuning starts to come in. */
    fromRev: number;
    /** How far intake roar, flow rasp and block noise give way at full load at the red line, 0..1. */
    noiseCut: number;
    /** Extra induction pulse (tonal intake) gain at full load at the red line, ×. */
    intake: number;
  };
  /**
   * Load-opened exhaust flap (documented on the Audi TT RS and RS 3: closed, the gas goes through the rear muffler;
   * open under higher load at any rpm). Open, the straight-through path adds its resonance and the muffler corner
   * opens. Absent: no change to the voice.
   */
  flap?: {
    /** Resonance of the open path, Hz, its sharpness and peak gain (fully open), dB. */
    hz: number;
    q: number;
    db: number;
    /** Load at which it opens (it closes again 0.15 below), 0..1. */
    openLoad: number;
    /** Broadband gain of the open path (less muffler), dB. */
    openDb: number;
  };
  gearbox: {
    handoff: Handoff;
    /** Ignition-cut blat on loaded upshifts, 0..1. */
    blat: number;
    /** Throttle blip on downshifts (rev matching), 0..1. */
    blip: number;
    /** Mechanical engagement clunk, 0..1. */
    clunk: number;
    /** Torque-management ignition retard depth on upshifts, 0..1. */
    retard: number;
  };
  /** Stereo spread of the exhaust, 0..1. */
  width: number;
  /** Pre-calibration output gain. */
  level: number;
}

export interface MotorVoicing {
  kind: 'motor';
  family: string;
  maxRpm: number;
  /** Electromagnetic order tones per motor (whine Hz = rpm/60 × order). */
  motors: { orders: number[]; gains: number[]; detune: number; pan: number }[];
  /** Reduction-gear mesh whine. */
  mesh: { order: number; level: number };
  /** Inverter switching tone: carrier Hz, level, motor pole pairs for sidebands. */
  inverter: { hz: number; level: number; polePairs: number };
  /** Low broadband body (motor and drivetrain hum). */
  hum: number;
  level: number;
}

export type Voicing = EngineVoicing | MotorVoicing;

/**
 * Live control values, updated at the simulation's frame rate and smoothed
 * per sample inside the synthesizer. Order matters: it is the AudioWorklet
 * parameter list.
 */
export const CONTROL_NAMES = ['rpm', 'throttle', 'map', 'fuelCut', 'shift', 'shiftFrom', 'shiftTo', 'shiftDuration', 'power'] as const;
export type ControlName = (typeof CONTROL_NAMES)[number];
export type Controls = Record<ControlName, number>;

export const IDLE_CONTROLS: Controls = {
  rpm: 0,
  throttle: 0,
  /** Manifold pressure, bar absolute. */
  map: 0.3,
  /** Rev-limiter fuel cut, 0 or 1. */
  fuelCut: 0,
  /** Shift progress 0..1 when this update was taken, or -1 between shifts. */
  shift: -1,
  shiftFrom: 0,
  shiftTo: 0,
  /** Wall-clock shift duration, s. */
  shiftDuration: 0.3,
  /** Electric drive: motor output as a fraction of system power, 0..1. */
  power: 0,
};

/** AudioWorklet processor name for one car's voice. */
export const PROCESSOR_NAME = 'powertrain-voice';
/** AudioWorklet processor name for the master-bus limiter. */
export const LIMITER_NAME = 'powertrain-limiter';

export interface Synth {
  setControls(controls: Controls): void;
  /** Add `n` samples into the two output channels starting at `offset`. */
  render(left: Float32Array, right: Float32Array, offset: number, n: number): void;
}
