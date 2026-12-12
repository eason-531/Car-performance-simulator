import { describe, expect, it } from 'vitest';
import { CONTROLS_KEY, emptyBindings, loadBindings, persistBindings, withBinding } from '../../input/bindings';
import { emptyMetrics } from '../../physics/metrics';
import { lexus, skoda } from '../../test-helpers';
import { stockGearing, withFinalDrive, withGearRatio } from '../../tuning/gearing';
import { defaultTuning } from '../../tuning/tuning';
import { createMemoryStore } from '../kv';
import {
  PROFILE_APP,
  PROFILE_META_KEY,
  PROFILE_VERSION,
  buildProfileFile,
  mergeResults,
  migrateProfileData,
  openProfile,
  parseProfileFile,
  type ProfileMigration,
} from '../profile';
import { RESULTS_KEY, createResult, loadResults, persistResults, type SavedResult } from '../results';
import { SETTINGS_KEY, defaultSettings, loadSettings, persistSettings, sanitizeSettings, type AppSettings } from '../settings';

const result = (id: string, createdAt: string): SavedResult => ({
  ...createResult(
    {
      source: 'test',
      vehicleId: lexus.id,
      vehicleName: lexus.shortName,
      colorSlot: 0,
      tuningLabel: 'Stock',
      tuning: defaultTuning(lexus),
      launch: 'brake-boost',
      powerPs: 245,
      torqueNm: 350,
      massKg: 1755,
      metrics: { ...emptyMetrics(), zeroTo100KmhS: 7.1, topSpeedKmh: 200 },
      trace: [{ t: 0, speedKmh: 0 }, { t: 1, speedKmh: 20 }],
    },
    new Date(createdAt),
  ),
  id,
});

/** A profile with something set in every remembered area. */
function richSettings(): AppSettings {
  const d = defaultSettings();
  return {
    ...d,
    activeVehicleId: skoda.id,
    tunings: {
      [lexus.id]: { ...defaultTuning(lexus), ecuStage: 'stage1', gearing: withFinalDrive(lexus, withGearRatio(lexus, stockGearing(), 0, 5), 3.5) },
    },
    shiftMode: 'manual',
    driveMode: 'sport',
    launch: 'standard',
    favorites: [lexus.id],
    timingBasis: 'rollout-1ft',
    accGap: { choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } },
    clusterLayout: 3,
    liveTraffic: { mode: 'heavy', seed: 4242, road: { preset: 'autobahn', limitKmh: 130 } },
    dragDistance: 'half',
    dyno: { cars: [skoda.id], showStock: false, measure: 'wheel', table: true },
    sound: true,
  };
}

describe('remembered settings', () => {
  it('every remembered choice survives a save and a reload exactly', () => {
    const store = createMemoryStore();
    const s = richSettings();
    persistSettings(store, s);
    expect(loadSettings(store)).toEqual(s);
  });

  it('a save from before these settings existed loads with their defaults', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: lexus.id, tunings: { [lexus.id]: { ecuStage: 'stage1' } } }));
    const s = loadSettings(store);
    const d = defaultSettings();
    expect(s.liveTraffic).toEqual(d.liveTraffic);
    expect(s.dragDistance).toBe('quarter');
    expect(s.dyno).toEqual(d.dyno);
    expect(s.sound).toBe(false);
    expect(s.tunings[lexus.id].gearing).toEqual(stockGearing());
  });

  it('untrusted values are cleaned up', () => {
    const s = sanitizeSettings({
      liveTraffic: { mode: 'rush-hour', seed: -7.9, road: { preset: 'moon', limitKmh: 999 } },
      dragDistance: 'mile',
      dyno: { cars: ['nope', lexus.id, lexus.id, skoda.id, 'x', skoda.id], measure: 'hub', showStock: 'yes', table: 1 },
      sound: 'on',
    });
    expect(s.liveTraffic).toEqual({ mode: 'off', seed: 7, road: { preset: 'taiwan', limitKmh: 200 } });
    expect(s.dragDistance).toBe('quarter');
    expect(s.dyno).toEqual({ cars: [lexus.id, skoda.id], showStock: true, measure: 'crank', table: false });
    expect(s.sound).toBe(false);
  });

  it('fields a newer version stored are kept when this version saves', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ ...defaultSettings(), units: 'imperial', futureThing: { a: 1 } }));
    const s = loadSettings(store);
    persistSettings(store, { ...s, clusterLayout: 2 });
    const raw = JSON.parse(store.get(SETTINGS_KEY)!);
    expect(raw.units).toBe('imperial');
    expect(raw.futureThing).toEqual({ a: 1 });
    expect(raw.clusterLayout).toBe(2);
  });
});

