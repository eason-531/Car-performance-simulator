import { ACTIONS, REPEATING, type ActionId, type DigitalAction } from './actions';
import { bindingOf, type Binding, type ControlBindings, type PadBinding, type PedalCalibration, type Slot, type SteerCalibration } from './bindings';

/** A frozen reading of one connected Gamepad API device. */
export interface PadSnapshot {
  index: number;
  id: string;
  mapping: string;
  buttons: number[];
  axes: number[];
}

/** Connected gamepads as plain data (a browser without the Gamepad API has none). */
export function readPads(nav: Navigator | undefined = typeof navigator !== 'undefined' ? navigator : undefined): PadSnapshot[] {
  let list: readonly (Gamepad | null)[];
  try {
    list = nav?.getGamepads?.() ?? [];
  } catch {
    list = [];
  }
  const out: PadSnapshot[] = [];
  for (const g of list) {
    if (!g || g.connected === false) continue;
    out.push({
      index: g.index,
      id: g.id,
      mapping: g.mapping,
      buttons: Array.from(g.buttons, (b) => (typeof b.value === 'number' && b.value > 0 ? b.value : b.pressed ? 1 : 0)),
      axes: Array.from(g.axes, (a) => (Number.isFinite(a) ? a : 0)),
    });
  }
  return out;
}

