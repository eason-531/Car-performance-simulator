// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { PROFILE_APP, PROFILE_META_KEY } from '../storage/profile';
import { CONTROLS_KEY } from '../input/bindings';
import { SETTINGS_KEY } from '../storage/settings';

const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';

function renderAt(store: KeyValueStore) {
  window.location.hash = '#/controls/profile';
  return render(
    <AppProvider store={store}>
      <App />
    </AppProvider>,
  );
}

describe('Profile tab (UI)', () => {
  beforeEach(() => {
    window.location.hash = '';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('lists what is remembered and records the profile version', () => {
    const store = createMemoryStore();
    store.set(
      SETTINGS_KEY,
      JSON.stringify({
        activeVehicleId: SKODA,
        tunings: { [LEXUS]: { gearing: { ratios: [], finalDrive: 3.4 } } },
        accGap: { choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } },
        liveTraffic: { mode: 'heavy', seed: 77, road: { preset: 'autobahn', limitKmh: null } },
        sound: true,
      }),
    );
    renderAt(store);
    expect(screen.getByRole('heading', { name: 'Your profile' })).toBeTruthy();
    expect(screen.getByText('Škoda Superb 280')).toBeTruthy();
    expect(screen.getByText(/1 car tuned \(Lexus IS200t\) · 1 with custom gearing/)).toBeTruthy();
    expect(screen.getByText('Custom')).toBeTruthy();
    expect(screen.getByText(/Heavy · Autobahn no limit · seed #77/)).toBeTruthy();
    expect(screen.getByText(/sound on/)).toBeTruthy();
    expect(JSON.parse(store.get(PROFILE_META_KEY)!).version).toBe(1);
  });

  it('restores a backup after confirmation: settings, tunes, bindings and results', async () => {
    const store = createMemoryStore();
    renderAt(store);
    const backup = {
      app: PROFILE_APP,
      kind: 'profile',
      version: 1,
      exportedAt: '2026-12-12T00:00:00.000Z',
      settings: { activeVehicleId: SKODA, accGap: { choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } }, tunings: { [SKODA]: { gearing: { ratios: [], finalDrive: 5 } } } },
      controls: { version: 1, slots: { key: { shiftUp: { type: 'key', key: 'p' } }, key2: {}, pad: {}, wheel: {} } },
    };
    const file = new File([JSON.stringify(backup)], 'backup.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Profile file to restore'), { target: { files: [file] } });
    });
    const confirm = await screen.findByRole('alertdialog', { name: 'Confirm restore' });
    expect(confirm.textContent).toMatch(/replaces your settings and car tunes and your control bindings/);
    // Nothing is written before the confirmation.
    expect(store.get(CONTROLS_KEY)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screen.getByText(/Restored settings and car tunes, control bindings\./)).toBeTruthy();
    const settings = JSON.parse(store.get(SETTINGS_KEY)!);
    expect(settings.activeVehicleId).toBe(SKODA);
    expect(settings.accGap.custom.timeS).toBe(0.5);
    expect(settings.tunings[SKODA].gearing.finalDrive).toBe(5);
    expect(JSON.parse(store.get(CONTROLS_KEY)!).slots.key.shiftUp).toEqual({ type: 'key', key: 'p' });
  });

  it('refuses a file that is not a profile, and exports one', async () => {
    const store = createMemoryStore();
    renderAt(store);
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Profile file to restore'), { target: { files: [new File(['{"hello":1}'], 'other.json')] } });
    });
    expect(await screen.findByText('other.json: The file was not made by this simulator.')).toBeTruthy();
    const blobs: Blob[] = [];
    Object.assign(URL, { createObjectURL: (b: Blob) => (blobs.push(b), 'blob:x'), revokeObjectURL: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Export profile' }));
    expect(click).toHaveBeenCalled();
    const exported = JSON.parse(await blobs[0].text());
    expect(exported).toMatchObject({ app: PROFILE_APP, kind: 'profile', version: 1 });
    expect(exported.settings.activeVehicleId).toBe(LEXUS);
  });
});
