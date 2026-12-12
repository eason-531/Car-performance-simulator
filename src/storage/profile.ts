import { CONTROLS_KEY, bindingsRecord, parseBindings, type ControlBindings } from '../input/bindings';
import { readJson, type KeyValueStore } from './kv';
import { MAX_RESULTS, RESULTS_KEY, sanitizeResult, type SavedResult } from './results';
import { SETTINGS_KEY, sanitizeSettings, unknownSettingsFields, type AppSettings } from './settings';

/**
 * The user profile: everything the app remembers on this device, as one versioned whole.
 *
 * Storage stays split by domain (settings with every car's tune, control bindings, saved results), each under
 * its own key, and a small record (`PROFILE_META_KEY`) holds the profile version the stored data is at. When the
 * app starts it runs every migration newer than that version over the stored data, so a later update that
 * changes how something is stored converts it instead of dropping it. The same migrations run over an imported
 * profile file, so a backup made by any earlier version restores. The specification for later updates is in
 * docs/user-profile.md.
 */
export const PROFILE_APP = 'car-performance-simulator';
export const PROFILE_KIND = 'profile';
/** Current profile version. Raise it (and add a migration) whenever stored data changes shape incompatibly. */
export const PROFILE_VERSION = 1;
export const PROFILE_META_KEY = 'cps:profile';
/** Largest profile file accepted for import (a full one with 100 results is ~0.5 MB). */
export const MAX_PROFILE_FILE_BYTES = 5_000_000;

/** The stored data of a profile, as raw JSON values (validated only when loaded). */
export interface ProfileData {
  settings: unknown;
  controls: unknown;
  results: unknown;
}

export interface ProfileMeta {
  /** Version the stored data is at. */
  version: number;
  /** When this device first stored a profile record (ISO). */
  createdAt: string;
  /** Stored by a newer version of the app: left as it is (nothing migrated or downgraded). */
  newer?: boolean;
}

export interface ProfileMigration {
  /** Version this migration produces (from `to − 1`). */
  to: number;
  /** What changed, for the record. */
  summary: string;
  migrate(data: ProfileData): ProfileData;
}

/**
 * Ordered migrations. Each takes the data at version `to − 1` and returns it at `to`; it must accept anything
 * (missing or malformed parts stay as they are and are cleaned up by the loaders). Additive fields need no
 * migration: the loaders fill them with defaults.
 */
export const PROFILE_MIGRATIONS: readonly ProfileMigration[] = [
  {
    to: 1,
    summary:
      'Baseline: settings (with tunes, now including gearing, and the remembered traffic, drag, dyno and sound choices), control bindings v1 and saved results as stored before the profile record existed. New fields load with their defaults.',
    migrate: (d) => d,
  },
];

/** Run the migrations after `from` (0 = data from before the profile record existed). */
export function migrateProfileData(data: ProfileData, from: number, migrations: readonly ProfileMigration[] = PROFILE_MIGRATIONS): ProfileData {
  let out = data;
  for (const m of migrations) if (m.to > from) out = m.migrate(out);
  return out;
}

export function readProfileData(kv: KeyValueStore): ProfileData {
  return { settings: readJson(kv, SETTINGS_KEY), controls: readJson(kv, CONTROLS_KEY), results: readJson(kv, RESULTS_KEY) };
}

function writeProfileData(kv: KeyValueStore, data: ProfileData): void {
  if (data.settings !== null && data.settings !== undefined) kv.set(SETTINGS_KEY, JSON.stringify(data.settings));
  if (data.controls !== null && data.controls !== undefined) kv.set(CONTROLS_KEY, JSON.stringify(data.controls));
  if (data.results !== null && data.results !== undefined) kv.set(RESULTS_KEY, JSON.stringify(data.results));
}

function readMeta(kv: KeyValueStore): ProfileMeta | null {
  const raw = readJson(kv, PROFILE_META_KEY);
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Number.isInteger(r.version) || (r.version as number) < 0) return null;
  return { version: r.version as number, createdAt: typeof r.createdAt === 'string' ? r.createdAt : new Date(0).toISOString() };
}

/**
 * Bring the stored profile up to this version before anything is loaded: run the newer migrations over the
 * stored data and record the version. Data stored by a newer version of the app is left untouched.
 */