/** The device a binding reads: its own Gamepad.id, or (no id) the first standard-layout controller, else the first one. */
export function padFor(b: PadBinding, pads: readonly PadSnapshot[]): PadSnapshot | undefined {
  if (b.deviceId) return pads.find((p) => p.id === b.deviceId);
  return pads.find((p) => p.mapping === 'standard') ?? pads[0];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function pedalFromAxis(raw: number, cal: PedalCalibration): number {
  let t = clamp01((raw - cal.rest) / (cal.full - cal.rest));
  if (cal.invert) t = 1 - t;
  return t <= cal.deadzone ? 0 : clamp01((t - cal.deadzone) / (1 - cal.deadzone));
}

export function steerFromAxis(raw: number, cal: SteerCalibration): number {
  const span = raw >= cal.center ? cal.right - cal.center : cal.center - cal.left;
  let v = span === 0 ? 0 : (raw - cal.center) / Math.abs(span);
  // A calibration with right below center (an inverted axis) still maps "right" to +1.
  if (cal.right < cal.center) v = -v;
  v = Math.max(-1, Math.min(1, v));
  const m = Math.abs(v);
  v = m <= cal.deadzone ? 0 : Math.sign(v) * ((m - cal.deadzone) / (1 - cal.deadzone));
  return cal.invert ? -v : v;
}

/** Pedal value 0…1 from a pad binding (a button's analog value, or a calibrated axis). */
export function pedalValue(b: PadBinding, pad: PadSnapshot): number {
  if (b.type === 'button') return clamp01(pad.buttons[b.index] ?? 0);
  if (b.type === 'pedalAxis') return pedalFromAxis(pad.axes[b.index] ?? b.cal.rest, b.cal);
  if (b.type === 'axisDir') return axisTravel(b, pad) >= b.threshold ? 1 : 0;
  return 0;
}

function axisTravel(b: Extract<PadBinding, { type: 'axisDir' }>, pad: PadSnapshot): number {
  return ((pad.axes[b.index] ?? b.rest ?? 0) - (b.rest ?? 0)) * b.direction;
}

/** Press state with hysteresis: on at the threshold, off below 60 % of it (no chatter from axis drift). */
export function pressLevel(b: PadBinding, pad: PadSnapshot, wasOn: boolean): boolean {
  if (b.type === 'button') {
    const v = pad.buttons[b.index] ?? 0;
    return wasOn ? v > 0.3 : v >= 0.5;
  }
  if (b.type === 'axisDir') {
    const d = axisTravel(b, pad);
    return wasOn ? d > b.threshold * 0.6 : d >= b.threshold;
  }
  if (b.type === 'pedalAxis') {
    const v = pedalFromAxis(pad.axes[b.index] ?? b.cal.rest, b.cal);
    return wasOn ? v > 0.3 : v >= 0.5;
  }
  return false;
}

interface Edge {
  on: boolean;
  /** False until the input has been seen released (after connecting, focus changes or a capture). */
  armed: boolean;
}

export interface PollResult {
  /** Actions pressed in this poll (each fires once per press). */
  pressed: DigitalAction[];
  throttle: number;
  brake: number;
  /** Signed steering −1…1, or null with no steering bound to a connected device. */
  steer: number | null;
}

const PAD_SLOTS: readonly Slot[] = ['pad', 'wheel'];
const KEY_SLOTS: readonly Slot[] = ['key', 'key2'];
const DIGITAL = ACTIONS.filter((a) => a.kind === 'press').map((a) => a.id as DigitalAction);

/**
 * Turns keys and gamepad readings into named actions. Presses fire once on a
 * fresh press (a held input never repeats, except the cruise speed keys with
 * key auto-repeat); an input held when its device connects, or across a
 * focus change, must be released before it can fire. Pedals are analog
 * (0…1) from triggers and calibrated axes, full from keys and buttons.
 */
export class InputRouter {
  private keysDown = new Set<string>();
  private edges = new Map<string, Edge>();
  private seen = new Map<number, string>();

  constructor(private bindings: () => ControlBindings) {}

  private keyActions(key: string): ActionId[] {
    const b = this.bindings();
    const out: ActionId[] = [];
    for (const a of ACTIONS) {
      for (const s of KEY_SLOTS) {
        const k = bindingOf(b, s, a.id);
        if (k?.type === 'key' && k.key === key) {
          out.push(a.id);
          break;
        }
      }
    }
    return out;
  }

  /** A key went down: the presses it fires (pedal keys are read with `keyPedals`). Null when the key is not bound. */
  keyDown(key: string, repeat: boolean): DigitalAction[] | null {
    const actions = this.keyActions(key);
    if (actions.length === 0) return null;
    const fresh = !this.keysDown.has(key);
    this.keysDown.add(key);
    return actions.filter((a): a is DigitalAction => a !== 'throttle' && a !== 'brake' && a !== 'steer' && ((fresh && !repeat) || REPEATING.has(a)));
  }

  keyUp(key: string): boolean {
    const had = this.keysDown.delete(key);
    return had && this.keyActions(key).length > 0;
  }

  /** Pedals held on the keyboard (full while held). */
  keyPedals(): { throttle: number; brake: number } {
    const b = this.bindings();
    const held = (action: ActionId) => KEY_SLOTS.some((s) => {
      const k = bindingOf(b, s, action);
      return k?.type === 'key' && this.keysDown.has(k.key);
    });
    return { throttle: held('throttle') ? 1 : 0, brake: held('brake') ? 1 : 0 };
  }

  /** Focus lost, page hidden or a binding captured: forget held keys; every held device input must be released before it acts again. */
  release(): void {
    this.keysDown.clear();
    for (const e of this.edges.values()) e.armed = false;
  }

  poll(pads: readonly PadSnapshot[]): PollResult {
    const b = this.bindings();
    // A device that (re)connected: anything it holds now must be released before it fires.
    const now = new Map(pads.map((p) => [p.index, p.id]));
    let changed = now.size !== this.seen.size;
    for (const [i, id] of now) if (this.seen.get(i) !== id) changed = true;
    if (changed) {
      for (const e of this.edges.values()) {
        e.armed = false;
        e.on = true;
      }
      this.seen = now;
    }
    const pressed: DigitalAction[] = [];
    for (const action of DIGITAL) {
      for (const slot of PAD_SLOTS) {
        const bind = bindingOf(b, slot, action) as PadBinding | null;
        const k = `${slot}|${action}`;
        let edge = this.edges.get(k);
        if (!edge) {
          edge = { on: true, armed: false };
          this.edges.set(k, edge);
        }
        const pad = bind && bind.type !== 'steerAxis' ? padFor(bind, pads) : undefined;
        const on = !!(bind && pad && pressLevel(bind, pad, edge.on));
        if (on && !edge.on && edge.armed) pressed.push(action);
        if (!on) edge.armed = true;
        edge.on = on;
      }
    }
    let throttle = 0;
    let brake = 0;
    let steerPad: number | null = null;
    let steerWheel: number | null = null;
    for (const slot of PAD_SLOTS) {
      for (const action of ['throttle', 'brake'] as const) {
        const bind = bindingOf(b, slot, action) as PadBinding | null;
        const pad = bind ? padFor(bind, pads) : undefined;
        if (!bind || !pad) continue;
        const v = pedalValue(bind, pad);
        if (action === 'throttle') throttle = Math.max(throttle, v);
        else brake = Math.max(brake, v);
      }
      const sb = bindingOf(b, slot, 'steer') as PadBinding | null;
      const sp = sb?.type === 'steerAxis' ? padFor(sb, pads) : undefined;
      if (sb?.type === 'steerAxis' && sp) {
        const v = steerFromAxis(sp.axes[sb.index] ?? sb.cal.center, sb.cal);
        if (slot === 'wheel') steerWheel = v;
        else steerPad = v;
      }
    }
    return { pressed, throttle, brake, steer: steerWheel ?? steerPad };
  }
}

export function isPadBinding(b: Binding | null): b is PadBinding {
  return !!b && b.type !== 'key';
}
