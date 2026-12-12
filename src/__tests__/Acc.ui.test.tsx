// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const LEXUS = 'lexus-is200t-2016-tw';
const SKODA = 'skoda-superb-combi-lk-280';

function renderAt(hash: string, store: KeyValueStore) {
  window.location.hash = hash;
  return render(<AppProvider store={store}><App /></AppProvider>);
}
const saved = (store: KeyValueStore) => JSON.parse(store.get(SETTINGS_KEY)!);
const choices = () => within(screen.getByRole('radiogroup', { name: 'Following gap choice' }));
const input = () => screen.getByLabelText(/Custom (time gap in seconds|distance in metres)/) as HTMLInputElement;

describe('ACC settings page (UI)', () => {
  beforeEach(() => {
    window.location.hash = '#/acc';
  });
  afterEach(cleanup);

  it('an untouched save keeps Default selected and labels which default applies to the active car', () => {
    // A save from before this setting existed: no accGap at all.
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, shiftMode: 'auto' }));
    const view = renderAt('#/acc', store);
    expect(screen.getByRole('heading', { level: 1, name: 'ACC settings' })).toBeTruthy();
    expect(choices().getByRole('radio', { name: /^Default/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Default for the Lexus IS200t:/).textContent).toMatch(/Simulator default.*could not be verified/);
    expect(screen.getByRole('button', { name: 'Reset to Default' }).hasAttribute('disabled')).toBe(true);
    view.unmount();
    // The Superb has no factory ACC (owner equipment data).
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: SKODA }));
    renderAt('#/acc', store);
    expect(screen.getByText(/Default for the Škoda Superb 280:/).textContent).toMatch(/no factory adaptive cruise control/);
  });

  it('a custom time gap is entered, used, saved across a reload and offered in Live Drive', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
    const view = renderAt('#/acc', store);
    fireEvent.change(input(), { target: { value: '1.3' } });
    // The custom preview shows the typed number at a few speeds before it is used: 5 m + 1.3 s × 100 km/h ≈ 41 m.
    expect(screen.getAllByLabelText('Target distance by speed').at(-1)!.textContent).toContain('41 m');
    fireEvent.click(screen.getByRole('button', { name: 'Use custom gap' }));
    expect(saved(store).accGap).toEqual({ choice: 'custom', custom: { mode: 'time', timeS: 1.3, distanceM: 40 } });
    expect(choices().getByRole('radio', { name: /^Custom/ }).getAttribute('aria-checked')).toBe('true');
    view.unmount();
    renderAt('#/drive', store);
    const gap = within(document.querySelector('.drive__lower')!);
    expect(gap.getByRole('button', { name: 'Following gap: custom, 1.3 s' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('a fixed distance in metres; invalid and out-of-range input explain themselves', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
    renderAt('#/acc', store);
    fireEvent.click(screen.getByRole('radio', { name: 'Distance (m)' }));
    fireEvent.change(input(), { target: { value: 'abc' } });
    expect(screen.getByText(/Enter a number between 5 and 250 m/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Use custom gap' }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(input(), { target: { value: '400' } });
    expect(screen.getByText(/Will be saved as 250 m/)).toBeTruthy();
    fireEvent.change(input(), { target: { value: '45' } });
    expect(screen.getByText('Held at every speed, including at a stop.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use custom gap' }));
    expect(saved(store).accGap).toEqual({ choice: 'custom', custom: { mode: 'distance', timeS: 1.8, distanceM: 45 } });
    // The step buttons change the saved custom gap in place.
    fireEvent.click(screen.getByRole('button', { name: 'Increase by 1 m' }));
    expect(saved(store).accGap.custom.distanceM).toBe(46);
  });

  it('blank, whitespace or non-numeric input never replaces the saved gap (Enter, blur, leaving the page)', () => {
    // Active custom distance 40 m: clearing the field used to save (and apply) the 5 m minimum (Number('') is 0).
    const active = { choice: 'custom', custom: { mode: 'distance', timeS: 1.8, distanceM: 40 } };
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, accGap: active }));
    const view = renderAt('#/acc', store);
    for (const text of ['', '   ', 'abc', '-']) {
      fireEvent.change(input(), { target: { value: text } });
      expect(input().getAttribute('aria-invalid')).toBe('true');
      fireEvent.keyDown(input(), { key: 'Enter' });
      expect(saved(store).accGap).toEqual(active);
      fireEvent.blur(input());
      expect(saved(store).accGap).toEqual(active);
      // Leaving the field shows the saved number again.
      expect(input().value).toBe('40');
    }
    // A step from an emptied field starts from the saved number, not from the minimum.
    fireEvent.change(input(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Increase by 1 m' }));
    expect(saved(store).accGap.custom.distanceM).toBe(41);
    // Navigating away with an empty field keeps the saved setting; Live Drive still follows 41 m.
    fireEvent.change(input(), { target: { value: '' } });
    view.unmount();
    renderAt('#/drive', store);
    expect(saved(store).accGap.custom.distanceM).toBe(41);
    expect(within(document.querySelector('.drive__lower')!).getByRole('button', { name: 'Following gap: custom, 41 m' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('an inactive saved custom time gap survives an emptied field, and the gap choice survives a car switch', () => {
    const inactive = { choice: 'preset-2', custom: { mode: 'time', timeS: 2.7, distanceM: 40 } };
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, accGap: inactive }));
    const view = renderAt('#/acc', store);
    fireEvent.change(input(), { target: { value: ' ' } });
    fireEvent.blur(input());
    expect(saved(store).accGap).toEqual(inactive);
    expect(input().value).toBe('2.7');
    view.unmount();
    // A different car: the same global choice and the same saved custom numbers.
    store.set(SETTINGS_KEY, JSON.stringify({ ...saved(store), activeVehicleId: SKODA }));
    renderAt('#/acc', store);
    expect(saved(store).accGap).toEqual(inactive);
    expect(choices().getByRole('radio', { name: /2 bars/ }).getAttribute('aria-checked')).toBe('true');
    expect(input().value).toBe('2.7');
  });

  it('a fresh profile: the first number typed is the one "Use custom gap" saves (focus moves to the button first)', () => {
    // Codex P2: leaving the field (blur, as a mouse press, tap or Tab does before the click) cleared the typed
    // number when no custom gap had been saved yet, and the click then saved the 1.8 s fallback.
    for (const [mode, typed, expected] of [
      ['time', '0.25', { mode: 'time', timeS: 0.25, distanceM: 40 }],
      ['time', '0', { mode: 'time', timeS: 0, distanceM: 40 }],
      ['distance', '63', { mode: 'distance', timeS: 1.8, distanceM: 63 }],
    ] as const) {
      const store = createMemoryStore();
      store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
      const view = renderAt('#/acc', store);
      if (mode === 'distance') fireEvent.click(screen.getByRole('radio', { name: 'Distance (m)' }));
      act(() => input().focus());
      fireEvent.change(input(), { target: { value: typed } });
      const use = screen.getByRole('button', { name: 'Use custom gap' });
      // The field loses focus first, and React applies that before the click (as in a browser). Leaving the field
      // already saves the number (not yet in use), so it is remembered even without the click.
      act(() => use.focus());
      expect(Number(input().value)).toBe(Number(typed));
      expect(saved(store).accGap).toEqual({ choice: 'default', custom: expected });
      fireEvent.click(use);
      expect(saved(store).accGap).toEqual({ choice: 'custom', custom: expected });
      view.unmount();
      // Through Live Drive and a reload.
      renderAt('#/drive', store);
      const label = mode === 'time' ? `${Number(typed).toFixed(typed === '0.25' ? 2 : 1)} s` : `${typed} m`;
      expect(within(document.querySelector('.drive__lower')!).getByRole('button', { name: `Following gap: custom, ${label}` }).getAttribute('aria-pressed')).toBe('true');
      cleanup();
    }
  });

  it('time gaps below 0.5 s, to the hundredth, down to 0 s: entered, used and shown as typed', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
    const view = renderAt('#/acc', store);
    fireEvent.change(input(), { target: { value: '0.25' } });
    expect(screen.getByText(/Very short: 5 m plus 0.25 s of travel/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use custom gap' }));
    expect(saved(store).accGap).toEqual({ choice: 'custom', custom: { mode: 'time', timeS: 0.25, distanceM: 40 } });
    fireEvent.change(input(), { target: { value: '-3' } });
    expect(screen.getByText(/Will be saved as 0.0 s/)).toBeTruthy();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(saved(store).accGap.custom.timeS).toBe(0);
    expect(screen.getByText(/5 m at every speed/)).toBeTruthy();
    // + steps by 0.1 s from there.
    fireEvent.click(screen.getByRole('button', { name: 'Increase by 0.1 s' }));
    expect(saved(store).accGap.custom.timeS).toBe(0.1);
    view.unmount();
    renderAt('#/drive', store);
    expect(within(document.querySelector('.drive__lower')!).getByRole('button', { name: 'Following gap: custom, 0.1 s' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('a custom 0.5 s typed and confirmed with Enter is used, saved, and the same on every car after a reload', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
    let view = renderAt('#/acc', store);
    fireEvent.change(input(), { target: { value: '0.5' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(saved(store).accGap).toEqual({ choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } });
    expect(choices().getByRole('radio', { name: /^Custom/ }).getAttribute('aria-checked')).toBe('true');
    view.unmount();
    // Next visit, on each car: the same 0.5 s in Live Drive and on the ACC page.
    for (const car of [LEXUS, SKODA, '2012-lexus-lfa-us-coupe-rwd-6amt']) {
      store.set(SETTINGS_KEY, JSON.stringify({ ...saved(store), activeVehicleId: car }));
      view = renderAt('#/drive', store);
      expect(within(document.querySelector('.drive__lower')!).getByRole('button', { name: 'Following gap: custom, 0.5 s' }).getAttribute('aria-pressed')).toBe('true');
      view.unmount();
      view = renderAt('#/acc', store);
      expect(document.querySelector('.acc__current-value')!.textContent).toBe('0.5 s');
      expect(input().value).toBe('0.5');
      view.unmount();
    }
    expect(saved(store).accGap).toEqual({ choice: 'custom', custom: { mode: 'time', timeS: 0.5, distanceM: 40 } });
  });

  it('a step or a typed number on a fresh profile is remembered even if it is not used yet', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS }));
    const view = renderAt('#/acc', store);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease by 0.1 s' }));
    expect(saved(store).accGap).toEqual({ choice: 'default', custom: { mode: 'time', timeS: 1.7, distanceM: 40 } });
    view.unmount();
    renderAt('#/acc', store);
    expect(input().value).toBe('1.7');
    expect(choices().getByRole('radio', { name: /^Custom/ }).textContent).toContain('1.7 s');
  });

  it('presets and Reset: reset returns to Default and the saved custom gap stays available', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: LEXUS, accGap: { choice: 'custom', custom: { mode: 'time', timeS: 2.7, distanceM: 40 } } }));
    renderAt('#/acc', store);
    fireEvent.click(choices().getByRole('radio', { name: /3 bars/ }));
    expect(saved(store).accGap.choice).toBe('preset-3');
    fireEvent.click(screen.getByRole('button', { name: 'Reset to Default' }));
    expect(saved(store).accGap).toEqual({ choice: 'default', custom: { mode: 'time', timeS: 2.7, distanceM: 40 } });
    fireEvent.click(choices().getByRole('radio', { name: /^Custom/ }));
    expect(saved(store).accGap.choice).toBe('custom');
  });
});
