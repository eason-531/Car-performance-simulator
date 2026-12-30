import { defaultAccGap, sanitizeAccGap, type AccGapSettings } from '../assist/accGap';
import { CATALOG, OWNER_IDS, canonicalId, findEntry, isPlayable } from '../data/catalog';
import type { TimingBasis } from '../physics/metrics';
import type { LaunchTechnique } from '../physics/runners';
import type { ShiftMode } from '../physics/types';
import { DRIVE_MODES, type DriveMode } from '../physics/gearbox';
import { findVehicle } from '../data/vehicles';
import { sanitizeTuning, type TuningConfig } from '../tuning/tuning';
import { readJson, type KeyValueStore } from './kv';

export const SETTINGS_KEY = 'cps:v1:settings';

/** Live Drive instrument cluster layouts (switched by swiping the cluster). */
export const CLUSTER_LAYOUTS = 5;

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
  };
}

function sanitizeChoice(raw: unknown): CarChoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.vehicleId !== 'string' || !isPlayable(r.vehicleId)) return null;
  return { vehicleId: canonicalId(r.vehicleId), variant: r.variant === 'stock' ? 'stock' : 'current' };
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
  };
}

export function loadSettings(store: KeyValueStore): AppSettings {
  return sanitizeSettings(readJson(store, SETTINGS_KEY));
}

export function persistSettings(store: KeyValueStore, settings: AppSettings): boolean {
  return store.set(SETTINGS_KEY, JSON.stringify(settings));
}

export { CATALOG };