export function openProfile(kv: KeyValueStore, now: Date = new Date(), migrations: readonly ProfileMigration[] = PROFILE_MIGRATIONS): ProfileMeta {
  const current = migrations.reduce((v, m) => Math.max(v, m.to), 0);
  const meta = readMeta(kv);
  if (meta && meta.version > current) return { ...meta, newer: true };
  const from = meta?.version ?? 0;
  if (from < current) writeProfileData(kv, migrateProfileData(readProfileData(kv), from, migrations));
  const next: ProfileMeta = { version: current, createdAt: meta?.createdAt ?? now.toISOString() };
  if (!meta || meta.version !== current) kv.set(PROFILE_META_KEY, JSON.stringify(next));
  return next;
}

/** A profile backup file. */
export interface ProfileFile {
  app: typeof PROFILE_APP;
  kind: typeof PROFILE_KIND;
  version: number;
  exportedAt: string;
  settings: AppSettings & Record<string, unknown>;
  controls: { version: number; slots: ControlBindings };
  /** Only when chosen at export. */
  results?: SavedResult[];
}

export function buildProfileFile(
  input: { settings: AppSettings; controls: ControlBindings; results: readonly SavedResult[]; extraSettings?: Record<string, unknown> },
  options: { includeResults: boolean; now?: Date } = { includeResults: false },
): ProfileFile {
  return {
    app: PROFILE_APP,
    kind: PROFILE_KIND,
    version: PROFILE_VERSION,
    exportedAt: (options.now ?? new Date()).toISOString(),
    settings: { ...(input.extraSettings ?? {}), ...input.settings },
    controls: bindingsRecord(input.controls),
    ...(options.includeResults ? { results: [...input.results] } : {}),
  };
}

export function profileFileName(now: Date = new Date()): string {
  return `car-simulator-profile-${now.toISOString().slice(0, 10)}.json`;
}

export type ParsedProfile =
  | {
      ok: true;
      /** A full profile, or a results export from the Results page (results only). */
      kind: 'profile' | 'results';
      version: number;
      /** Made by a newer version of the app: what this version knows is restored, the rest is kept as it is. */
      newer: boolean;
      settings: AppSettings | null;
      /** Top-level settings fields this version does not know (kept for the newer version). */
      extraSettings: Record<string, unknown>;
      controls: ControlBindings | null;
      results: SavedResult[] | null;
    }
  | { ok: false; error: string };

/** Read and validate a profile (or results) file; nothing is written. */
export function parseProfileFile(text: string): ParsedProfile {
  if (text.length > MAX_PROFILE_FILE_BYTES) return { ok: false, error: 'The file is too large to be a profile.' };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'The file is not a profile.' };
  const r = raw as Record<string, unknown>;
  if (r.app !== PROFILE_APP) return { ok: false, error: 'The file was not made by this simulator.' };
  const version = Number.isInteger(r.version) && (r.version as number) >= 0 ? (r.version as number) : 0;
  const parseResults = (v: unknown) =>
    Array.isArray(v) ? v.map(sanitizeResult).filter((x): x is SavedResult => x !== null).slice(0, MAX_RESULTS) : null;
  if (r.kind !== PROFILE_KIND) {
    // The Results page's "Export JSON" file: results only.
    const results = parseResults(r.results);
    if (!results) return { ok: false, error: 'The file is not a profile.' };
    return { ok: true, kind: 'results', version, newer: false, settings: null, extraSettings: {}, controls: null, results };
  }
  const newer = version > PROFILE_VERSION;
  const data = newer ? { settings: r.settings, controls: r.controls, results: r.results } : migrateProfileData({ settings: r.settings, controls: r.controls, results: r.results }, version);
  const hasSettings = !!data.settings && typeof data.settings === 'object';
  return {
    ok: true,
    kind: 'profile',
    version,
    newer,
    settings: hasSettings ? sanitizeSettings(data.settings) : null,
    extraSettings: hasSettings ? unknownSettingsFields(data.settings) : {},
    controls: data.controls && typeof data.controls === 'object' ? parseBindings(data.controls) : null,
    results: parseResults(data.results),
  };
}

/** Saved results after an import: both sets, one copy per id (the file's copy wins), newest first, capped. */
export function mergeResults(current: readonly SavedResult[], imported: readonly SavedResult[]): SavedResult[] {
  const byId = new Map<string, SavedResult>();
  for (const r of current) byId.set(r.id, r);
  for (const r of imported) byId.set(r.id, r);
  return [...byId.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, MAX_RESULTS);
}
