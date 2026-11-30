// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const PRIUS = '2023-toyota-prius-limited-awd-us-liftback-awd-ecvt';
const CIVIC = '2022-honda-civic-sport-touring-1-5t-us-hatch-fwd-cvt';

function renderWith(activeVehicleId: string, shiftMode: 'auto' | 'manual') {
  const store = createMemoryStore();
  store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId, shiftMode }));
  const view = render(
    <AppProvider store={store}>
      <App />
    </AppProvider>,
  );
  return { store, view };
}

const frames = (ms = 120) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('Stock Prius continuous e-CVT in Live Drive (UI)', () => {
  beforeEach(() => {
    window.location.hash = '#/drive';
  });
  afterEach(cleanup);

  it('offers no Manual mode, paddles or shift lights, even with Manual saved from another car', async () => {
    const { store } = renderWith(PRIUS, 'manual');
    expect(screen.queryByRole('radiogroup', { name: 'Gear-shift mode' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Shift (up|down)$/ })).toBeNull();
    expect(screen.getByText('Continuous e-CVT')).toBeTruthy();
    // The power-split assumption is labelled where the ratio is shown.
    const note = screen.getByText('Power split ≈ CVT model');
    expect(note.getAttribute('title')).toMatch(/approximated by the simulator's continuous CVT model/);
    expect(screen.getByLabelText(/^CVT ratio \d\.\d\d to 1$/)).toBeTruthy();
    // The tachometer shows the selector position, not a simulated step number.
    expect(document.querySelector('.readout__gear')?.textContent).toBe('D');
    expect(document.querySelector('.readout__mode')?.textContent).toBe('e-CVT');
    // Keyboard / controller shift and mode actions are refused with a message; the saved mode is untouched.
    await frames();
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByText('Continuous e-CVT: no gears to select')).toBeTruthy();
    fireEvent.keyUp(window, { key: 'e' });
    expect(JSON.parse(store.get(SETTINGS_KEY)!).shiftMode).toBe('manual');
  });

  it('keeps the stepped-CVT controls on a car with simulated steps (Civic)', () => {
    renderWith(CIVIC, 'auto');
    expect(screen.getByRole('radiogroup', { name: 'Gear-shift mode' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Shift up' })).toBeTruthy();
    expect(screen.queryByText('Continuous e-CVT')).toBeNull();
  });
});
