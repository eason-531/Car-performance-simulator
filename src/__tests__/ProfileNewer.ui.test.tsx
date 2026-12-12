// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { CONTROLS_KEY } from '../input/bindings';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { PROFILE_META_KEY, PROFILE_VERSION } from '../storage/profile';
import { RESULTS_KEY } from '../storage/results';
import { SETTINGS_KEY } from '../storage/settings';

const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';

/** What a later version could have stored: unknown fields at every level, a car this version lacks, other formats. */
function newerData() {
  return {
    settings: JSON.stringify({
      activeVehicleId: LEXUS,
      units: 'imperial',
      favorites: [SKODA, 'future-car-2031'],
      tunings: {
        [LEXUS]: { ecuStage: 'stock', powerAdjustPct: 5, launchMap: 'aggressive', gearing: { ratios: [], finalDrive: null } },
        'future-car-2031': { ecuStage: 'stage2', boostTarget: 1.4 },
      },
    }),
    controls: JSON.stringify({ version: 2, slots: { key: { throttle: { type: 'key', key: 'k', modifiers: ['shift'] } } } }),
    results: JSON.stringify({ format: 'results/v2', items: [{ id: 'r1', laps: [61.2, 60.8] }] }),
  };
}

function mount(store: KeyValueStore, hash = '#/tuning') {
  window.location.hash = hash;
  return render(
    <AppProvider store={store}>
      <App />
    </AppProvider>,
  );
}

/** Edits a user would make: a tune, a binding (default restored), a saved test result. */
function edit() {
  const nav = within(screen.getByRole('navigation', { name: 'Main' }));
  fireEvent.click(nav.getByRole('button', { name: /^Tuning/ }));
  fireEvent.click(screen.getByRole('radio', { name: /Stage 1/ }));
  fireEvent.click(nav.getByRole('button', { name: /^Tests/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Save result' }));
  fireEvent.click(nav.getByRole('button', { name: /^Controls/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Restore keyboard defaults' }));
}

describe('a profile saved by a newer version', () => {
  beforeEach(() => {
    window.location.hash = '';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('newer profile version: mounting, editing and restarting leave every stored key exactly as it was', () => {
    const store = createMemoryStore();
    const data = newerData();
    const meta = JSON.stringify({ version: PROFILE_VERSION + 1, createdAt: '2026-01-01T00:00:00.000Z' });
    store.set(PROFILE_META_KEY, meta);
    store.set(SETTINGS_KEY, data.settings);
    store.set(CONTROLS_KEY, data.controls);
    store.set(RESULTS_KEY, data.results);
    const view = mount(store);
    edit();
    // The app works for the session (the tune applied in memory)…
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: /^Tuning/ }));
    expect(screen.getByRole('button', { name: 'Reset to stock' })).toBeTruthy();
    view.unmount();
    // …but nothing was written.
    expect(store.get(SETTINGS_KEY)).toBe(data.settings);
    expect(store.get(CONTROLS_KEY)).toBe(data.controls);
    expect(store.get(RESULTS_KEY)).toBe(data.results);
    expect(store.get(PROFILE_META_KEY)).toBe(meta);
    // Restart: the same, with the reason shown and restoring turned off.
    mount(store, '#/controls/profile');
    expect(screen.getByText(/made by a newer version of the simulator/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Restore from file…' }).hasAttribute('disabled')).toBe(true);
    expect(store.get(SETTINGS_KEY)).toBe(data.settings);
  });

  it('a backup made in that state carries the stored data unchanged', async () => {
    const store = createMemoryStore();
    const data = newerData();
    store.set(PROFILE_META_KEY, JSON.stringify({ version: PROFILE_VERSION + 1, createdAt: '2026-01-01T00:00:00.000Z' }));
    store.set(SETTINGS_KEY, data.settings);
    store.set(RESULTS_KEY, data.results);
    mount(store, '#/controls/profile');
    const blobs: Blob[] = [];
    Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), 'blob:x'), revokeObjectURL: () => {} });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Export profile' }));
    const file = JSON.parse(await blobs[0].text());
    expect(file.version).toBe(PROFILE_VERSION + 1);
    expect(file.settings).toEqual(JSON.parse(data.settings));
    expect(file.results).toEqual(JSON.parse(data.results));
  });

  it('same profile version with newer additions: unknown cars, tune fields, favourites and top-level fields survive edits and restarts', () => {
    const store = createMemoryStore();
    const data = newerData();
    store.set(SETTINGS_KEY, data.settings);
    // A results list this version cannot read is not replaced on opening.
    store.set(RESULTS_KEY, data.results);
    let view = mount(store);
    view.unmount();
    expect(store.get(RESULTS_KEY)).toBe(data.results);
    view = mount(store);
    fireEvent.click(screen.getByRole('radio', { name: /Stage 1/ }));
    view.unmount();
    const saved = JSON.parse(store.get(SETTINGS_KEY)!);
    expect(saved.units).toBe('imperial');
    expect(saved.favorites).toEqual([SKODA, 'future-car-2031']);
    expect(saved.tunings['future-car-2031']).toEqual({ ecuStage: 'stage2', boostTarget: 1.4 });
    expect(saved.tunings[LEXUS].launchMap).toBe('aggressive');
    expect(saved.tunings[LEXUS].ecuStage).toBe('stage1');
    expect(saved.tunings[LEXUS].powerAdjustPct).toBe(5);
    // Restart and edit again: still there; a reset to stock removes that car's tune, unknown fields included.
    act(() => {
      view = mount(store);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset to stock' }));
    view.unmount();
    const after = JSON.parse(store.get(SETTINGS_KEY)!);
    expect(after.tunings[LEXUS]).toBeUndefined();
    expect(after.tunings['future-car-2031']).toEqual({ ecuStage: 'stage2', boostTarget: 1.4 });
    expect(after.units).toBe('imperial');
  });
});
