// @vitest-environment jsdom
/**
 * Live Drive's gearbox settings (Normal / Sport, Auto / Manual) in the running hook (Codex P3
 * drive_mode_applies_before_logical_input_time): a saved setting is in effect from the first step, a change with
 * nothing owed applies at once, a new car keeps it, and a change made while the simulation is still catching up
 * waits for its logical time instead of applying to the owed steps from before it.
 *
 * The wall clock, animation frames and timers are the test's: `frame()` is one animation frame at `now`.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriveMode } from '../../physics/gearbox';
import type { ShiftMode } from '../../physics/types';
import { lexus, sim, skoda } from '../../test-helpers';
import { useDriveSimulation } from '../useDriveSimulation';

const lexusV = sim(lexus);
const skodaV = sim(skoda);
type Props = { vehicle: typeof lexusV; shift: ShiftMode; mode: DriveMode };

let now = 0;
let queue = new Map<number, FrameRequestCallback>();
let nextId = 0;
function frame(dt = 16) {
  now += dt;
  const cbs = [...queue.values()];
  queue = new Map();
  act(() => {
    for (const cb of cbs) cb(now);
  });
}
function frames(ms: number) {
  for (let t = 0; t < ms; t += 16) frame(16);
}

beforeEach(() => {
  now = 1000;
  queue = new Map();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    queue.set(++nextId, cb);
    return nextId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    queue.delete(id);
  });
  // Continuations fall back to (fake) timers.
  vi.stubGlobal('MessageChannel', undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mount(initial: Props) {
  return renderHook((p: Props) => useDriveSimulation(p.vehicle, p.shift, false, undefined, undefined, p.mode), { initialProps: initial });
}

describe('Live Drive gearbox settings in the running session', () => {
  it('the saved mode is in effect from the first step; a change with nothing owed applies at once; a new car keeps it', () => {
    const { result, rerender } = mount({ vehicle: lexusV, shift: 'auto', mode: 'sport' });
    expect(result.current.snapshot.driveMode).toBe('sport');
    expect(result.current.snapshot.timeS).toBe(0);
    frames(200);
    expect(result.current.snapshot.timeS).toBeGreaterThan(0.15);
    expect(result.current.snapshot.driveMode).toBe('sport');

    rerender({ vehicle: lexusV, shift: 'auto', mode: 'normal' });
    expect(result.current.snapshot.driveMode).toBe('normal');
    rerender({ vehicle: lexusV, shift: 'manual', mode: 'normal' });
    expect(result.current.snapshot.shiftMode).toBe('manual');

    rerender({ vehicle: skodaV, shift: 'manual', mode: 'normal' });
    frame();
    expect(result.current.snapshot.vehicleId).toBe(skodaV.id);
    expect(result.current.snapshot.driveMode).toBe('normal');
    expect(result.current.snapshot.shiftMode).toBe('manual');
    rerender({ vehicle: lexusV, shift: 'auto', mode: 'sport' });
    frame();
    expect(result.current.snapshot.vehicleId).toBe(lexusV.id);
    expect(result.current.snapshot.driveMode).toBe('sport');
    expect(result.current.snapshot.shiftMode).toBe('auto');
  });

  it('a change made while the simulation is catching up waits for its logical time', () => {
    const { result, rerender } = mount({ vehicle: lexusV, shift: 'auto', mode: 'normal' });
    act(() => result.current.setPedal('key', 'throttle', 0.3));
    frames(3000);
    // Hidden for two minutes: no frames, no timers; the simulation owes 120 s.
    now += 120_000;
    rerender({ vehicle: lexusV, shift: 'manual', mode: 'sport' });
    // Another command while the backlog is pending refreshes the snapshot without running the owed steps.
    act(() => {
      result.current.setTraffic('off');
    });
    const behind = result.current.snapshot;
    expect(behind.timeS).toBeLessThan(4);
    // The owed steps are from before the change: they still run in Normal and Auto.
    expect(behind.driveMode).toBe('normal');
    expect(behind.shiftMode).toBe('auto');

    frame(0);
    const caughtUp = result.current.snapshot;
    expect(caughtUp.timeS).toBeGreaterThan(120);
    expect(caughtUp.driveMode).toBe('sport');
    expect(caughtUp.shiftMode).toBe('manual');
  });
});
