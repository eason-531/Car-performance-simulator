import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../storage/kv';
import {
  CONTROLS_KEY,
  DEFAULT_BINDINGS,
  assign,
  bindingOf,
  emptyBindings,
  findConflict,
  loadBindings,
  persistBindings,
  restoreDefaults,
  withBinding,
  type ControlBindings,
  type PadBinding,
} from '../bindings';
import { InputRouter, pedalFromAxis, steerFromAxis, type PadSnapshot } from '../gamepad';

const cloneDefaults = (): ControlBindings => JSON.parse(JSON.stringify(DEFAULT_BINDINGS)) as ControlBindings;

const XBOX_ID = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const WHEEL_ID = 'Fake Racing Wheel (Vendor: 046d Product: c262)';

function xbox(over: Partial<{ buttons: Record<number, number>; axes: Record<number, number> }> = {}): PadSnapshot {
  const buttons = Array(17).fill(0);
  const axes = [0, 0, 0, 0];
  for (const [i, v] of Object.entries(over.buttons ?? {})) buttons[Number(i)] = v;
  for (const [i, v] of Object.entries(over.axes ?? {})) axes[Number(i)] = v;
  return { index: 0, id: XBOX_ID, mapping: 'standard', buttons, axes };
}

/** A wheel with a non-standard layout: steering axis 0, pedals on axes 1 (throttle) and 2 (brake) resting at +1, paddles as axis 5 ±1 and buttons 4/5. */
function wheel(over: Partial<{ buttons: Record<number, number>; axes: Record<number, number> }> = {}): PadSnapshot {
  const buttons = Array(24).fill(0);
  const axes = [0, 1, 1, 0, 0, 0];
  for (const [i, v] of Object.entries(over.buttons ?? {})) buttons[Number(i)] = v;
  for (const [i, v] of Object.entries(over.axes ?? {})) axes[Number(i)] = v;
  return { index: 1, id: WHEEL_ID, mapping: '', buttons, axes };
}

function router(b: ControlBindings = emptyBindings()) {
  let current = b;
  const r = new InputRouter(() => current);
  return { r, set: (n: ControlBindings) => (current = n) };
}

