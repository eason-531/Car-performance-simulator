// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const frames = (ms = 120) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

describe('Neutral in Live Drive (UI)', () => {
  beforeEach(() => {
    window.location.hash = '#/drive';
  });
  afterEach(cleanup);

  it('N selects neutral (button or G), shows N, refuses paddles and Auto Drive, and returns to drive', async () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: 'lexus-is200t-2016-tw' }));
    render(
      <AppProvider store={store}>
        <App />
      </AppProvider>,
    );
    const n = screen.getByRole('button', { name: 'Neutral' });
    expect(n.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(n);
    await frames();
    expect(screen.getByRole('button', { name: 'Neutral on: select drive' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText('Gear: neutral')).toBeTruthy();
    expect(screen.getByText('Neutral')).toBeTruthy();
    // Paddles and Auto Drive need a drive position.
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByText('In neutral: select drive (N) first')).toBeTruthy();
    // G toggles back to drive (the engine is at idle, nothing pressed).
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyUp(window, { key: 'g' });
    await frames();
    expect(screen.getByRole('button', { name: 'Neutral' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByLabelText('Gear: neutral')).toBeNull();
    // Choosing Manual from N also leaves it.
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyUp(window, { key: 'g' });
    await frames();
    expect(screen.getByLabelText('Gear: neutral')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    await frames();
    expect(screen.queryByLabelText('Gear: neutral')).toBeNull();
  });

  it('the neutral key is listed on the Controls page with its defaults', () => {
    window.location.hash = '#/controls';
    render(
      <AppProvider store={createMemoryStore()}>
        <App />
      </AppProvider>,
    );
    expect(screen.getByRole('button', { name: 'Change binding for Neutral (N) on / off (key): G' })).toBeTruthy();
  });
});
