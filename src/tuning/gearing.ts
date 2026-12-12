import type { VehicleSpec } from '../data/types';

/**
 * Gearing tuning: the gearbox ratio of each gear and the final drive (on an
 * electric car, the motor reduction). Values are absolute ratios as printed on
 * a spec sheet; `null` keeps the car's own ratio, so a corrected data file
 * still flows through to every gear the user has not changed.
 */
export interface GearingTuning {
  /** Gearbox ratio per gear, 1st first; `null` = the car's ratio. Empty = every gear stock. */
  ratios: (number | null)[];
  /**
   * Final drive of the first output shaft (both shafts of a dual-clutch box scale together), or an electric
   * car's primary reduction (every motor and both speeds of a two-speed axle scale together). `null` = stock.
   */
  finalDrive: number | null;
}

/**
 * What the Tuning page offers for a car:
 * - `stepped`: an engine gearbox with real gears (also hybrids; their axle motors keep their own reductions):
 *   every gear plus the final drive;
 * - `final-drive`: a CVT (its steps are a shift program, not gears) or a power-split e-CVT: final drive only;
 * - `reduction`: a battery-electric car: the motor reduction only (N e-Shift's simulated gears are untouched).
 */
export type GearingKind = 'stepped' | 'final-drive' | 'reduction';

export const GEARING_LIMITS = {
  /** Each gear: this share of its stock ratio. */
  ratioScale: { min: 0.6, max: 1.5 },
  /** Final drive: this share of the stock final drive. */
  finalDriveScale: { min: 0.7, max: 1.4 },
  /** Electric reduction: this share of the stock reduction (motor speed limits make wide changes meaningless). */
  reductionScale: { min: 0.75, max: 1.33 },
  /** Every gear's overall ratio stays at least this much (relative) above the next gear's. */
  minOverallStep: 0.01,
  /** Ratios are stored to three decimals, as on spec sheets. */
  decimals: 3,
} as const;

const SCALE = 10 ** GEARING_LIMITS.decimals;
const roundRatio = (x: number) => Math.round(x * SCALE) / SCALE;
const ceilRatio = (x: number) => Math.ceil(x * SCALE - 1e-9) / SCALE;
const floorRatio = (x: number) => Math.floor(x * SCALE + 1e-9) / SCALE;
/** A ratio within rounding of the stock value counts as stock. */
export const sameRatio = (a: number, b: number) => Math.abs(a - b) < 0.5 / SCALE;

export function stockGearing(): GearingTuning {
  return { ratios: [], finalDrive: null };
}

export function gearingKind(spec: VehicleSpec): GearingKind {
  if (spec.electric) return 'reduction';
  if (spec.transmission.cvt) return 'final-drive';
  return 'stepped';
}

/** The primary electric motor (rear, else the first), whose first reduction stands for the car's. */
function primaryMotor(spec: VehicleSpec) {
  const motors = spec.electric!.motors;
  return motors.find((m) => m.axle === 'rear') ?? motors[0];
}

/** The stock value the final-drive control shows and stores. */
export function stockFinalDrive(spec: VehicleSpec): number {
  return spec.electric ? primaryMotor(spec).reductions[0] : spec.transmission.finalDrive[0];
}

export function finalDriveBounds(spec: VehicleSpec): { min: number; max: number } {
  const lim = gearingKind(spec) === 'reduction' ? GEARING_LIMITS.reductionScale : GEARING_LIMITS.finalDriveScale;
  const stock = stockFinalDrive(spec);
  return { min: ceilRatio(stock * lim.min), max: floorRatio(stock * lim.max) };
}

/** Multiplier applied to every final drive (or motor reduction): 1 when stock. */
export function finalDriveScale(spec: VehicleSpec, g: GearingTuning | undefined): number {
  return g?.finalDrive == null ? 1 : g.finalDrive / stockFinalDrive(spec);
}

