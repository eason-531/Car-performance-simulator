import type { KeyValueStore } from '../storage/kv';
import { ACTIONS, type ActionId } from './actions';

/**
 * Where a binding lives. The keyboard has a primary and an alternate key per
 * action (the original Drive keys: letters and arrows); a controller (e.g. an
 * Xbox pad) and a wheel each have one binding per action.
 */
export type Slot = 'key' | 'key2' | 'pad' | 'wheel';
export const SLOTS: readonly Slot[] = ['key', 'key2', 'pad', 'wheel'];
export type Device = 'keyboard' | 'pad' | 'wheel';
export const deviceOf = (slot: Slot): Device => (slot === 'pad' ? 'pad' : slot === 'wheel' ? 'wheel' : 'keyboard');

/** A key, by KeyboardEvent.key in lower case ('w', 'arrowup', '='). */
export interface KeyBinding {
  type: 'key';
  key: string;
}

/** Pedal axis: `rest` maps to 0 % and `full` to 100 % (wheels often rest at +1 and press towards −1). */
export interface PedalCalibration {
  rest: number;
  full: number;
  /** Fraction of travel ignored at the rest end. */
  deadzone: number;
  invert: boolean;
}

/** Steering axis: `left` → −1, `center` → 0, `right` → +1. */
export interface SteerCalibration {
  center: number;
  left: number;
  right: number;
  /** Fraction of each half ignored around the center. */
  deadzone: number;
  invert: boolean;
}

/** Gamepad API inputs. `deviceId` is Gamepad.id; without it the binding follows any standard-layout controller. */
export type PadBinding =
  | { type: 'button'; index: number; deviceId?: string }
  /** A press on one side of an axis (paddles exposed as axes, stick directions): fires on crossing `threshold` away from `rest`. */
  | { type: 'axisDir'; index: number; direction: 1 | -1; threshold: number; rest?: number; deviceId?: string }
  | { type: 'pedalAxis'; index: number; cal: PedalCalibration; deviceId?: string }
  | { type: 'steerAxis'; index: number; cal: SteerCalibration; deviceId?: string };

export type Binding = KeyBinding | PadBinding;
export type SlotBindings = Partial<Record<ActionId, Binding | null>>;
export type ControlBindings = Record<Slot, SlotBindings>;

export const CONTROLS_KEY = 'cps:v1:controls';
const VERSION = 1;

const key = (k: string): KeyBinding => ({ type: 'key', key: k });
const button = (index: number): PadBinding => ({ type: 'button', index });

/**
 * Defaults. The keyboard keeps the original Live Drive keys (G for neutral); the controller
 * follows the standard Gamepad layout (Xbox: RT/LT pedals, RB/LB shifts,
 * left stick steering, D-pad lanes and cruise speed, right stick press for neutral). A wheel has no default:
 * layouts differ by model, so it is mapped once on the Controls page.
 */
export const DEFAULT_BINDINGS: ControlBindings = {
  key: {
    throttle: key('w'),
    brake: key('s'),
    steer: null,
    shiftUp: key('e'),
    shiftDown: key('q'),
    shiftMode: key('m'),
    neutral: key('g'),
    laneLeft: key('z'),
    laneRight: key('x'),
    autoDrive: key('a'),
    cruiseSet: key('c'),
    cruiseResume: key('v'),
    cruiseCancel: key('b'),
    cruiseUp: key('='),
    cruiseDown: key('-'),
    boost: key('n'),
    reset: key('r'),
  },
  key2: {
    throttle: key('arrowup'),
    brake: key('arrowdown'),
    shiftUp: key('arrowright'),
    shiftDown: key('arrowleft'),
    cruiseUp: key('+'),
    cruiseDown: key('_'),
  },
  pad: {
    throttle: button(7),
    brake: button(6),
    steer: { type: 'steerAxis', index: 0, cal: { center: 0, left: -1, right: 1, deadzone: 0.08, invert: false } },
    shiftUp: button(5),
    shiftDown: button(4),
    shiftMode: button(9),
    neutral: button(11),
    laneLeft: button(14),
    laneRight: button(15),
    autoDrive: button(3),
    cruiseSet: button(2),
    cruiseResume: button(0),
    cruiseCancel: button(1),
    cruiseUp: button(12),
    cruiseDown: button(13),
    boost: button(10),
    reset: button(8),
  },
  wheel: {},
};