describe('bindings', () => {
  it('migrates the original Live Drive keys as defaults (letters and arrows)', () => {
    const b = emptyBindings();
    const keys = (a: Parameters<typeof bindingOf>[2]) => [bindingOf(b, 'key', a), bindingOf(b, 'key2', a)].map((x) => (x?.type === 'key' ? x.key : null));
    expect(keys('throttle')).toEqual(['w', 'arrowup']);
    expect(keys('brake')).toEqual(['s', 'arrowdown']);
    expect(keys('shiftUp')).toEqual(['e', 'arrowright']);
    expect(keys('shiftDown')).toEqual(['q', 'arrowleft']);
    expect(keys('laneLeft')).toEqual(['z', null]);
    expect(keys('laneRight')).toEqual(['x', null]);
    expect(keys('autoDrive')).toEqual(['a', null]);
    expect(keys('cruiseSet')).toEqual(['c', null]);
    expect(keys('cruiseUp')).toEqual(['=', '+']);
    expect(keys('boost')).toEqual(['n', null]);
  });

  it('finds conflicts across both key slots and resolves them by replace or swap', () => {
    const b = emptyBindings();
    const k = { type: 'key' as const, key: 'z' };
    expect(findConflict(b, 'key', 'shiftUp', k)).toEqual({ slot: 'key', action: 'laneLeft' });
    const replaced = assign(b, 'key', 'shiftUp', k, 'replace');
    expect(bindingOf(replaced, 'key', 'shiftUp')).toEqual(k);
    expect(bindingOf(replaced, 'key', 'laneLeft')).toBeNull();
    const swapped = assign(b, 'key', 'shiftUp', k, 'swap');
    expect(bindingOf(swapped, 'key', 'laneLeft')).toEqual({ type: 'key', key: 'e' });
    // The alternate slot is checked too.
    expect(findConflict(b, 'key', 'reset', { type: 'key', key: 'arrowup' })).toEqual({ slot: 'key2', action: 'throttle' });
    // Opposite directions of one axis do not clash; the same direction does.
    const up: PadBinding = { type: 'axisDir', index: 5, direction: 1, threshold: 0.5, deviceId: WHEEL_ID };
    const w = withBinding(b, 'wheel', 'shiftUp', up);
    expect(findConflict(w, 'wheel', 'shiftDown', { ...up, direction: -1 })).toBeNull();
    expect(findConflict(w, 'wheel', 'shiftDown', up)).toEqual({ slot: 'wheel', action: 'shiftUp' });
  });

  it('persists, reloads, clears and restores defaults; tolerates missing or corrupt storage', () => {
    const kv = createMemoryStore();
    expect(loadBindings(kv)).toEqual(emptyBindings());
    let b = withBinding(emptyBindings(), 'key', 'shiftUp', { type: 'key', key: 'k' });
    b = withBinding(b, 'key2', 'shiftUp', null);
    b = withBinding(b, 'wheel', 'throttle', { type: 'pedalAxis', index: 1, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0.02, invert: false } });
    persistBindings(kv, b);
    const back = loadBindings(kv);
    expect(back).toEqual(b);
    expect(bindingOf(back, 'key2', 'shiftUp')).toBeNull();
    expect(bindingOf(restoreDefaults(back, ['key', 'key2']), 'key', 'shiftUp')).toEqual(DEFAULT_BINDINGS.key.shiftUp);
    kv.set(CONTROLS_KEY, '{nope');
    expect(loadBindings(kv)).toEqual(emptyBindings());
    kv.set(CONTROLS_KEY, JSON.stringify({ version: 1, slots: { key: { shiftUp: { type: 'key' }, bogus: { type: 'key', key: 'p' } } } }));
    expect(loadBindings(kv)).toEqual(emptyBindings());
  });
});

describe('calibration', () => {
  it('maps pedal axes from rest to full with a dead zone and inversion', () => {
    const cal = { rest: 1, full: -1, deadzone: 0, invert: false };
    expect(pedalFromAxis(1, cal)).toBe(0);
    expect(pedalFromAxis(0.5, cal)).toBeCloseTo(0.25, 9);
    expect(pedalFromAxis(0, cal)).toBeCloseTo(0.5, 9);
    expect(pedalFromAxis(-1, cal)).toBe(1);
    expect(pedalFromAxis(0.96, { ...cal, deadzone: 0.05 })).toBe(0);
    expect(pedalFromAxis(-1, { ...cal, invert: true })).toBe(0);
  });

  it('maps a steering axis to a signed value with center, dead zone and inversion', () => {
    const cal = { center: 0.02, left: -1, right: 1, deadzone: 0.05, invert: false };
    expect(steerFromAxis(0.02, cal)).toBe(0);
    expect(steerFromAxis(0.05, cal)).toBe(0); // inside the dead zone
    expect(steerFromAxis(1, cal)).toBeCloseTo(1, 9);
    expect(steerFromAxis(-1, cal)).toBeCloseTo(-1, 9);
    expect(steerFromAxis(0.51, cal)).toBeGreaterThan(0.45);
    expect(steerFromAxis(-0.49, cal)).toBeLessThan(-0.45);
    expect(steerFromAxis(1, { ...cal, invert: true })).toBeCloseTo(-1, 9);
    // An axis captured turning right towards −1 still reads +1 to the right.
    expect(steerFromAxis(-1, { center: 0, left: 1, right: -1, deadzone: 0, invert: false })).toBeCloseTo(1, 9);
  });
});

