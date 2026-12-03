/**
 * Following gap for Auto Drive's lead following (the simulator's adaptive
 * cruise control). One global choice, saved with the app settings and
 * applied to every playable car:
 *
 *  - `default`: the active car's documented factory default when it could be
 *    verified (see `factoryAcc.ts`), otherwise the simulator's own default
 *    (2.0 s time gap and 5 m at a stop: the behaviour before this setting
 *    existed). Stays selected until the driver picks something else.
 *  - four quick presets (bars), time gaps;
 *  - `custom`: the driver's own number, either a time gap in seconds (the
 *    target grows with speed, with the standstill gap as the minimum at low
 *    speed and at a stop) or a fixed distance in metres.
 *
 * Collision avoidance (never plan inside the standstill gap, brake harder
 * when needed) is the controller's and stays the same for every choice.
 */

/** Standstill gap: the minimum at low speeds and at a stop, and the collision-avoidance floor, m. */
export const STANDSTILL_GAP_M = 5;

export type GapPolicy =
  /** Target = standstill gap + time gap × own speed. */
  | { kind: 'time'; timeGapS: number }
  /** Target = a fixed bumper-to-bumper distance at every speed. */
  | { kind: 'distance'; distanceM: number };

/** The simulator's default (unchanged since Auto Drive was introduced). */
export const SIM_DEFAULT_POLICY: GapPolicy = { kind: 'time', timeGapS: 2 };

export interface GapPreset {
  bars: 1 | 2 | 3 | 4;
  timeGapS: number;
}

/** Quick presets, shortest to longest. */
export const GAP_PRESETS: readonly GapPreset[] = [
  { bars: 1, timeGapS: 1.0 },
  { bars: 2, timeGapS: 1.5 },
  { bars: 3, timeGapS: 2.0 },
  { bars: 4, timeGapS: 2.5 },
];

export type GapChoice = 'default' | 'preset-1' | 'preset-2' | 'preset-3' | 'preset-4' | 'custom';
export const GAP_CHOICES: readonly GapChoice[] = ['default', 'preset-1', 'preset-2', 'preset-3', 'preset-4', 'custom'];

export type CustomGapMode = 'time' | 'distance';

export interface CustomGap {
  mode: CustomGapMode;
  /** Kept for both modes, so switching mode back restores the other number. */
  timeS: number;
  distanceM: number;
}

export interface AccGapSettings {
  choice: GapChoice;
  /** The driver's saved custom gap (null until one has been enabled). */
  custom: CustomGap | null;
}

/**
 * Accepted input ranges and resolution. A custom time gap can be anything from
 * 0 s (the standstill gap at every speed) to 5 s, to the hundredth of a second;
 * the − / + buttons step by 0.1 s. Short gaps never change collision avoidance.
 */
export const CUSTOM_TIME_RANGE_S: readonly [number, number] = [0, 5];
/** Rounding of a typed time gap, s. */
export const CUSTOM_TIME_RESOLUTION_S = 0.01;
/** − / + button step, s. */
export const CUSTOM_TIME_STEP_S = 0.1;
export const CUSTOM_DISTANCE_RANGE_M: readonly [number, number] = [STANDSTILL_GAP_M, 250];
export const CUSTOM_DISTANCE_STEP_M = 1;

export const DEFAULT_CUSTOM: CustomGap = { mode: 'time', timeS: 1.8, distanceM: 40 };

export function defaultAccGap(): AccGapSettings {
  return { choice: 'default', custom: null };
}

const clampTo = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

/**
 * Rounds half up on the decimal value as typed: 0.145 → 0.15 and 0.005 → 0.01 alike (dividing by 0.01 in
 * binary floating point sees 0.145 as 14.4999…, so ties used to go either way).
 */
function roundDecimal(v: number, step: number): number {
  return Math.round(Number((v / step).toPrecision(12))) * step;
}

/** A typed number as a custom time gap: clamped to the range and rounded (half up) to 0.01 s (null if not a number). */
export function normaliseTime(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  // `+ 0` turns −0 into 0.
  return Number(clampTo(roundDecimal(v, CUSTOM_TIME_RESOLUTION_S), CUSTOM_TIME_RANGE_S).toFixed(2)) + 0;
}

/** A time gap for display: "2.0", "0.3", "0.25" (two decimals only when the hundredths are set). */
export function fmtGapS(t: number): string {
  const tenths = Math.round(t * 10);
  return Math.abs(t * 10 - tenths) < 1e-6 ? (tenths / 10).toFixed(1) : t.toFixed(2);
}

