import type { AccGapSettings } from '../assist/accGap';
import { loadBindings, persistBindings, type ControlBindings } from '../input/bindings';
import { PROFILE_APP, PROFILE_KIND, buildProfileFile, mergeResults, openProfile, parseProfileFile, readProfileData, type ProfileFile, type ProfileMeta } from '../storage/profile';
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { CATALOG, OWNER_IDS } from '../data/catalog';
import type { CatalogEntry } from '../data/catalog/types';
import type { VehicleSpec } from '../data/types';
import { VEHICLES, getVehicle } from '../data/vehicles';
import type { TimingBasis } from '../physics/metrics';
import type { LaunchTechnique } from '../physics/runners';
import type { DriveMode } from '../physics/gearbox';
import type { ShiftMode, SimVehicle } from '../physics/types';
import { createBrowserStore, readJson, type KeyValueStore } from '../storage/kv';
import { addResult, createResult, loadResults, persistResults, removeResult, type NewResult, type SavedResult } from '../storage/results';
import { SETTINGS_KEY, loadSettings, persistSettings, unknownSettingsFields, type AppSettings, type CarChoice, type DragDistance, type DynoSettings, type LiveTrafficSettings } from '../storage/settings';
import { buildSimVehicle } from '../tuning/buildSimVehicle';
import { defaultTuning, type TuningConfig } from '../tuning/tuning';

interface State {
  settings: AppSettings;
  results: SavedResult[];
}

type Action =
  | { type: 'load'; settings: AppSettings; results: SavedResult[] }
  | { type: 'patchSettings'; patch: Partial<AppSettings> }
  | { type: 'setTuning'; id: string; tuning: TuningConfig | null }
  | { type: 'toggleFavorite'; id: string }
  | { type: 'addResult'; result: SavedResult }
  | { type: 'deleteResult'; id: string }
  | { type: 'clearResults' };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'load':
      return { settings: action.settings, results: action.results };
    case 'patchSettings':
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'setTuning': {
      const tunings = { ...state.settings.tunings };
      if (action.tuning) tunings[action.id] = action.tuning;
      else delete tunings[action.id];
      return { ...state, settings: { ...state.settings, tunings } };
    }
    case 'toggleFavorite': {
      const f = state.settings.favorites;
      const favorites = f.includes(action.id) ? f.filter((x) => x !== action.id) : [...f, action.id];
      return { ...state, settings: { ...state.settings, favorites } };
    }
    case 'addResult':
      return { ...state, results: addResult(state.results, action.result) };
    case 'deleteResult':
      return { ...state, results: removeResult(state.results, action.id) };
    case 'clearResults':
      return { ...state, results: [] };
  }
}

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'good' | 'warning';
}

export interface AppContextValue {
  /** Every car the simulator can run. */
  vehicles: readonly VehicleSpec[];
  catalog: readonly CatalogEntry[];
  ownerIds: readonly string[];
  activeVehicle: VehicleSpec;
  settings: AppSettings;
  results: SavedResult[];
  /** False when localStorage is unavailable (results last for this session only). */
  persistent: boolean;
  /**
   * The device's saved profile was written by a newer version of the app: this version reads what it can but never
   * writes (changes last for this session; restoring a backup is refused), so the newer data stays intact.
   */
  readOnly: boolean;
  setActiveVehicle(id: string): void;
  tuningFor(id: string): TuningConfig;
  setTuning(id: string, tuning: TuningConfig): void;
  resetTuning(id: string): void;
  setShiftMode(mode: ShiftMode): void;
  /** Normal or Sport for every car (saved). */
  setDriveMode(mode: DriveMode): void;
  setLaunch(launch: LaunchTechnique): void;
  setTimingBasis(basis: TimingBasis): void;
  setDragLane(index: 0 | 1, choice: CarChoice): void;
  setTestCompare(choice: CarChoice | null): void;
  /** ACC following gap (global, saved). */
  setAccGap(gap: AccGapSettings): void;
  setClusterLayout(index: number): void;
  /** Live Drive traffic, seed and road (saved; restored when Live Drive opens). */
  setLiveTraffic(traffic: LiveTrafficSettings): void;
  setDragDistance(distance: DragDistance): void;
  setDyno(patch: Partial<DynoSettings>): void;
  /** Powertrain sound wanted (saved). */
  setSound(on: boolean): void;
  isFavorite(id: string): boolean;
  toggleFavorite(id: string): void;
  /** Simulation model for a vehicle with its current tune (or stock). Memoised. */
  simVehicle(id: string, variant?: 'current' | 'stock'): SimVehicle;
  saveResult(result: NewResult): SavedResult;
  deleteResult(id: string): void;
  clearResults(): void;
  toasts: Toast[];
  notify(message: string, tone?: Toast['tone']): void;
  /** Keyboard, controller and wheel bindings for the driving actions (stored separately from settings). */
  controls: ControlBindings;
  setControls(controls: ControlBindings): void;
  /** The stored profile's version record (see storage/profile.ts). */
  profile: ProfileMeta;
  /** Everything remembered on this device as one backup file (saved results optional). */
  exportProfile(includeResults: boolean): ProfileFile;
  /** Restore a profile (or a Results export) file; returns what was restored, or why nothing was. */
  importProfile(text: string): ImportOutcome;
}