describe('InputRouter', () => {
  it('keyboard: a rebound paddle key shifts exactly once per press; pedal keys are full while held', () => {
    const { r } = router(withBinding(emptyBindings(), 'key', 'shiftUp', { type: 'key', key: 'k' }));
    expect(r.keyDown('k', false)).toEqual(['shiftUp']);
    expect(r.keyDown('k', true)).toEqual([]); // auto-repeat while held
    expect(r.keyDown('k', false)).toEqual([]); // a second keydown without keyup (another tab's key state)
    r.keyUp('k');
    expect(r.keyDown('k', false)).toEqual(['shiftUp']);
    expect(r.keyDown('e', false)).toBeNull(); // the old key no longer does anything
    expect(r.keyDown('arrowright', false)).toEqual(['shiftUp']); // the alternate key still does
    expect(r.keyDown('w', false)).toEqual([]);
    expect(r.keyPedals()).toEqual({ throttle: 1, brake: 0 });
    r.release();
    expect(r.keyPedals()).toEqual({ throttle: 0, brake: 0 });
    // The cruise speed keys repeat while held.
    expect(r.keyDown('=', false)).toEqual(['cruiseUp']);
    expect(r.keyDown('=', true)).toEqual(['cruiseUp']);
  });

  it('Xbox: bumpers shift once per press, triggers give partial pedal values, nothing fires for a control held at connect', () => {
    const { r } = router();
    // RB held when the controller first appears: no shift until it is released and pressed again.
    expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual([]);
    expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual([]);
    expect(r.poll([xbox()]).pressed).toEqual([]);
    expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual(['shiftUp']);
    for (let i = 0; i < 30; i++) expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual([]);
    expect(r.poll([xbox({ buttons: { 5: 0.4 } })]).pressed).toEqual([]); // still above the release threshold: no chatter
    r.poll([xbox()]);
    expect(r.poll([xbox({ buttons: { 4: 1 } })]).pressed).toEqual(['shiftDown']);
    for (const v of [0.25, 0.5, 1]) {
      const p = r.poll([xbox({ buttons: { 7: v, 6: v / 2 } })]);
      expect(p.throttle).toBeCloseTo(v, 9);
      expect(p.brake).toBeCloseTo(v / 2, 9);
    }
    // Disconnect: pedals let go; reconnect with RB held: no phantom shift.
    expect(r.poll([])).toMatchObject({ throttle: 0, brake: 0, pressed: [] });
    expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual([]);
    expect(r.poll([xbox()]).pressed).toEqual([]);
    expect(r.poll([xbox({ buttons: { 5: 1 } })]).pressed).toEqual(['shiftUp']);
    // Steering on the left stick, signed.
    expect(r.poll([xbox({ axes: { 0: 0.6 } })]).steer).toBeGreaterThan(0.5);
    expect(r.poll([xbox({ axes: { 0: -0.6 } })]).steer).toBeLessThan(-0.5);
    expect(r.poll([xbox({ axes: { 0: 0.03 } })]).steer).toBe(0);
  });

  it('wheel: an axis paddle fires once per threshold crossing and ignores drift; calibrated pedals give partial values', () => {
    let b = emptyBindings();
    b = withBinding(b, 'wheel', 'shiftUp', { type: 'axisDir', index: 5, direction: 1, rest: 0, threshold: 0.5, deviceId: WHEEL_ID });
    b = withBinding(b, 'wheel', 'shiftDown', { type: 'button', index: 4, deviceId: WHEEL_ID });
    b = withBinding(b, 'wheel', 'throttle', { type: 'pedalAxis', index: 1, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0, invert: false } });
    b = withBinding(b, 'wheel', 'brake', { type: 'pedalAxis', index: 2, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0, invert: false } });
    b = withBinding(b, 'wheel', 'steer', { type: 'steerAxis', index: 0, deviceId: WHEEL_ID, cal: { center: 0, left: -1, right: 1, deadzone: 0.02, invert: false } });
    const { r } = router(b);
    const both = (w: PadSnapshot) => [xbox(), w];
    r.poll(both(wheel()));
    // Drift near center never fires.
    for (const v of [0.05, 0.2, 0.35, 0.45, 0.2, 0.49]) expect(r.poll(both(wheel({ axes: { 5: v } }))).pressed).toEqual([]);
    expect(r.poll(both(wheel({ axes: { 5: 0.9 } }))).pressed).toEqual(['shiftUp']);
    // Held, wobbling above the release level: once only.
    for (const v of [1, 0.8, 0.95, 0.4, 1]) expect(r.poll(both(wheel({ axes: { 5: v } }))).pressed).toEqual([]);
    r.poll(both(wheel({ axes: { 5: 0.1 } })));
    expect(r.poll(both(wheel({ axes: { 5: 1 } }))).pressed).toEqual(['shiftUp']);
    expect(r.poll(both(wheel({ buttons: { 4: 1 } }))).pressed).toEqual(['shiftDown']);
    // Pedals at about 25 %, 50 % and 100 %.
    for (const [raw, want] of [
      [0.5, 0.25],
      [0, 0.5],
      [-1, 1],
    ] as const) {
      const p = r.poll(both(wheel({ axes: { 1: raw, 2: 1 } })));
      expect(p.throttle).toBeCloseTo(want, 9);
      expect(p.brake).toBe(0);
    }
    // The wheel's steering wins over the controller's stick.
    expect(r.poll([xbox({ axes: { 0: -1 } }), wheel({ axes: { 0: 0.5 } })]).steer).toBeGreaterThan(0.45);
    // Focus lost while a paddle is held: no shift on return until it is released.
    r.poll(both(wheel({ axes: { 5: 1 } })));
    r.release();
    expect(r.poll(both(wheel({ axes: { 5: 1 } }))).pressed).toEqual([]);
    r.poll(both(wheel()));
    expect(r.poll(both(wheel({ axes: { 5: 1 } }))).pressed).toEqual(['shiftUp']);
  });

  it('fresh press: keyboard auto-repeat across a focus change does not bring a held pedal back', () => {
    const { r } = router();
    r.keyDown('w', false);
    expect(r.keyPedals().throttle).toBe(1);
    r.release(); // blur or hide while W is still held
    expect(r.keyPedals().throttle).toBe(0);
    for (let i = 0; i < 5; i++) expect(r.keyDown('w', true)).toEqual([]); // the OS keeps repeating the held key
    expect(r.keyPedals().throttle).toBe(0);
    r.keyUp('w');
    r.keyDown('w', false); // a real press
    expect(r.keyPedals().throttle).toBe(1);
    // Brake the same way: held across the change, neutral until pressed again.
    r.keyDown('s', false);
    r.release();
    r.keyDown('s', true);
    expect(r.keyPedals().brake).toBe(0);
    r.keyDown('s', false);
    expect(r.keyPedals().brake).toBe(1);
  });

  it('fresh press: triggers and partial axes held at connect or across a focus change read 0 until released and pressed', () => {
    const { r } = router(DEFAULT_BINDINGS);
    // RT fully held, LT half held when the controller appears.
    for (let i = 0; i < 4; i++) expect(r.poll([xbox({ buttons: { 7: 1, 6: 0.5 } })])).toMatchObject({ throttle: 0, brake: 0 });
    // Back within the rest band (≤ 5 %): released, so armed; the light touch itself passes through.
    expect(r.poll([xbox({ buttons: { 7: 0.03, 6: 0 } })]).throttle).toBeCloseTo(0.03, 9);
    for (const v of [0.25, 0.5, 1]) expect(r.poll([xbox({ buttons: { 7: v } })]).throttle).toBeCloseTo(v, 9);
    // Focus lost with RT at 60 %: neutral on return until it has been back at rest.
    r.poll([xbox({ buttons: { 7: 0.6 } })]);
    r.release();
    expect(r.poll([xbox({ buttons: { 7: 0.6 } })]).throttle).toBe(0);
    expect(r.poll([xbox({ buttons: { 7: 0.4 } })]).throttle).toBe(0);
    r.poll([xbox()]);
    expect(r.poll([xbox({ buttons: { 7: 0.4 } })]).throttle).toBeCloseTo(0.4, 9);
    // A wheel pedal axis (resting at +1) pressed half-way when the wheel appears.
    let b = emptyBindings();
    b = withBinding(b, 'wheel', 'throttle', { type: 'pedalAxis', index: 1, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0, invert: false } });
    const w = router(b).r;
    expect(w.poll([wheel({ axes: { 1: 0 } })]).throttle).toBe(0);
    w.poll([wheel()]);
    expect(w.poll([wheel({ axes: { 1: 0 } })]).throttle).toBeCloseTo(0.5, 9);
  });

  it('a disconnect leaves the other connected device alone; the returning one needs a fresh press', () => {
    let b = cloneDefaults();
    b = withBinding(b, 'wheel', 'throttle', { type: 'pedalAxis', index: 1, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0, invert: false } });
    b = withBinding(b, 'wheel', 'shiftUp', { type: 'button', index: 4, deviceId: WHEEL_ID });
    const { r } = router(b);
    r.poll([xbox(), wheel()]);
    expect(r.poll([xbox(), wheel({ axes: { 1: 0 } })]).throttle).toBeCloseTo(0.5, 9);
    // The Xbox drops out while the wheel pedal stays at 50 %: the wheel keeps driving.
    expect(r.poll([wheel({ axes: { 1: 0 } })]).throttle).toBeCloseTo(0.5, 9);
    // It comes back with RT and RB held: no extra throttle, no phantom shift, until released and pressed.
    expect(r.poll([xbox({ buttons: { 7: 1, 5: 1 } }), wheel({ axes: { 1: 0 } })])).toMatchObject({ throttle: 0.5, pressed: [] });
    r.poll([xbox(), wheel({ axes: { 1: 0 } })]);
    expect(r.poll([xbox({ buttons: { 7: 1, 5: 1 } }), wheel({ axes: { 1: 0 } })])).toMatchObject({ throttle: 1, pressed: ['shiftUp'] });
    // The wheel's own paddle still shifts after the Xbox went away and came back.
    r.poll([xbox(), wheel()]);
    expect(r.poll([xbox(), wheel({ buttons: { 4: 1 } })]).pressed).toEqual(['shiftUp']);
  });

  it('standard defaults act only on standard-layout controllers: an unmapped wheel drives nothing', () => {
    const { r } = router(DEFAULT_BINDINGS);
    // Wheel only, not mapped: its buttons 6 and 7 (brake/throttle on a standard pad) and 4/5 do nothing.
    r.poll([wheel()]);
    for (let i = 0; i < 3; i++) {
      expect(r.poll([wheel({ buttons: { 6: 1, 7: 1, 5: 1, 4: 1 } })])).toMatchObject({ throttle: 0, brake: 0, pressed: [] });
      r.poll([wheel()]);
    }
    // Standard controller alone: the defaults work.
    r.poll([xbox()]);
    expect(r.poll([xbox({ buttons: { 7: 0.5, 5: 1 } })])).toMatchObject({ throttle: 0.5, pressed: ['shiftUp'] });
    // Both connected, wheel mapped to itself: each drives through its own bindings.
    let b = cloneDefaults();
    b = withBinding(b, 'wheel', 'brake', { type: 'pedalAxis', index: 2, deviceId: WHEEL_ID, cal: { rest: 1, full: -1, deadzone: 0, invert: false } });
    const both = router(b).r;
    both.poll([wheel(), xbox()]);
    const p = both.poll([wheel({ axes: { 2: -1 }, buttons: { 7: 1 } }), xbox({ buttons: { 7: 0.25 } })]);
    expect(p.brake).toBe(1); // the wheel's mapped pedal
    expect(p.throttle).toBeCloseTo(0.25, 9); // the Xbox trigger; the wheel's button 7 is not a default throttle
  });
});
