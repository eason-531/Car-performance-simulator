/**
 * Distance and road cues for a car heard from outside (Drag Race): how loud and how bright a car sounds at a
 * distance from the listener, and the tyre roar and brake hiss that remain once the engine is lifted off.
 *
 * - Distance: inverse-distance law (−6 dB per doubling) beyond a reference distance, where the chase camera
 *   sits close to the car, down to a floor; air and ground absorption take the top end away with distance.
 * - Tyre roar grows with road speed (about +12 dB per doubling of speed, as rolling noise does at these speeds).
 * - Brake hiss follows the brake pedal and the road speed (friction noise of the pads), so a gentle stop sounds
 *   like one and fades as the car slows.
 *
 * Levels are relative to a full-throttle engine at the reference distance (the loudness the voices are matched
 * to), so a car on the throttle masks them and a lifted, braking car is mostly tyres and brakes.
 */

/** Within this distance from the listener a car is at full level, m. */
export const SPATIAL_REF_M = 15;
/** Quietest a car gets with distance, dB. */
export const SPATIAL_FLOOR_DB = -42;
/** Top-end cutoff close by and far away (at SPATIAL_FAR_M), Hz. */
export const SPATIAL_NEAR_CUTOFF_HZ = 16000;
export const SPATIAL_FAR_CUTOFF_HZ = 1800;
export const SPATIAL_FAR_M = 600;

/** Distance attenuation, dB (0 within the reference distance). */
export function distanceGainDb(distanceM: number): number {
  const d = Math.abs(Number.isFinite(distanceM) ? distanceM : 0);
  if (d <= SPATIAL_REF_M) return 0;
  return Math.max(SPATIAL_FLOOR_DB, -20 * Math.log10(d / SPATIAL_REF_M));
}

/** Low-pass cutoff for air absorption at a distance, Hz (log-interpolated between near and far). */
export function airCutoffHz(distanceM: number): number {
  const d = Math.abs(Number.isFinite(distanceM) ? distanceM : 0);
  if (d <= SPATIAL_REF_M) return SPATIAL_NEAR_CUTOFF_HZ;
  const f = Math.min(1, Math.log(d / SPATIAL_REF_M) / Math.log(SPATIAL_FAR_M / SPATIAL_REF_M));
  return SPATIAL_NEAR_CUTOFF_HZ * (SPATIAL_FAR_CUTOFF_HZ / SPATIAL_NEAR_CUTOFF_HZ) ** f;
}

/** Tyre roar at 200 km/h relative to a full-throttle engine, dB. */
export const TYRE_ROAR_DB_AT_200 = -18;
/** Brake hiss with the run-out brake at 150 km/h relative to a full-throttle engine, dB. */
export const BRAKE_HISS_DB = -22;

/** Tyre roar level (linear amplitude re a full-throttle engine) at a road speed. */
export function tyreRoarLevel(speedKmh: number): number {
  const v = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  if (v < 1) return 0;
  // +12 dB per doubling: amplitude ∝ v², levelling off above about 280 km/h (−12 dB re a full-throttle engine).
  return 10 ** (TYRE_ROAR_DB_AT_200 / 20) * Math.min(2, (v / 200) ** 2);
}

/** Brake hiss level (linear re a full-throttle engine): pad friction scales with pedal and speed. */
export function brakeHissLevel(speedKmh: number, brake: number): number {
  const v = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
  const b = Math.min(1, Math.max(0, Number.isFinite(brake) ? brake : 0));
  if (v < 1 || b <= 0) return 0;
  // Pedal relative to the run-out brake (0.3), speed relative to 150 km/h; quieter as the car slows.
  return 10 ** (BRAKE_HISS_DB / 20) * Math.min(2, b / 0.3) * Math.min(1.5, Math.sqrt(v / 150));
}
