import { defaultAccGap, sanitizeAccGap, type AccGapSettings } from '../assist/accGap';
import { DEFAULT_TRAFFIC_SEED } from '../assist/liveDrive';
import { normaliseSeed } from '../assist/rng';
import { LIMIT_RANGE_KMH, TRAFFIC_MODES, defaultRoad, type RoadSettings, type TrafficMode } from '../assist/road';
import { CATALOG, OWNER_IDS, canonicalId, findEntry, isPlayable } from '../data/catalog';
import type { TimingBasis } from '../physics/metrics';
import type { LaunchTechnique } from '../physics/runners';
import type { ShiftMode } from '../physics/types';
import { DRIVE_MODES, type DriveMode } from '../physics/gearbox';
import { findVehicle } from '../data/vehicles';
import { defaultTuning, sanitizeTuning, type TuningConfig } from '../tuning/tuning';
import { readJson, type KeyValueStore } from './kv';

export const SETTINGS_KEY = 'cps:v1:settings';

/** Live Drive instrument cluster layouts (switched by swiping the cluster). */
export const CLUSTER_LAYOUTS = 5;

/** Drag race distances. */
export type DragDistance = 'eighth' | 'quarter' | 'half' | 'km';
export const DRAG_DISTANCES: readonly DragDistance[] = ['eighth', 'quarter', 'half', 'km'];

/** Most cars on the dyno at once. */
export const DYNO_MAX_CARS = 4;

/** Live Drive traffic as last chosen: density or test, its seed, and the road preset with the traffic limit. */
export interface LiveTrafficSettings {
  mode: TrafficMode;
  seed: number;
  road: RoadSettings;
}

/** Dyno page choices. */
export interface DynoSettings {
  /** Cars on the dyno (at most DYNO_MAX_CARS). */
  cars: string[];
  /** Overlay the stock curves of tuned cars. */
  showStock: boolean;
  measure: 'crank' | 'wheel';
  /** Table view instead of charts. */
  table: boolean;
}

/** A car in a particular configuration: its current tune, or stock. */
export interface CarChoice {
  vehicleId: string;
  variant: 'current' | 'stock';
}

export interface AppSettings {
  activeVehicleId: string;
  /** Sparse: only cars the user has tuned. Missing = stock. */
  tunings: Record<string, TuningConfig>;
  shiftMode: ShiftMode;
  /** Drive mode for every car: Normal (economy gear choice) or Sport (holds gears). */
  driveMode: DriveMode;
  launch: LaunchTechnique;
  /** Catalog ids the user starred (the owner's cars are always in My Garage). */
  favorites: string[];
  dragLanes: [CarChoice, CarChoice];
  /** Optional overlay car on the Tests screen (independent of the drag lanes). */
  testCompare: CarChoice | null;
  /** Timing basis used to display test results. */
  timingBasis: TimingBasis;
  /** ACC (Auto Drive) following gap: one global choice for every car. */
  accGap: AccGapSettings;
  /** Live Drive instrument cluster layout, 0 … CLUSTER_LAYOUTS − 1. */
  clusterLayout: number;
  /** Live Drive traffic, seed and road, restored when Live Drive opens. */
  liveTraffic: LiveTrafficSettings;
  /** Drag race distance. */
  dragDistance: DragDistance;
  dyno: DynoSettings;
  /**
   * Powertrain sound wanted. Browsers only start audio from a tap or key press, so a saved `true` starts the
   * sound on the first one after the app opens.
   */
  sound: boolean;
}

export function defaultSettings(): AppSettings {
  return {
    activeVehicleId: OWNER_IDS[0],
    tunings: {},
    shiftMode: 'auto',
    driveMode: 'normal',
    launch: 'brake-boost',
    favorites: [],
    dragLanes: [
      { vehicleId: OWNER_IDS[0], variant: 'current' },
      { vehicleId: OWNER_IDS[1] ?? OWNER_IDS[0], variant: 'current' },
    ],
    testCompare: null,
    timingBasis: 'brake-release',
    accGap: defaultAccGap(),
    clusterLayout: 0,
    liveTraffic: { mode: 'off', seed: DEFAULT_TRAFFIC_SEED, road: defaultRoad() },
    dragDistance: 'quarter',
    dyno: { cars: [...OWNER_IDS], showStock: true, measure: 'crank', table: false },
    sound: false,
  };
}

function sanitizeChoice(raw: unknown): CarChoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.vehicleId !== 'string' || !isPlayable(r.vehicleId)) return null;
  return { vehicleId: canonicalId(r.vehicleId), variant: r.variant === 'stock' ? 'stock' : 'current' };
}

export function sanitizeRoad(raw: unknown): RoadSettings {
  if (!raw || typeof raw !== 'object') return defaultRoad();
  const r = raw as Record<string, unknown>;
  const road = defaultRoad(r.preset === 'autobahn' ? 'autobahn' : 'taiwan');
  if (r.limitKmh === null) road.limitKmh = null;
  else if (typeof r.limitKmh === 'number' && Number.isFinite(r.limitKmh)) road.limitKmh = Math.round(Math.min(LIMIT_RANGE_KMH[1], Math.max(LIMIT_RANGE_KMH[0], r.limitKmh)));
  return road;
}

export function sanitizeLiveTraffic(raw: unknown): LiveTrafficSettings {
  const d = defaultSettings().liveTraffic;
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  return {
    mode: TRAFFIC_MODES.some((m) => m.value === r.mode) ? (r.mode as TrafficMode) : d.mode,
    seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? normaliseSeed(r.seed) : d.seed,
    road: sanitizeRoad(r.road),
  };
}

