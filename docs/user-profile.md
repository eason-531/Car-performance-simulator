# User profile: specification for later updates

Everything the simulator remembers on a device is the **user profile**. This page says what is in it, how it is
stored and versioned, and the rules a later update must follow so that nobody loses their settings, tunes or key
bindings when the app changes. The code is `src/storage/profile.ts` (versions, migrations, backup files),
`src/storage/settings.ts` (settings and car tunes), `src/input/bindings.ts` (controls) and `src/storage/results.ts`.

## What is remembered

Every item is saved the moment it changes (there is no save button) and restored the next time the app opens.

| Area | Where it is set | Stored as |
|---|---|---|
| Active car, favourites | car picker, Garage | `settings.activeVehicleId`, `settings.favorites` |
| Car tunes: ECU stage, power, tyres, weight, limiter, estimated-parameter overrides, **gear ratios and final drive** (electric: reduction), boost link | Tuning | `settings.tunings[carId]` (only cars that were changed) |
| Key, controller and wheel bindings, dead zones, calibration | Controls | `cps:v1:controls` (`{ version: 1, slots }`) |
| Automatic / manual, Normal / Sport | Live Drive | `settings.shiftMode`, `settings.driveMode` |
| Instrument cluster layout | Live Drive (swipe) | `settings.clusterLayout` |
| Traffic density or test, its seed, road preset and traffic limit | Live Drive | `settings.liveTraffic` |
| Powertrain sound on or off | speaker button | `settings.sound` (browsers start audio only from a tap or key, so a saved "on" starts on the first one) |
| ACC following gap: Default, a preset, or your own number (e.g. 0.5 s), one choice for every car | ACC page, Live Drive, cluster | `settings.accGap` |
| Launch technique, timing basis, comparison car | Tests | `settings.launch`, `settings.timingBasis`, `settings.testCompare` |
| Drag lanes and distance | Drag Race | `settings.dragLanes`, `settings.dragDistance` |
| Dyno cars, crank or wheel, stock baseline, table view | Dyno | `settings.dyno` |
| Saved results | Tests, Drag Race, Live Drive | `cps:v1:results` (newest 100) |

Not remembered on purpose: N e-Shift (off at every start, as in the car), neutral (every drive starts in drive), the
Live Drive session itself (speed, lane, Auto Drive and cruise state), and catalog filters. The key for neutral is a
binding like any other (default `G`) and is remembered with them.

The Controls page's **Profile** tab lists all of the above as currently saved, exports it as one file and restores
it from one (with a confirmation that says what will be replaced).

## Storage layout