/** Gearbox ratios in effect (stock where not set). Only stepped gearboxes take per-gear ratios. */
export function tunedGearRatios(spec: VehicleSpec, g: GearingTuning | undefined): number[] {
  const stock = spec.transmission.gearRatios;
  if (gearingKind(spec) !== 'stepped' || !g || g.ratios.length !== stock.length) return [...stock];
  return stock.map((r, i) => g.ratios[i] ?? r);
}

/** Final drive per gear in effect (every output shaft scaled together). */
export function tunedFinalDrives(spec: VehicleSpec, g: GearingTuning | undefined): number[] {
  const k = finalDriveScale(spec, g);
  return spec.transmission.finalDrive.map((f) => f * k);
}

/**
 * Range a gear's ratio may take given the other gears as they are now: within its own share of stock, and with
 * its overall ratio (gear × final drive of that gear's shaft) kept clear of both neighbours. The current value
 * always lies inside, so the controls can never order the gears wrongly.
 */
export function gearRatioBounds(spec: VehicleSpec, g: GearingTuning, index: number): { min: number; max: number } {
  const { min, max } = orderedBounds(spec, tunedGearRatios(spec, g), index);
  const cur = tunedGearRatios(spec, g)[index];
  return { min: Math.min(min, cur), max: Math.max(max, cur) };
}

/** A gear's range from its own share of stock and its neighbours as they are, rounded inwards. */
function orderedBounds(spec: VehicleSpec, ratios: readonly number[], index: number): { min: number; max: number } {
  const stock = spec.transmission.gearRatios;
  const fd = spec.transmission.finalDrive;
  const step = 1 + GEARING_LIMITS.minOverallStep;
  let min = stock[index] * GEARING_LIMITS.ratioScale.min;
  let max = stock[index] * GEARING_LIMITS.ratioScale.max;
  if (index + 1 < ratios.length) min = Math.max(min, (ratios[index + 1] * fd[index + 1] * step) / fd[index]);
  if (index > 0) max = Math.min(max, (ratios[index - 1] * fd[index - 1]) / step / fd[index]);
  return { min: ceilRatio(min), max: floorRatio(max) };
}

/**
 * Whether a gear can go back to its stock ratio with its neighbours as they are; if not, the neighbour (index) that
 * stands in the way. Resetting it is then a no-op until that neighbour changes (Codex P2
 * individual_gear_reset_can_invert_ratios_and_erase_tune).
 */
export function stockBlockedBy(spec: VehicleSpec, g: GearingTuning, index: number): number | null {
  const stock = spec.transmission.gearRatios[index];
  const ratios = tunedGearRatios(spec, g);
  const { min, max } = orderedBounds(spec, ratios, index);
  if (stock < min - 1e-9) return index + 1;
  if (stock > max + 1e-9) return index - 1;
  return null;
}

/** A copy with one gear's ratio set (`null` or the stock value restores stock). Out-of-range values are clamped. */
export function withGearRatio(spec: VehicleSpec, g: GearingTuning, index: number, value: number | null): GearingTuning {
  const stock = spec.transmission.gearRatios;
  const ratios: (number | null)[] = g.ratios.length === stock.length ? [...g.ratios] : stock.map(() => null);
  if (value === null) {
    // Back to stock only if that keeps the gears in order (otherwise nothing changes).
    if (stockBlockedBy(spec, g, index) !== null) return g;
    ratios[index] = null;
  } else {
    const { min, max } = gearRatioBounds(spec, g, index);
    const v = roundRatio(Math.min(max, Math.max(min, value)));
    ratios[index] = sameRatio(v, stock[index]) ? null : v;
  }
  return { ...g, ratios: ratios.every((r) => r === null) ? [] : ratios };
}

/** A copy with the final drive set (`null` or the stock value restores stock). Out-of-range values are clamped. */
export function withFinalDrive(spec: VehicleSpec, g: GearingTuning, value: number | null): GearingTuning {
  if (value === null) return { ...g, finalDrive: null };
  const { min, max } = finalDriveBounds(spec);
  const v = roundRatio(Math.min(max, Math.max(min, value)));
  return { ...g, finalDrive: sameRatio(v, stockFinalDrive(spec)) ? null : v };
}