export function defaultBinding(slot: Slot, action: ActionId): Binding | null {
  return DEFAULT_BINDINGS[slot][action] ?? null;
}

export function cloneBindings(b: ControlBindings): ControlBindings {
  return JSON.parse(JSON.stringify(b)) as ControlBindings;
}

/** The binding in effect (an explicit null means cleared). */
export function bindingOf(b: ControlBindings, slot: Slot, action: ActionId): Binding | null {
  const v = b[slot][action];
  return v === undefined ? defaultBinding(slot, action) : v;
}

/** Standard-layout names (Xbox labels) for buttons and axes. */
const STANDARD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick', 'Right stick', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Xbox'];
const STANDARD_AXES = ['Left stick X', 'Left stick Y', 'Right stick X', 'Right stick Y'];
const KEY_NAMES: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', ' ': 'Space', escape: 'Esc', enter: 'Enter', tab: 'Tab', shift: 'Shift', control: 'Ctrl', alt: 'Alt' };

export function describeBinding(b: Binding | null, slot: Slot): string {
  if (!b) return 'Not set';
  if (b.type === 'key') return KEY_NAMES[b.key] ?? (b.key.length === 1 ? b.key.toUpperCase() : b.key[0].toUpperCase() + b.key.slice(1));
  const std = slot === 'pad' && !b.deviceId;
  if (b.type === 'button') return std ? `${STANDARD_BUTTONS[b.index] ?? `Button ${b.index}`}` : `Button ${b.index}`;
  const axis = std ? (STANDARD_AXES[b.index] ?? `Axis ${b.index}`) : `Axis ${b.index}`;
  if (b.type === 'axisDir') return `${axis} ${b.direction > 0 ? '+' : '−'}`;
  if (b.type === 'pedalAxis') return `${axis} (pedal)`;
  return `${axis} (steering)`;
}

/** Same physical input on the same device. */
export function sameInput(a: Binding, b: Binding): boolean {
  if (a.type === 'key' || b.type === 'key') return a.type === 'key' && b.type === 'key' && a.key === b.key;
  if ((a.deviceId ?? '') !== (b.deviceId ?? '')) return false;
  if (a.type === 'button' || b.type === 'button') return a.type === 'button' && b.type === 'button' && a.index === b.index;
  if (a.index !== b.index) return false;
  // Two half-axis presses on opposite sides of one axis do not clash.
  return !(a.type === 'axisDir' && b.type === 'axisDir' && a.direction !== b.direction);
}

/** Another action on the same device that already uses this input. Keyboard slots are checked together. */
export function findConflict(b: ControlBindings, slot: Slot, action: ActionId, candidate: Binding): { slot: Slot; action: ActionId } | null {
  const slots: Slot[] = deviceOf(slot) === 'keyboard' ? ['key', 'key2'] : [slot];
  for (const s of slots) {
    for (const a of ACTIONS) {
      if (s === slot && a.id === action) continue;
      const other = bindingOf(b, s, a.id);
      if (other && sameInput(other, candidate)) return { slot: s, action: a.id };
    }
  }
  return null;
}

export function withBinding(b: ControlBindings, slot: Slot, action: ActionId, binding: Binding | null): ControlBindings {
  const next = cloneBindings(b);
  next[slot][action] = binding;
  return next;
}

/** Bind, resolving a conflict by removing the other use ('replace') or giving it this action's old input ('swap'). */
export function assign(b: ControlBindings, slot: Slot, action: ActionId, binding: Binding, resolve: 'replace' | 'swap'): ControlBindings {
  const conflict = findConflict(b, slot, action, binding);
  let next = withBinding(b, slot, action, binding);
  if (conflict) next = withBinding(next, conflict.slot, conflict.action, resolve === 'swap' ? bindingOf(b, slot, action) : null);
  return next;
}

export function restoreDefaults(b: ControlBindings, slots: readonly Slot[]): ControlBindings {
  const next = cloneBindings(b);
  for (const s of slots) next[s] = {};
  return next;
}