| Key | Content |
|---|---|
| `cps:profile` | `{ version, createdAt }`: the profile version the stored data is at |
| `cps:v1:settings` | `AppSettings` (with every car's tune) |
| `cps:v1:controls` | `{ version: 1, slots: { key, key2, pad, wheel } }` |
| `cps:v1:results` | `SavedResult[]` |

The `v1` in the key names is historic: these keys stay where they are. A change of layout is a migration (below), not
a new key that silently starts empty.

## Versioning

- `PROFILE_VERSION` (now **1**) is the version of the whole stored profile. Version 0 means data from before the
  `cps:profile` record existed (any device that used the app before this release).
- At start-up, before anything is loaded, `openProfile` runs every migration whose `to` is above the stored version,
  over the stored data, in order, and records the new version. Each migration runs once per device.
- Data stored by a **newer** version (the record's version is above this build's) is left exactly as it is. This
  build then runs **read-only**: it loads what it can read and works for the session, but writes nothing to any
  profile key (settings, tunes, bindings, results, the version record), whatever the user changes; restoring a
  backup is refused, and an exported backup is the stored data byte for byte under the newer version. The Profile
  tab and the Results page say so. Opening an older build (an old tab, a preview deployment) therefore cannot
  damage a newer profile.
- Results are written when they change, never on opening, so a stored list this build cannot read is not replaced
  by the empty list it loaded.
- Every loader validates what it reads (`sanitizeSettings`, `sanitizeTuning`, `sanitizeGearing`, `parseBindings`,
  `sanitizeResult`): anything missing or malformed falls back to its default, field by field, never the whole
  profile.
- When a build of the **same** profile version saves (a newer build added something without a version change), it
  keeps what it cannot read: unknown top-level settings fields (`unknownSettingsFields`), tunes of cars it does not
  know and unknown fields inside the tunes it saves (`mergeUnknownTunings`; resetting a car to stock drops its tune,
  unknown fields included), and favourites its catalog does not have. Selections that name an unknown car (active
  car, drag lanes, test comparison, dyno cars) fall back to defaults when saved. Anything else that an older build
  could not keep needs a version bump (below).

## Backup file

```json
{
  "app": "car-performance-simulator",
  "kind": "profile",
  "version": 1,
  "exportedAt": "2026-12-12T09:30:00.000Z",
  "settings": { "...": "AppSettings, plus any unknown top-level fields" },
  "controls": { "version": 1, "slots": { "key": {}, "key2": {}, "pad": {}, "wheel": {} } },
  "results": []
}
```

- `results` is present only when chosen at export.
- Restoring runs the same migrations from the file's `version`, then the same loaders. Settings and bindings are
  replaced; results are added to the saved ones (one copy per id, newest first, 100 at most).
- A file from a newer version restores everything this version knows and keeps the rest of its settings for that
  version.
- The Results page's "Export JSON" file (`{ app, version: 1, exportedAt, results }`, no `kind`) is accepted too and
  adds its results.
- Files over 5 MB, invalid JSON and files without `"app": "car-performance-simulator"` are refused without writing
  anything.

## Rules for a later update

1. **Adding a setting** (the usual case): add the field to `AppSettings`, a default in `defaultSettings()` and
   validation in `sanitizeSettings()`. No version change: older saves load it with its default. Add it to the
   table above and to the Profile tab's summary if a user would look for it there.
2. **Adding to a car's tune**: same, in `TuningConfig`, `defaultTuning()`, `sanitizeTuning()` and `isStock()` (and
   `describeTuning()` if it should show in the tune summary). Store values the way a spec sheet states them (as
   gearing does: absolute ratios, `null` for "the car's own"), so a corrected car data file still reaches every value
   the user did not change.
3. **Renaming, moving, splitting or changing the meaning or unit of a stored field**: raise `PROFILE_VERSION` and
   append a migration `{ to, summary, migrate }` to `PROFILE_MIGRATIONS`. A migration takes the raw stored data
   (`{ settings, controls, results }`, any of them possibly missing or malformed) and returns it in the new shape; it
   must never throw. Remove the old field in the same migration (unknown fields are otherwise kept). Add a test that
   runs it from every earlier version.
4. **Changing the bindings or results format**: raise `PROFILE_VERSION` (so older builds go read-only instead of
   resetting them), bump the bindings record's own `version` in `bindings.ts` where it applies, and convert the old
   format in a profile migration; `parseBindings` ignores a record of another version and `loadResults` anything
   that is not a list.
5. **Removing a car or changing its gear count**: nothing to migrate: its tune is dropped or its gear list falls back
   to stock on load (the final drive is kept). Car ids that change go through `canonicalId` (the catalog's legacy-id
   map).
6. Never remove or rename a storage key without a migration that moves its data.
7. Keep `src/storage/__tests__/profile.test.ts` passing: it pins the keys, the round trip of every remembered area,
   the newer-version guard and the migration runner.

## Migration log

| Version | Change |
|---|---|
| 1 | Baseline (this release): the profile record; settings gain gearing in car tunes and the remembered traffic, drag distance, dyno and sound choices, all additive with defaults. No stored data is rewritten. Read-only mode for newer profiles; unknown tunes, tune fields and favourites kept on save (Codex P2 `opening_newer_profile_overwrites_unrecognized_data`). |