describe('profile versions and migrations', () => {
  it('a device from before the profile record: data untouched, version recorded once', () => {
    const store = createMemoryStore();
    persistSettings(store, richSettings());
    const before = store.get(SETTINGS_KEY);
    const meta = openProfile(store, new Date('2026-12-12T10:00:00Z'));
    expect(meta).toEqual({ version: PROFILE_VERSION, createdAt: '2026-12-12T10:00:00.000Z' });
    expect(JSON.parse(store.get(PROFILE_META_KEY)!)).toEqual(meta);
    expect(store.get(SETTINGS_KEY)).toBe(before);
    // Opening again keeps the original date.
    expect(openProfile(store, new Date('2027-01-01T00:00:00Z')).createdAt).toBe('2026-12-12T10:00:00.000Z');
  });

  it('later migrations run in order over the stored data, once', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: lexus.id, oldName: 3 }));
    store.set(PROFILE_META_KEY, JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00.000Z' }));
    let runs = 0;
    const migrations: ProfileMigration[] = [
      { to: 1, summary: 'baseline', migrate: (d) => d },
      {
        to: 2,
        summary: 'rename oldName → clusterLayout',
        migrate: (d) => {
          runs++;
          const { oldName, ...rest } = d.settings as Record<string, unknown>;
          return { ...d, settings: { ...rest, clusterLayout: oldName } };
        },
      },
    ];
    expect(openProfile(store, new Date(), migrations).version).toBe(2);
    expect(openProfile(store, new Date(), migrations).version).toBe(2);
    expect(runs).toBe(1);
    expect(loadSettings(store).clusterLayout).toBe(3);
    expect(JSON.parse(store.get(SETTINGS_KEY)!).oldName).toBeUndefined();
  });

  it('data stored by a newer version is left exactly as it is', () => {
    const store = createMemoryStore();
    store.set(PROFILE_META_KEY, JSON.stringify({ version: PROFILE_VERSION + 5, createdAt: '2026-01-01T00:00:00.000Z' }));
    store.set(SETTINGS_KEY, '{"activeVehicleId":"x","fromTheFuture":true}');
    const meta = openProfile(store);
    expect(meta.newer).toBe(true);
    expect(store.get(SETTINGS_KEY)).toBe('{"activeVehicleId":"x","fromTheFuture":true}');
    expect(JSON.parse(store.get(PROFILE_META_KEY)!).version).toBe(PROFILE_VERSION + 5);
  });

  it('migrations accept anything', () => {
    expect(migrateProfileData({ settings: null, controls: 'x', results: 3 }, 0)).toEqual({ settings: null, controls: 'x', results: 3 });
  });
});

describe('profile backup and restore', () => {
  it('round-trips everything remembered, results optional', () => {
    const settings = richSettings();
    const controls = withBinding(emptyBindings(), 'key', 'shiftUp', { type: 'key', key: 'p' });
    const results = [result('a', '2026-12-01T00:00:00Z')];
    const file = buildProfileFile({ settings, controls, results }, { includeResults: true, now: new Date('2026-12-12T00:00:00Z') });
    expect(file).toMatchObject({ app: PROFILE_APP, kind: 'profile', version: PROFILE_VERSION, exportedAt: '2026-12-12T00:00:00.000Z' });
    const parsed = parseProfileFile(JSON.stringify(file));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.kind).toBe('profile');
    expect(parsed.settings).toEqual(settings);
    expect(parsed.controls).toEqual(controls);
    expect(parsed.results).toEqual(results);
    // Without results.
    const lean = parseProfileFile(JSON.stringify(buildProfileFile({ settings, controls, results }, { includeResults: false })));
    expect(lean.ok && lean.results).toBeNull();
  });

  it('accepts the Results page export (results only) and rejects anything else', () => {
    const results = [result('a', '2026-12-01T00:00:00Z')];
    const parsed = parseProfileFile(JSON.stringify({ app: PROFILE_APP, version: 1, exportedAt: 'x', results }));
    expect(parsed.ok && parsed.kind).toBe('results');
    expect(parsed.ok && parsed.results).toEqual(results);
    expect(parseProfileFile('not json').ok).toBe(false);
    expect(parseProfileFile('[]').ok).toBe(false);
    expect(parseProfileFile(JSON.stringify({ app: 'something-else', kind: 'profile' })).ok).toBe(false);
    expect(parseProfileFile(JSON.stringify({ app: PROFILE_APP })).ok).toBe(false);
    expect(parseProfileFile('x'.repeat(5_000_001)).ok).toBe(false);
  });

  it('a file from a newer version restores what this version knows and keeps the rest', () => {
    const file = { ...buildProfileFile({ settings: richSettings(), controls: emptyBindings(), results: [] }), version: PROFILE_VERSION + 1 };
    (file.settings as Record<string, unknown>).units = 'imperial';
    const parsed = parseProfileFile(JSON.stringify(file));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.newer).toBe(true);
    expect(parsed.settings).toEqual(richSettings());
    expect(parsed.extraSettings).toEqual({ units: 'imperial' });
  });

  it('a damaged file restores what is valid (defaults for the rest)', () => {
    const parsed = parseProfileFile(JSON.stringify({ app: PROFILE_APP, kind: 'profile', version: 1, settings: { accGap: { choice: 'custom', custom: { mode: 'time', timeS: 0.5 } }, dragDistance: 42 }, controls: { version: 99 }, results: [{ junk: true }] }));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.settings!.accGap).toEqual({ choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } });
    expect(parsed.settings!.dragDistance).toBe('quarter');
    expect(parsed.controls).toEqual(emptyBindings());
    expect(parsed.results).toEqual([]);
  });

  it('restored results join the saved ones, one copy per id, newest first', () => {
    const merged = mergeResults([result('a', '2026-12-01T00:00:00Z'), result('b', '2026-12-03T00:00:00Z')], [result('b', '2026-12-03T00:00:00Z'), result('c', '2026-12-02T00:00:00Z')]);
    expect(merged.map((r) => r.id)).toEqual(['b', 'c', 'a']);
  });

  it('storage keys stay where earlier versions put them', () => {
    // Earlier builds read these keys directly; a later version must migrate rather than move them silently.
    expect(SETTINGS_KEY).toBe('cps:v1:settings');
    expect(CONTROLS_KEY).toBe('cps:v1:controls');
    expect(RESULTS_KEY).toBe('cps:v1:results');
    const store = createMemoryStore();
    persistBindings(store, withBinding(emptyBindings(), 'key', 'reset', { type: 'key', key: 't' }));
    persistResults(store, [result('a', '2026-12-01T00:00:00Z')]);
    expect(loadBindings(store).key.reset).toEqual({ type: 'key', key: 't' });
    expect(loadResults(store)).toHaveLength(1);
  });
});