export function isStockGearing(g: GearingTuning | undefined): boolean {
  return !g || (g.finalDrive === null && g.ratios.every((r) => r === null));
}

/**
 * Put a gear list in order, keeping every ratio the user set: a stock gear (null) that would cross a set neighbour
 * is moved just far enough (and stored as a number), within its own range. Null when the set ratios themselves are
 * out of order or a stock gear cannot fit.
 */
function fitAroundUserRatios(spec: VehicleSpec, ratios: (number | null)[]): (number | null)[] | null {
  const stock = spec.transmission.gearRatios;
  const fd = spec.transmission.finalDrive;
  const step = 1 + GEARING_LIMITS.minOverallStep;
  const out = [...ratios];
  const eff = (i: number) => (out[i] ?? stock[i]) * fd[i];
  for (let pass = 0; pass < stock.length * stock.length; pass++) {
    let changed = false;
    for (let i = 1; i < stock.length; i++) {
      if (eff(i - 1) >= eff(i) * step - 1e-9) continue;
      if (ratios[i] === null) {
        const v = floorRatio(eff(i - 1) / step / fd[i]);
        if (v < stock[i] * GEARING_LIMITS.ratioScale.min) return null;
        out[i] = v;
      } else if (ratios[i - 1] === null) {
        const v = ceilRatio((eff(i) * step) / fd[i - 1]);
        if (v > stock[i - 1] * GEARING_LIMITS.ratioScale.max) return null;
        out[i - 1] = v;
      } else return null;
      changed = true;
    }
    if (!changed) return out;
  }
  return null;
}

/**
 * Validate untrusted gearing (saved settings, an imported profile). Every value is clamped to its own range. A stock
 * gear that would cross a set neighbour (e.g. after a car's data was corrected) is moved just far enough, keeping
 * the user's ratios. A gear list of the wrong length (the car's data changed) or set ratios that are themselves out
 * of order are dropped as a whole, keeping the final drive.
 */
export function sanitizeGearing(spec: VehicleSpec, raw: unknown): GearingTuning {
  const out = stockGearing();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.finalDrive === 'number' && Number.isFinite(r.finalDrive)) Object.assign(out, withFinalDrive(spec, out, r.finalDrive));
  const stock = spec.transmission.gearRatios;
  if (gearingKind(spec) !== 'stepped' || !Array.isArray(r.ratios) || r.ratios.length !== stock.length) return out;
  const ratios = stock.map((s, i) => {
    const v = r.ratios && (r.ratios as unknown[])[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const c = roundRatio(Math.min(s * GEARING_LIMITS.ratioScale.max, Math.max(s * GEARING_LIMITS.ratioScale.min, v)));
    return sameRatio(c, s) ? null : c;
  });
  const fitted = fitAroundUserRatios(spec, ratios);
  if (fitted && fitted.some((x) => x !== null)) out.ratios = fitted;
  return out;
}

/** Short label for the tuning summary ('' when stock). */
export function describeGearing(spec: VehicleSpec, g: GearingTuning | undefined): string {
  if (isStockGearing(g)) return '';
  const parts: string[] = [];
  if (g!.ratios.some((r) => r !== null)) parts.push('Custom gears');
  if (g!.finalDrive !== null) parts.push(`${gearingKind(spec) === 'reduction' ? 'Reduction' : 'Final drive'} ${g!.finalDrive.toFixed(2)}`);
  return parts.join(' · ');
}

/** Road speed in a gear at an engine (or motor) speed, km/h, for an overall ratio and rolling radius. */
export function speedAtRpmKmh(rpm: number, overallRatio: number, wheelRadiusM: number): number {
  return ((rpm / 60) * 2 * Math.PI * wheelRadiusM * 3.6) / overallRatio;
}