function validBinding(v: unknown): v is Binding | null {
  if (v === null) return true;
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  if (o.type === 'key') return typeof o.key === 'string' && o.key.length > 0;
  if (typeof o.index !== 'number' || !Number.isInteger(o.index) || o.index < 0) return false;
  if (o.deviceId !== undefined && typeof o.deviceId !== 'string') return false;
  if (o.type === 'button') return true;
  if (o.type === 'axisDir') return (o.direction === 1 || o.direction === -1) && typeof o.threshold === 'number';
  const cal = o.cal as Record<string, unknown> | undefined;
  if (!cal || typeof cal.deadzone !== 'number' || typeof cal.invert !== 'boolean') return false;
  if (o.type === 'pedalAxis') return typeof cal.rest === 'number' && typeof cal.full === 'number' && cal.rest !== cal.full;
  if (o.type === 'steerAxis') return typeof cal.center === 'number' && typeof cal.left === 'number' && typeof cal.right === 'number';
  return false;
}

/** Version of the stored bindings record (`{ version, slots }`). */
export const CONTROLS_VERSION = VERSION;

/**
 * Bindings from a stored or imported `{ version, slots }` record: unknown actions and malformed entries are
 * dropped, missing ones use the defaults, and a record of another version is ignored (defaults).
 */
export function parseBindings(raw: unknown): ControlBindings {
  const out: ControlBindings = { key: {}, key2: {}, pad: {}, wheel: {} };
  if (!raw || typeof raw !== 'object') return out;
  const parsed = raw as { version?: number; slots?: Record<string, Record<string, unknown>> };
  if (parsed.version !== VERSION || !parsed.slots || typeof parsed.slots !== 'object') return out;
  for (const s of SLOTS) {
    const src = parsed.slots[s];
    if (!src || typeof src !== 'object') continue;
    for (const a of ACTIONS) if (a.id in src && validBinding(src[a.id])) out[s][a.id] = src[a.id] as Binding | null;
  }
  return withoutDuplicates(out);
}

/** Saved bindings (unknown actions and malformed entries are dropped; missing ones use the defaults). */
export function loadBindings(kv: KeyValueStore): ControlBindings {
  try {
    const raw = kv.get(CONTROLS_KEY);
    return parseBindings(raw ? (JSON.parse(raw) as unknown) : null);
  } catch {
    /* corrupt storage: defaults */
    return emptyBindings();
  }
}

/** The stored form of a set of bindings. */
export function bindingsRecord(b: ControlBindings): { version: number; slots: ControlBindings } {
  return { version: VERSION, slots: b };
}

/** How many actions differ from the defaults, per device. */
export function changedBindings(b: ControlBindings): Record<Device, number> {
  const out: Record<Device, number> = { keyboard: 0, pad: 0, wheel: 0 };
  for (const slot of SLOTS) {
    for (const a of ACTIONS) {
      if (b[slot][a.id] === undefined) continue;
      if (JSON.stringify(bindingOf(b, slot, a.id)) !== JSON.stringify(defaultBinding(slot, a.id))) out[deviceOf(slot)]++;
    }
  }
  return out;
}

/**
 * One input, one action: saved data from before conflicts were checked everywhere (a per-action Default
 * could duplicate a binding) keeps the input on its first action in list order and clears the later uses.
 */
export function withoutDuplicates(b: ControlBindings): ControlBindings {
  let next = b;
  for (const slot of SLOTS) {
    for (const a of ACTIONS) {
      const mine = bindingOf(next, slot, a.id);
      if (!mine) continue;
      const other = findConflict(next, slot, a.id, mine);
      if (!other) continue;
      // Clear whichever of the two comes later in the action list (key before key2 for the same action).
      const order = (sl: Slot, id: ActionId) => ACTIONS.findIndex((x) => x.id === id) * 4 + SLOTS.indexOf(sl);
      next = order(other.slot, other.action) > order(slot, a.id) ? withBinding(next, other.slot, other.action, null) : withBinding(next, slot, a.id, null);
    }
  }
  return next;
}

export function persistBindings(kv: KeyValueStore, b: ControlBindings): boolean {
  return kv.set(CONTROLS_KEY, JSON.stringify(bindingsRecord(b)));
}

export function emptyBindings(): ControlBindings {
  return { key: {}, key2: {}, pad: {}, wheel: {} };
}
