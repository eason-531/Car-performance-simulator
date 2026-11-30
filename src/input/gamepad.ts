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

/**
 * The device a binding reads: its own Gamepad.id, or (no id: the standard defaults and standard-pad captures)
 * the first controller with the standard layout. A device without the standard layout (most wheels) is never
 * driven by the standard defaults: its button numbers mean something else, so it acts only through bindings
 * mapped to it on the Controls page.
 */
export function padFor(b: PadBinding, pads: readonly PadSnapshot[]): PadSnapshot | undefined {
  if (b.deviceId) return pads.find((p) => p.id === b.deviceId);
  return pads.find((p) => p.mapping === 'standard');
}

/** Identity of a connected device for arming (the same Gamepad.id in another slot counts as a new connection). */
const deviceKey = (p: PadSnapshot | undefined) => (p ? `${p.index}|${p.id}` : null);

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
  /** The device the binding was read from last time (a different one must be released first). */
  device: string | null;
}

/** A pedal reads 0 until its control has been seen at (or within this of) rest since it was disarmed. */
const PEDAL_REST = 0.05;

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
 * key auto-repeat). Pedals are analog (0…1) from triggers and calibrated axes,
 * full from keys and buttons.
 *
 * Fresh press rule: after focus is lost, the page is hidden or shown again, or
 * a device (re)connects, anything still held stays neutral — digital actions
 * and pedals alike — until that control has gone back to rest and is pressed
 * again. A held key is only taken back by a real keydown (key auto-repeat of a
 * key held across the change does not count). Arming is per device: other
 * connected devices carry on across a disconnect.
 */
export class InputRouter {
  private keysDown = new Set<string>();
  private edges = new Map<string, Edge>();
  private pedalEdges = new Map<string, Edge>();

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
    // Auto-repeat of a key that is not known to be down: it was held across a release (focus, hide) or its
    // press was missed. It stays neutral until a real press.
    if (repeat && fresh) return [];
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

  /** Focus lost, page hidden or shown, or a binding captured: forget held keys; every held device input must be released before it acts again. */
  release(): void {
    this.keysDown.clear();
    for (const e of this.edges.values()) e.armed = false;
    for (const e of this.pedalEdges.values()) e.armed = false;
  }

  poll(pads: readonly PadSnapshot[]): PollResult {
    const b = this.bindings();
    const pressed: DigitalAction[] = [];
    for (const action of DIGITAL) {
      for (const slot of PAD_SLOTS) {
        const bind = bindingOf(b, slot, action) as PadBinding | null;
        const k = `${slot}|${action}`;
        let edge = this.edges.get(k);
        if (!edge) {
          edge = { on: true, armed: false, device: null };
          this.edges.set(k, edge);
        }
        const pad = bind && bind.type !== 'steerAxis' ? padFor(bind, pads) : undefined;
        // A binding now read from a different device (connected, reconnected, or another standard pad):
        // whatever that device holds must be released first.
        const dev = deviceKey(pad);
        if (dev !== edge.device) {
          edge.device = dev;
          edge.armed = false;
          edge.on = true;
        }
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
        const k = `${slot}|${action}`;
        let edge = this.pedalEdges.get(k);
        if (!edge) {
          edge = { on: false, armed: false, device: null };
          this.pedalEdges.set(k, edge);
        }
        const dev = deviceKey(pad);
        if (dev !== edge.device) {
          edge.device = dev;
          edge.armed = false;
        }
        if (!bind || !pad) continue;
        const raw = pedalValue(bind, pad);
        // Held when this device appeared or across a focus change: neutral until it has been back at rest.
        if (raw <= PEDAL_REST) edge.armed = true;
        const v = edge.armed ? raw : 0;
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
