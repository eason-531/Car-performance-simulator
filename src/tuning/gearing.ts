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
  const stock = spec.transmission.gearRatios;
  const fd = spec.transmission.finalDrive;
  const ratios = tunedGearRatios(spec, g);
  const step = 1 + GEARING_LIMITS.minOverallStep;
  let min = stock[index] * GEARING_LIMITS.ratioScale.min;
  let max = stock[index] * GEARING_LIMITS.ratioScale.max;
  if (index + 1 < ratios.length) min = Math.max(min, (ratios[index + 1] * fd[index + 1] * step) / fd[index]);
  if (index > 0) max = Math.min(max, (ratios[index - 1] * fd[index - 1]) / step / fd[index]);
  const cur = ratios[index];
  return { min: Math.min(ceilRatio(min), cur), max: Math.max(floorRatio(max), cur) };
}

/** A copy with one gear's ratio set (`null` or the stock value restores stock). Out-of-range values are clamped. */
export function withGearRatio(spec: VehicleSpec, g: GearingTuning, index: number, value: number | null): GearingTuning {
  const stock = spec.transmission.gearRatios;
  const ratios: (number | null)[] = g.ratios.length === stock.length ? [...g.ratios] : stock.map(() => null);
  if (value === null) ratios[index] = null;
  else {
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
 * Validate untrusted gearing (saved settings, an imported profile). Every value is clamped to its own range; a
 * gear list of the wrong length (the car's data changed) or one that would put the gears out of order is
 * dropped as a whole, keeping the final drive.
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
  const fd = spec.transmission.finalDrive;
  const eff = stock.map((s, i) => (ratios[i] ?? s) * fd[i]);
  const ordered = eff.every((o, i) => i === 0 || eff[i - 1] >= o * (1 + GEARING_LIMITS.minOverallStep) - 1e-9);
  if (ordered && ratios.some((x) => x !== null)) out.ratios = ratios;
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
