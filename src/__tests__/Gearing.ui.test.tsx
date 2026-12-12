// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const LEXUS = 'lexus-is200t-2016-tw';
const mount = (store: KeyValueStore) => {
  window.location.hash = '#/tuning';
  return render(
    <AppProvider store={store}>
      <App />
    </AppProvider>,
  );
};
const gearing = (store: KeyValueStore) => JSON.parse(store.get(SETTINGS_KEY)!).tunings[LEXUS].gearing;

describe('Gear reset in Tuning (UI)', () => {
  afterEach(cleanup);

  it('2nd 3.000 / 3rd 2.790: resetting 2nd is unavailable (explained) until 3rd moves; nothing is lost on reload', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, tunings: { [LEXUS]: { gearing: { ratios: [null, 3, 2.79, null, null, null, null, null], finalDrive: null } } } }));
    let view = mount(store);
    const reset2 = screen.getByRole('button', { name: /^Reset 2nd gear to stock \(unavailable: Stock 2\.724 would fall below 3rd gear \(2\.790\)/ });
    expect(reset2.hasAttribute('disabled')).toBe(true);
    fireEvent.click(reset2);
    expect(screen.getAllByText(/change 3rd first, or reset all gearing/).length).toBeGreaterThan(0);
    // 3rd back to stock: then 2nd resets.
    fireEvent.click(screen.getByRole('button', { name: 'Reset 3rd gear to stock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset 2nd gear to stock' }));
    expect(screen.queryByRole('button', { name: /^Reset 2nd gear to stock/ })).toBeNull();
    view.unmount();
    expect(gearing(store)).toEqual({ ratios: [], finalDrive: null });
    // The earlier build's inverted save (2nd stock, 3rd 2.790) loads with 3rd kept and 2nd moved just above it.
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, tunings: { [LEXUS]: { gearing: { ratios: [null, null, 2.79, null, null, null, null, null], finalDrive: null } } } }));
    view = mount(store);
    expect(screen.getByText('2.790')).toBeTruthy();
    expect(screen.getByText('2.818')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Raise 4th gear ratio by 0.01' }));
    view.unmount();
    expect(gearing(store).ratios.slice(1, 4)).toEqual([2.818, 2.79, 1.474]);
  });
});
