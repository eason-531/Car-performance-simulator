// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AppProvider } from '../state/AppState';
import { createMemoryStore } from '../storage/kv';

describe('Dyno pull (UI)', () => {
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  beforeEach(() => {
    window.location.hash = '#/dyno';
    now = 0;
    queue = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      queue.push(cb);
      return queue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  const frames = (count: number, ms = 50) => {
    for (let i = 0; i < count; i++) {
      now += ms;
      const run = queue.splice(0);
      act(() => run.forEach((cb) => cb(now)));
    }
  };

  it('shows live readings during the pull, then reveals the full dyno sheet', () => {
    render(
      <AppProvider store={createMemoryStore()}>
        <App />
      </AppProvider>,
    );
    // Before any pull the sheet is there (the same printout).
    expect(screen.getByRole('heading', { name: 'Dyno sheet' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dyno pull' }));
    frames(20);
    // Mid-pull: the live display, no printout yet.
    expect(screen.getByRole('button', { name: 'Pulling…' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Dyno sheet/ })).toBeNull();
    expect(screen.getAllByText(/^Pulling · [\d,]+ rpm$/).length).toBe(2);
    frames(60);
    // Done: the printout is revealed, with every figure.
    expect(screen.getByRole('button', { name: 'Dyno pull' })).toBeTruthy();
    const sheet = screen.getByRole('heading', { name: 'Dyno sheet · pull complete' }).closest('section, div.panel, .panel') as HTMLElement;
    const table = within(sheet ?? document.body).getByRole('table');
    for (const row of ['Peak power', 'Peak torque', 'Peak power (wheel)', 'Power band (≥ 90 % of peak)', 'Mean power in the band', 'Torque plateau (≥ 95 % of peak)', 'Peak boost', 'Power-to-weight', 'Sweep']) {
      expect(within(table).getByRole('rowheader', { name: row })).toBeTruthy();
    }
    expect(within(table).getByText('245 PS (180 kW) @ 5,800 rpm')).toBeTruthy();
    expect(within(table).getByText('281 PS (206 kW) @ 5,700 rpm')).toBeTruthy();
  });
});