export type ImportOutcome =
  | { ok: true; kind: 'profile' | 'results'; settings: boolean; controls: boolean; results: number; newer: boolean; version: number }
  | { ok: false; error: string };

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children, store }: { children: ReactNode; store?: KeyValueStore }) {
  const kv = useMemo(() => store ?? createBrowserStore(), [store]);
  // Bring stored data up to this version's profile before anything is loaded.
  const [profile] = useState<ProfileMeta>(() => openProfile(kv));
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    settings: loadSettings(kv),
    results: loadResults(kv),
  }));
  const readOnly = !!profile.newer;
  const [persistent, setPersistent] = useState(true);
  const [controls, setControlsState] = useState<ControlBindings>(() => loadBindings(kv));
  const setControls = useCallback(
    (next: ControlBindings) => {
      setControlsState(next);
      if (!readOnly) persistBindings(kv, next);
    },
    [kv, readOnly],
  );

  // Nothing is written while the stored profile is newer than this version (see `readOnly`).
  useEffect(() => {
    if (!readOnly) setPersistent(persistSettings(kv, state.settings));
  }, [kv, state.settings, readOnly]);
  // Results are written when they change, never on opening: a stored list this version could not read (another
  // format) is not replaced by the empty list it loaded.
  const loadedResults = useRef(state.results);
  useEffect(() => {
    if (readOnly || state.results === loadedResults.current) return;
    persistResults(kv, state.results);
  }, [kv, state.results, readOnly]);

  // Cache built SimVehicles by vehicle + tuning identity (undefined = stock).
  const cache = useRef(new Map<string, { tuning: TuningConfig | undefined; vehicle: SimVehicle }>());
  const simVehicle = useCallback(
    (id: string, variant: 'current' | 'stock' = 'current'): SimVehicle => {
      const spec = getVehicle(id);
      const tuning = variant === 'stock' ? undefined : state.settings.tunings[id];
      const key = `${id}:${variant}`;
      const hit = cache.current.get(key);
      if (hit && hit.tuning === tuning) return hit.vehicle;
      const vehicle = buildSimVehicle(spec, tuning ?? defaultTuning(spec));
      cache.current.set(key, { tuning, vehicle });
      return vehicle;
    },
    [state.settings.tunings],
  );

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const notify = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2600);
  }, []);

  const exportProfile = useCallback(
    (includeResults: boolean): ProfileFile => {
      if (readOnly) {
        // A newer version's profile: the backup carries the stored data exactly as it is, under its own version.
        const raw = readProfileData(kv);
        return {
          app: PROFILE_APP,
          kind: PROFILE_KIND,
          version: profile.version,
          exportedAt: new Date().toISOString(),
          settings: raw.settings as ProfileFile['settings'],
          controls: raw.controls as ProfileFile['controls'],
          ...(includeResults && raw.results !== null ? { results: raw.results as ProfileFile['results'] } : {}),
        };
      }
      return buildProfileFile({ settings: state.settings, controls, results: state.results, extraSettings: unknownSettingsFields(readJson(kv, SETTINGS_KEY)) }, { includeResults });
    },
    [kv, state.settings, state.results, controls, readOnly, profile.version],
  );
  const importProfile = useCallback(
    (text: string): ImportOutcome => {
      if (readOnly) return { ok: false, error: 'This device holds a profile saved by a newer version of the simulator; restoring here would overwrite it. Open the newer version to restore.' };
      const parsed = parseProfileFile(text);
      if (!parsed.ok) return parsed;
      const settings = parsed.settings ?? state.settings;
      const results = parsed.results ? mergeResults(state.results, parsed.results) : state.results;
      if (parsed.settings) {
        // Fields a newer version stored travel with the file; keep them for that version.
        kv.set(SETTINGS_KEY, JSON.stringify({ ...parsed.extraSettings, ...settings }));
      }
      if (parsed.controls) {
        setControlsState(parsed.controls);
        persistBindings(kv, parsed.controls);
      }
      dispatch({ type: 'load', settings, results });
      return {
        ok: true,
        kind: parsed.kind,
        settings: !!parsed.settings,
        controls: !!parsed.controls,
        results: parsed.results?.length ?? 0,
        newer: parsed.newer,
        version: parsed.version,
      };
    },
    [kv, state.settings, state.results, readOnly],
  );

  const value = useMemo<AppContextValue>(() => {
    const activeVehicle = getVehicle(state.settings.activeVehicleId);
    const patch = (p: Partial<AppSettings>) => dispatch({ type: 'patchSettings', patch: p });
    return {
      vehicles: VEHICLES,
      catalog: CATALOG,
      ownerIds: OWNER_IDS,
      activeVehicle,
      settings: state.settings,
      results: state.results,
      persistent,
      readOnly,
      setActiveVehicle: (id) => patch({ activeVehicleId: id }),
      tuningFor: (id) => state.settings.tunings[id] ?? defaultTuning(getVehicle(id)),
      setTuning: (id, tuning) => dispatch({ type: 'setTuning', id, tuning }),
      resetTuning: (id) => dispatch({ type: 'setTuning', id, tuning: null }),
      setShiftMode: (mode) => patch({ shiftMode: mode }),
      setDriveMode: (mode) => patch({ driveMode: mode }),
      setLaunch: (launch) => patch({ launch }),
      setTimingBasis: (timingBasis) => patch({ timingBasis }),
      setDragLane: (index, choice) => {
        const lanes = [...state.settings.dragLanes] as AppSettings['dragLanes'];
        lanes[index] = choice;
        patch({ dragLanes: lanes });
      },
      setTestCompare: (choice) => patch({ testCompare: choice }),
      setAccGap: (accGap) => patch({ accGap }),
      setClusterLayout: (clusterLayout) => patch({ clusterLayout }),
      setLiveTraffic: (liveTraffic) => patch({ liveTraffic }),
      setDragDistance: (dragDistance) => patch({ dragDistance }),
      setDyno: (p) => patch({ dyno: { ...state.settings.dyno, ...p } }),
      setSound: (sound) => {
        if (sound !== state.settings.sound) patch({ sound });
      },
      isFavorite: (id) => state.settings.favorites.includes(id),
      toggleFavorite: (id) => dispatch({ type: 'toggleFavorite', id }),
      simVehicle,
      saveResult: (input) => {
        const result = createResult(input);
        dispatch({ type: 'addResult', result });
        return result;
      },
      deleteResult: (id) => dispatch({ type: 'deleteResult', id }),
      clearResults: () => dispatch({ type: 'clearResults' }),
      toasts,
      notify,
      controls,
      setControls,
      profile,
      exportProfile,
      importProfile,
    };
  }, [state, persistent, readOnly, simVehicle, toasts, notify, controls, setControls, profile, exportProfile, importProfile]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}
