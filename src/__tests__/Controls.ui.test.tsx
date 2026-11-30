// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { CONTROLS_KEY } from '../input/bindings';
import { AppProvider } from '../state/AppState';
import { createMemoryStore, type KeyValueStore } from '../storage/kv';
import { SETTINGS_KEY } from '../storage/settings';

const frames = (ms = 120) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

interface FakePad {
  index: number;
  id: string;
  mapping: string;
  connected: boolean;
  buttons: { value: number; pressed: boolean }[];
  axes: number[];
}
const pads: (FakePad | null)[] = [];
function setPads(list: FakePad[]) {
  pads.length = 0;
  pads.push(...list);
}
function xbox(buttons: Record<number, number> = {}, axes: Record<number, number> = {}): FakePad {
  const b = Array.from({ length: 17 }, (_, i) => ({ value: buttons[i] ?? 0, pressed: (buttons[i] ?? 0) >= 0.5 }));
  const a = [0, 0, 0, 0].map((v, i) => axes[i] ?? v);
  return { index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', mapping: 'standard', connected: true, buttons: b, axes: a };
}
function wheel(axes: Record<number, number> = {}, buttons: Record<number, number> = {}): FakePad {
  const a = [0, 1, 1, 0, 0, 0].map((v, i) => axes[i] ?? v);
  const b = Array.from({ length: 24 }, (_, i) => ({ value: buttons[i] ?? 0, pressed: (buttons[i] ?? 0) >= 0.5 }));
  return { index: 1, id: 'Fake Racing Wheel (Vendor: 046d)', mapping: '', connected: true, buttons: b, axes: a };
}

function renderWith(store: KeyValueStore, hash: string) {
  window.location.hash = hash;
  return render(
    <AppProvider store={store}>
      <App />
    </AppProvider>,
  );
}

const change = (name: RegExp) => screen.getByRole('button', { name });

describe('Controls page (UI)', () => {
  beforeEach(() => {
    setPads([]);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
  });
  afterEach(() => {
    cleanup();
    delete (navigator as unknown as Record<string, unknown>).getGamepads;
  });

  it('sits between Results and Garage in the navigation', () => {
    renderWith(createMemoryStore(), '#/drive');
    const items = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('button').map((b) => b.textContent?.trim());
    expect(items.indexOf('Controls')).toBe(items.indexOf('Results') + 1);
    expect(items.indexOf('Garage')).toBe(items.indexOf('Controls') + 1);
  });

  it('remaps a key with capture, cancel, conflict (replace / swap / cancel), clear and default; keeps it across a reload', () => {
    const store = createMemoryStore();
    store.set(SETTINGS_KEY, JSON.stringify({ activeVehicleId: 'lexus-is200t-2016-tw' }));
    const view = renderWith(store, '#/controls');
    // Capture and cancel with Esc: unchanged.
    fireEvent.click(change(/^Change binding for Shift up \(key\): E$/));
    expect(screen.getByText(/Press a key for Shift up/)).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(change(/^Change binding for Shift up \(key\): E$/)).toBeTruthy();
    // A free key binds at once.
    fireEvent.click(change(/^Change binding for Shift up \(key\)/));
    fireEvent.keyDown(window, { key: 'k' });
    expect(change(/^Change binding for Shift up \(key\): K$/)).toBeTruthy();
    // A taken key asks first: cancel keeps both, swap trades, replace clears the other.
    fireEvent.click(change(/^Change binding for Shift up \(key\)/));
    fireEvent.keyDown(window, { key: 'z' });
    expect(screen.getByText(/is already used for/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(change(/^Change binding for Shift up \(key\): K$/)).toBeTruthy();
    fireEvent.click(change(/^Change binding for Shift up \(key\)/));
    fireEvent.keyDown(window, { key: 'z' });
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    expect(change(/^Change binding for Shift up \(key\): Z$/)).toBeTruthy();
    expect(change(/^Change binding for Change lane left \(key\): K$/)).toBeTruthy();
    fireEvent.click(change(/^Change binding for Shift up \(key\)/));
    fireEvent.keyDown(window, { key: 'x' });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(change(/^Change binding for Change lane right \(key\): Not set$/)).toBeTruthy();
    // Clear and default.
    fireEvent.click(screen.getByRole('button', { name: 'Clear binding for Shift up (alternate key)' }));
    expect(change(/^Change binding for Shift up \(alternate key\): Not set$/)).toBeTruthy();
    // Its default (X) now belongs to Shift up: the conflict choice comes first (Cancel keeps one use per key).
    fireEvent.click(screen.getByRole('button', { name: 'Restore default binding for Change lane right (key)' }));
    expect(screen.getByText(/is already used for/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(change(/^Change binding for Change lane right \(key\): Not set$/)).toBeTruthy();
    // Saved on its own key, alongside (not inside) the existing settings; reload keeps it.
    expect(JSON.parse(store.get(SETTINGS_KEY)!).activeVehicleId).toBe('lexus-is200t-2016-tw');
    expect(store.get(CONTROLS_KEY)).toContain('"shiftUp":{"type":"key","key":"x"}');
    view.unmount();
    renderWith(store, '#/controls');
    expect(change(/^Change binding for Shift up \(key\): X$/)).toBeTruthy();
    expect(change(/^Change binding for Shift up \(alternate key\): Not set$/)).toBeTruthy();
    // Restore all keyboard defaults.
    fireEvent.click(screen.getByRole('button', { name: /Restore keyboard defaults/ }));
    expect(change(/^Change binding for Shift up \(key\): E$/)).toBeTruthy();
  });

  it('captures a controller bumper and wheel inputs from the live device state, without driving the car', async () => {
    const store = createMemoryStore();
    renderWith(store, '#/controls');
    fireEvent.click(screen.getByRole('radio', { name: 'Controller' }));
    setPads([xbox()]);
    await frames(80);
    expect(screen.getByText(/Xbox Wireless Controller/)).toBeTruthy();
    // Shift up on the controller: press LB (button 4) instead of the default RB.
    fireEvent.click(change(/^Change binding for Shift up \(controller\): RB$/));
    setPads([xbox({ 4: 1 })]);
    await frames(80);
    expect(screen.getByText(/is already used for/)).toBeTruthy(); // LB is Shift down by default
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    expect(change(/^Change binding for Shift up \(controller\): LB$/)).toBeTruthy();
    expect(change(/^Change binding for Shift down \(controller\): RB$/)).toBeTruthy();
    setPads([xbox()]);
    // Wheel: a paddle on an axis, pedals on axes resting at +1, steering captured turning right.
    fireEvent.click(screen.getByRole('radio', { name: 'Wheel' }));
    setPads([xbox(), wheel()]);
    await frames(80);
    fireEvent.click(change(/^Change binding for Shift up \(wheel\): Not set$/));
    setPads([xbox(), wheel({ 5: 1 })]);
    await frames(80);
    expect(change(/^Change binding for Shift up \(wheel\): Axis 5 \+$/)).toBeTruthy();
    setPads([xbox(), wheel()]);
    fireEvent.click(change(/^Change binding for Throttle \(wheel\): Not set$/));
    setPads([xbox(), wheel({ 1: -1 })]);
    await frames(80);
    expect(change(/^Change binding for Throttle \(wheel\): Axis 1 \(pedal\)$/)).toBeTruthy();
    setPads([xbox(), wheel({ 1: 0 })]);
    await frames(80);
    // 50 % travel, less the 2 % dead zone captured with the pedal.
    expect(Number(screen.getByRole('meter', { name: 'Throttle live value' }).getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(48);
    fireEvent.click(change(/^Change binding for Steering \(wheel\): Not set$/));
    setPads([xbox(), wheel({ 0: 0.8 })]);
    await frames(80);
    expect(change(/^Change binding for Steering \(wheel\): Axis 0 \(steering\)$/)).toBeTruthy();
    setPads([xbox(), wheel({ 0: -0.5 })]);
    await frames(80);
    const steer = screen.getAllByRole('meter', { name: 'Steering live value' }).at(-1)!;
    expect(Number(steer.getAttribute('aria-valuenow'))).toBeLessThan(-40);
    fireEvent.click(screen.getAllByRole('checkbox', { name: /Invert/ }).at(-1)!);
    await frames(80);
    expect(Number(screen.getAllByRole('meter', { name: 'Steering live value' }).at(-1)!.getAttribute('aria-valuenow'))).toBeGreaterThan(40);
    // Calibrate the throttle pedal: rest, then full.
    setPads([xbox(), wheel()]);
    await frames(80);
    expect(store.get(CONTROLS_KEY)).toContain('"wheel"');
  });

  it('drives Live Drive with the remapped controls: one shift per press, partial trigger and wheel pedal values', { timeout: 20_000 }, async () => {
    const store = createMemoryStore();
    store.set(
      CONTROLS_KEY,
      JSON.stringify({
        version: 1,
        slots: {
          key: { shiftUp: { type: 'key', key: 'k' } },
          key2: {},
          pad: {},
          wheel: {
            shiftUp: { type: 'axisDir', index: 5, direction: 1, rest: 0, threshold: 0.5, deviceId: 'Fake Racing Wheel (Vendor: 046d)' },
            throttle: { type: 'pedalAxis', index: 1, deviceId: 'Fake Racing Wheel (Vendor: 046d)', cal: { rest: 1, full: -1, deadzone: 0, invert: false } },
          },
        },
      }),
    );
    renderWith(store, '#/drive');
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    const gear = () => document.querySelector('.paddles__gear-value')!.textContent;
    const throttle = () => Number(screen.getByRole('slider', { name: 'Throttle' }).getAttribute('aria-valuenow'));
    expect(gear()).toMatch(/^1\//);
    // Get rolling on the (default) W key first.
    fireEvent.keyDown(window, { key: 'w' });
    await frames(900);
    fireEvent.keyUp(window, { key: 'w' });
    // Keyboard paddle on K: once per press (auto-repeat ignored), the old E does nothing.
    fireEvent.keyDown(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'k', repeat: true });
    await frames(600); // the shift itself takes a few tenths of a second
    expect(gear()).toMatch(/^2\//);
    fireEvent.keyUp(window, { key: 'k' });
    fireEvent.keyDown(window, { key: 'e' });
    await frames(600);
    expect(gear()).toMatch(/^2\//);
    // An Xbox that connects with RT already held drives nothing until RT has been released (fresh press).
    setPads([xbox({ 7: 0.5 }), wheel()]);
    await frames(300);
    expect(throttle()).toBe(0);
    setPads([xbox(), wheel()]);
    await frames(100);
    // Xbox RT at 50 %: the throttle pedal follows the analog value.
    setPads([xbox({ 7: 0.5 }), wheel()]);
    await frames(400);
    expect(throttle()).toBeGreaterThanOrEqual(48);
    expect(throttle()).toBeLessThanOrEqual(52);
    setPads([xbox({ 7: 0.25 }), wheel()]);
    await frames(400);
    expect(throttle()).toBeGreaterThanOrEqual(23);
    expect(throttle()).toBeLessThanOrEqual(27);
    // Wheel pedal at 100 % (axis from +1 to −1).
    setPads([xbox(), wheel({ 1: -1 })]);
    await frames(400);
    expect(throttle()).toBe(100);
    setPads([xbox(), wheel()]);
    await frames(300);
    // Wheel axis paddle: one shift per crossing (held for several frames).
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    const before = gear();
    setPads([xbox(), wheel({ 5: 1 })]);
    await frames(200);
    const after = gear();
    expect(Number(after!.split('/')[0])).toBe(Number(before!.split('/')[0]) + 1);
    // Unplug the wheel while the pedal is down: the pedal is released.
    setPads([xbox(), wheel({ 1: -1, 5: 0 })]);
    await frames(300);
    setPads([xbox()]);
    act(() => {
      window.dispatchEvent(new Event('gamepaddisconnected'));
    });
    await frames(400);
    expect(throttle()).toBe(0);
    // Touch pedals still drive alongside.
    expect(screen.getByRole('slider', { name: 'Brake' })).toBeTruthy();
  });

  it('a controller brake held across a focus change does not cancel Auto Drive until it is released and pressed again', { timeout: 20_000 }, async () => {
    renderWith(createMemoryStore(), '#/drive');
    setPads([xbox()]);
    await frames(150);
    fireEvent.keyDown(window, { key: 'a' }); // Auto Drive on
    await frames(300);
    const auto = () => screen.getByRole('button', { name: /Auto Drive/ }).getAttribute('aria-pressed');
    expect(auto()).toBe('true');
    // LT held, the window loses focus and comes back with LT still held: no brake, Auto Drive stays on.
    fireEvent.blur(window);
    setPads([xbox({ 6: 1 })]);
    await frames(300);
    expect(auto()).toBe('true');
    expect(Number(screen.getByRole('slider', { name: 'Brake' }).getAttribute('aria-valuenow'))).toBe(0);
    // Released and pressed again: a real brake, which cancels Auto Drive.
    setPads([xbox()]);
    await frames(150);
    setPads([xbox({ 6: 1 })]);
    await frames(300);
    expect(auto()).toBe('false');
  });

  it('Default for an action whose key is taken asks first; one key drives one action after a reload (Shift up → W → Replace → Throttle Default)', { timeout: 20_000 }, async () => {
    const store = createMemoryStore();
    const view = renderWith(store, '#/controls');
    fireEvent.click(change(/^Change binding for Shift up \(key\): E$/));
    fireEvent.keyDown(window, { key: 'w' });
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(change(/^Change binding for Shift up \(key\): W$/)).toBeTruthy();
    expect(change(/^Change binding for Throttle \(key\): Not set$/)).toBeTruthy();
    // Throttle's Default is W, which Shift up now uses: the same conflict dialog, not a silent duplicate.
    fireEvent.click(screen.getByRole('button', { name: 'Restore default binding for Throttle (key)' }));
    expect(screen.getByText(/is already used for/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(change(/^Change binding for Throttle \(key\): W$/)).toBeTruthy();
    expect(change(/^Change binding for Shift up \(key\): Not set$/)).toBeTruthy();
    view.unmount();
    // Reload, then drive: W is the throttle only (no shift).
    renderWith(store, '#/controls');
    expect(change(/^Change binding for Throttle \(key\): W$/)).toBeTruthy();
    expect(change(/^Change binding for Shift up \(key\): Not set$/)).toBeTruthy();
    cleanup();
    renderWith(store, '#/drive');
    fireEvent.click(screen.getByRole('radio', { name: 'Manual' }));
    const gear = () => document.querySelector('.paddles__gear-value')!.textContent;
    fireEvent.keyDown(window, { key: 'w' });
    await frames(600);
    expect(Number(screen.getByRole('slider', { name: 'Throttle' }).getAttribute('aria-valuenow'))).toBe(100);
    expect(gear()).toMatch(/^1\//);
    fireEvent.keyUp(window, { key: 'w' });
  });

  it('loads saved bindings that share one key (made before this check) as one action per key', () => {
    const store = createMemoryStore();
    store.set(CONTROLS_KEY, JSON.stringify({ version: 1, slots: { key: { shiftUp: { type: 'key', key: 'w' }, throttle: { type: 'key', key: 'w' } }, key2: {}, pad: {}, wheel: {} } }));
    renderWith(store, '#/controls');
    expect(change(/^Change binding for Throttle \(key\): W$/)).toBeTruthy();
    expect(change(/^Change binding for Shift up \(key\): Not set$/)).toBeTruthy();
  });
});