export function sanitizeDyno(raw: unknown): DynoSettings {
  const d = defaultSettings().dyno;
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  return {
    cars: Array.isArray(r.cars)
      ? [...new Set(r.cars.filter((id): id is string => typeof id === 'string' && isPlayable(id)).map(canonicalId))].slice(0, DYNO_MAX_CARS)
      : d.cars,
    showStock: typeof r.showStock === 'boolean' ? r.showStock : d.showStock,
    measure: r.measure === 'wheel' ? 'wheel' : 'crank',
    table: r.table === true,
  };
}

export function sanitizeSettings(raw: unknown): AppSettings {
  const d = defaultSettings();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const tuningsRaw = (r.tunings && typeof r.tunings === 'object' ? r.tunings : {}) as Record<string, unknown>;
  const tunings: Record<string, TuningConfig> = {};
  for (const [rawId, t] of Object.entries(tuningsRaw)) {
    const id = canonicalId(rawId);
    const spec = findVehicle(id);
    if (spec && !(id in tunings && id !== rawId)) tunings[id] = sanitizeTuning(spec, t);
  }
  const lanes = Array.isArray(r.dragLanes) ? r.dragLanes : [];
  return {
    activeVehicleId: typeof r.activeVehicleId === 'string' && isPlayable(r.activeVehicleId) ? canonicalId(r.activeVehicleId) : d.activeVehicleId,
    tunings,
    shiftMode: r.shiftMode === 'manual' ? 'manual' : 'auto',
    driveMode: DRIVE_MODES.includes(r.driveMode as DriveMode) ? (r.driveMode as DriveMode) : d.driveMode,
    launch: r.launch === 'standard' ? 'standard' : 'brake-boost',
    favorites: Array.isArray(r.favorites)
      ? [...new Set(r.favorites.filter((id): id is string => typeof id === 'string' && !!findEntry(id)).map(canonicalId))]
      : [],
    dragLanes: [sanitizeChoice(lanes[0]) ?? d.dragLanes[0], sanitizeChoice(lanes[1]) ?? d.dragLanes[1]],
    testCompare: sanitizeChoice(r.testCompare),
    timingBasis: r.timingBasis === 'rollout-1ft' ? 'rollout-1ft' : 'brake-release',
    accGap: sanitizeAccGap(r.accGap),
    clusterLayout: Number.isInteger(r.clusterLayout) && (r.clusterLayout as number) >= 0 && (r.clusterLayout as number) < CLUSTER_LAYOUTS ? (r.clusterLayout as number) : d.clusterLayout,
    liveTraffic: sanitizeLiveTraffic(r.liveTraffic),
    dragDistance: DRAG_DISTANCES.includes(r.dragDistance as DragDistance) ? (r.dragDistance as DragDistance) : d.dragDistance,
    dyno: sanitizeDyno(r.dyno),
    sound: r.sound === true,
  };
}

export function loadSettings(store: KeyValueStore): AppSettings {
  return sanitizeSettings(readJson(store, SETTINGS_KEY));
}

/**
 * Top-level fields this version does not know (written by a newer version of the app, or an imported profile
 * from one): kept as they are so that opening an older version never erases them.
 */
export function unknownSettingsFields(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const known = defaultSettings() as unknown as Record<string, unknown>;
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter(([k]) => !(k in known)));
}

/**
 * Tunes as saved, plus what this version cannot read in the stored ones: tunes of cars it does not know (a newer
 * version's cars) as they are, and fields it does not know inside the tunes it saves. A tune this version removed
 * (reset to stock) takes its unknown fields with it.
 */
export function mergeUnknownTunings(raw: unknown, tunings: Record<string, TuningConfig>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...tunings };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const known = new Set(Object.keys(defaultTuningShape()));
  for (const [rawId, t] of Object.entries(raw as Record<string, unknown>)) {
    if (!findVehicle(canonicalId(rawId))) {
      if (!(rawId in out)) out[rawId] = t;
      continue;
    }
    const id = canonicalId(rawId);
    if (!(id in tunings) || !t || typeof t !== 'object' || Array.isArray(t)) continue;
    const extra = Object.fromEntries(Object.entries(t as Record<string, unknown>).filter(([k]) => !known.has(k)));
    if (Object.keys(extra).length) out[id] = { ...extra, ...tunings[id] };
  }
  return out;
}

/** Every field a tune can have (for telling unknown ones apart). */
function defaultTuningShape(): Record<string, unknown> {
  const anyCar = findVehicle(OWNER_IDS[0])!;
  return { ...defaultTuning(anyCar), electricBoostArmed: false };
}

/**
 * Save the settings, keeping what a newer version stored that this one cannot read: unknown top-level fields
 * (`unknownSettingsFields`), tunes of unknown cars and unknown fields inside tunes (`mergeUnknownTunings`), and
 * favourites this version's catalog does not have.
 */
export function persistSettings(store: KeyValueStore, settings: AppSettings): boolean {
  const raw = readJson(store, SETTINGS_KEY);
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const unknownFavorites = Array.isArray(r.favorites) ? r.favorites.filter((id) => typeof id === 'string' && !findEntry(id) && !settings.favorites.includes(id)) : [];
  return store.set(
    SETTINGS_KEY,
    JSON.stringify({ ...unknownSettingsFields(raw), ...settings, tunings: mergeUnknownTunings(r.tunings, settings.tunings), favorites: [...settings.favorites, ...unknownFavorites] }),
  );
}

export { CATALOG };