/** A typed number as a custom distance: clamped to the range and rounded to whole metres (null if not a number). */
export function normaliseDistance(v: number): number | null {
  if (!Number.isFinite(v)) return null;
  return clampTo(Math.round(v), CUSTOM_DISTANCE_RANGE_M);
}

function sanitizeCustom(raw: unknown): CustomGap | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const timeS = typeof r.timeS === 'number' ? normaliseTime(r.timeS) : null;
  const distanceM = typeof r.distanceM === 'number' ? normaliseDistance(r.distanceM) : null;
  const mode: CustomGapMode = r.mode === 'distance' ? 'distance' : 'time';
  if ((mode === 'time' && timeS === null) || (mode === 'distance' && distanceM === null)) return null;
  return { mode, timeS: timeS ?? DEFAULT_CUSTOM.timeS, distanceM: distanceM ?? DEFAULT_CUSTOM.distanceM };
}

/** Saved data → settings. Anything missing or invalid falls back to Default (an untouched save keeps the default). */
export function sanitizeAccGap(raw: unknown): AccGapSettings {
  if (!raw || typeof raw !== 'object') return defaultAccGap();
  const r = raw as Record<string, unknown>;
  const custom = sanitizeCustom(r.custom);
  let choice: GapChoice = GAP_CHOICES.includes(r.choice as GapChoice) ? (r.choice as GapChoice) : 'default';
  if (choice === 'custom' && !custom) choice = 'default';
  return { choice, custom };
}

export function presetOf(choice: GapChoice): GapPreset | null {
  const m = /^preset-([1-4])$/.exec(choice);
  return m ? GAP_PRESETS[Number(m[1]) - 1] : null;
}

export function customPolicy(c: CustomGap): GapPolicy {
  return c.mode === 'time' ? { kind: 'time', timeGapS: c.timeS } : { kind: 'distance', distanceM: c.distanceM };
}

/** Target bumper-to-bumper distance of a policy at a speed, m. */
export function targetGapM(policy: GapPolicy, speedMs: number): number {
  return policy.kind === 'time' ? STANDSTILL_GAP_M + policy.timeGapS * Math.max(0, speedMs) : policy.distanceM;
}

export function samePolicy(a: GapPolicy, b: GapPolicy): boolean {
  return a.kind === b.kind && (a.kind === 'time' ? a.timeGapS === (b as typeof a).timeGapS : a.distanceM === (b as typeof a).distanceM);
}

export function policyKey(p: GapPolicy): string {
  return p.kind === 'time' ? `t${p.timeGapS}` : `d${p.distanceM}`;
}

/** Short text for a policy: "2.0 s", "0.25 s" or "40 m". */
export function policyText(p: GapPolicy): string {
  return p.kind === 'time' ? `${fmtGapS(p.timeGapS)} s` : `${Math.round(p.distanceM)} m`;
}

/** What the car's Default resolves to. Built by `factoryAcc.ts`. */
export interface DefaultGap {
  /** `factory`: the car's documented default (verified); `simulator`: the simulator's own default. */
  source: 'factory' | 'simulator';
  policy: GapPolicy;
  /** e.g. "Factory default · Long (3 of 3)" or "Simulator default". */
  label: string;
  /** Why this default applies to this car (factory ACC unknown, not fitted, or the documented setting). */
  reason: string;
}

export interface ResolvedGap {
  choice: GapChoice;
  policy: GapPolicy;
  /** Bars to light on a gap indicator: 1–4 for presets, null for Default and Custom. */
  bars: 1 | 2 | 3 | 4 | null;
  /** e.g. "Default · simulator", "3 bars", "Custom". */
  label: string;
  def: DefaultGap;
}

export function resolveGap(settings: AccGapSettings, def: DefaultGap): ResolvedGap {
  const preset = presetOf(settings.choice);
  if (preset) return { choice: settings.choice, policy: { kind: 'time', timeGapS: preset.timeGapS }, bars: preset.bars, label: `${preset.bars} ${preset.bars === 1 ? 'bar' : 'bars'}`, def };
  if (settings.choice === 'custom' && settings.custom) return { choice: 'custom', policy: customPolicy(settings.custom), bars: null, label: 'Custom', def };
  return { choice: 'default', policy: def.policy, bars: null, label: def.source === 'factory' ? 'Default · factory' : 'Default · simulator', def };
}
