import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ProfilePanel } from '../components/ProfilePanel';
import { Button, Segmented } from '../components/ui';
import { ACTIONS, ACTION_GROUPS, actionDef, type ActionDef, type ActionId } from '../input/actions';
import {
  assign,
  bindingOf,
  defaultBinding,
  describeBinding,
  findConflict,
  restoreDefaults,
  withBinding,
  type Binding,
  type PadBinding,
  type Slot,
} from '../input/bindings';
import { padFor, pedalValue, readPads, steerFromAxis, type PadSnapshot } from '../input/gamepad';
import { useApp } from '../state/AppState';

type DeviceTab = 'keyboard' | 'pad' | 'wheel';
/** The device tabs, plus the profile (everything remembered on this device, with backup and restore). */
type Tab = DeviceTab | 'profile';
const TAB_SLOTS: Record<DeviceTab, Slot[]> = { keyboard: ['key', 'key2'], pad: ['pad'], wheel: ['wheel'] };
const SLOT_LABEL: Record<Slot, string> = { key: 'Key', key2: 'Alternate key', pad: 'Controller', wheel: 'Wheel' };
/** Keys that are never captured (they navigate or cancel). */
const UNBINDABLE = new Set(['escape', 'tab', 'shift', 'control', 'alt', 'meta', 'capslock', 'contextmenu']);

/** Connected gamepads, re-read every animation frame while mounted (state updates at most ~20 times a second). */
function usePads(): PadSnapshot[] {
  const [pads, setPads] = useState<PadSnapshot[]>(() => readPads());
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 50) return;
      last = t;
      const next = readPads();
      setPads((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    raf = requestAnimationFrame(tick);
    const refresh = () => setPads(readPads());
    window.addEventListener('gamepadconnected', refresh);
    window.addEventListener('gamepaddisconnected', refresh);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('gamepadconnected', refresh);
      window.removeEventListener('gamepaddisconnected', refresh);
    };
  }, []);
  return pads;
}

interface Capture {
  slot: Slot;
  action: ActionId;
  /** Device readings when capture started: an input counts once it moves away from these. */
  baseline: PadSnapshot[];
}

interface Pending {
  slot: Slot;
  action: ActionId;
  binding: Binding;
  conflict: { slot: Slot; action: ActionId };
}

/** The first input that moved since `baseline`, turned into a binding for this kind of action. */
export function captureFromPads(def: ActionDef, slot: Slot, baseline: readonly PadSnapshot[], pads: readonly PadSnapshot[]): PadBinding | null {
  for (const pad of pads) {
    const base = baseline.find((b) => b.index === pad.index && b.id === pad.id);
    if (!base) continue;
    // Controllers with the standard layout follow any such controller; wheels and other layouts stay with the device.
    const deviceId = slot === 'wheel' || pad.mapping !== 'standard' ? pad.id : undefined;
    if (def.kind !== 'steer') {
      for (let i = 0; i < pad.buttons.length; i++) {
        if (pad.buttons[i] >= 0.5 && (base.buttons[i] ?? 0) < 0.5) return { type: 'button', index: i, ...(deviceId ? { deviceId } : {}) };
      }
    }
    for (let i = 0; i < pad.axes.length; i++) {
      const rest = base.axes[i] ?? 0;
      const moved = pad.axes[i] - rest;
      if (Math.abs(moved) < 0.5) continue;
      const dir = (moved > 0 ? 1 : -1) as 1 | -1;
      const end = dir > 0 ? 1 : -1;
      const id = deviceId ? { deviceId } : {};
      if (def.kind === 'pedal') return { type: 'pedalAxis', index: i, cal: { rest, full: end, deadzone: 0.02, invert: false }, ...id };
      if (def.kind === 'steer') return { type: 'steerAxis', index: i, cal: { center: rest, left: -end, right: end, deadzone: 0.05, invert: false }, ...id };
      return { type: 'axisDir', index: i, direction: dir, rest, threshold: Math.round(0.5 * Math.abs(end - rest) * 100) / 100, ...id };
    }
  }
  return null;
}

function liveValue(b: Binding | null, pads: readonly PadSnapshot[]): number | null {
  if (!b || b.type === 'key') return null;
  const pad = padFor(b, pads);
  if (!pad) return null;
  if (b.type === 'steerAxis') return steerFromAxis(pad.axes[b.index] ?? b.cal.center, b.cal);
  return pedalValue(b, pad);
}

export function ControlsView() {
  const app = useApp();
  const bindings = app.controls;
  const [tab, setTab] = useState<Tab>(() => (typeof window !== 'undefined' && window.location.hash.includes('controls/profile') ? 'profile' : 'keyboard'));
  const [capture, setCapture] = useState<Capture | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [calibrating, setCalibrating] = useState<{ slot: Slot; action: ActionId; step: number; values: number[] } | null>(null);
  const pads = usePads();
  const slots = tab === 'profile' ? [] : TAB_SLOTS[tab];
  const statusRef = useRef<HTMLDivElement>(null);

  const commit = useCallback(
    (slot: Slot, action: ActionId, binding: Binding) => {
      const conflict = findConflict(bindings, slot, action, binding);
      if (conflict) setPending({ slot, action, binding, conflict });
      else app.setControls(withBinding(bindings, slot, action, binding));
      setCapture(null);
    },
    [bindings, app],
  );

  // Keyboard capture: the next key (Esc cancels). Captured in the capture phase so nothing else reacts to it.
  useEffect(() => {
    if (!capture) return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'escape') {
        e.preventDefault();
        e.stopPropagation();
        setCapture(null);
        return;
      }
      if (capture.slot !== 'key' && capture.slot !== 'key2') return;
      if (UNBINDABLE.has(k)) return;
      e.preventDefault();
      e.stopPropagation();
      commit(capture.slot, capture.action, { type: 'key', key: k });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capture, commit]);

  // Controller / wheel capture: the first button pressed or axis moved away from where it was, read fresh each frame.
  useEffect(() => {
    if (!capture || capture.slot === 'key' || capture.slot === 'key2') return;
    let raf = 0;
    const look = () => {
      const got = captureFromPads(actionDef(capture.action), capture.slot, capture.baseline, readPads());
      if (got) commit(capture.slot, capture.action, got);
      else raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [capture, commit]);

  useEffect(() => {
    if (capture || pending) statusRef.current?.focus();
  }, [capture, pending]);

  const startCapture = (slot: Slot, action: ActionId) => {
    setPending(null);
    setCalibrating(null);
    setCapture({ slot, action, baseline: readPads() });
  };

  const resolve = (how: 'replace' | 'swap' | 'cancel') => {
    if (pending && how !== 'cancel') app.setControls(assign(bindings, pending.slot, pending.action, pending.binding, how));
    setPending(null);
  };

  const updatePad = (slot: Slot, action: ActionId, patch: (b: PadBinding) => PadBinding) => {
    const b = bindingOf(bindings, slot, action);
    if (b && b.type !== 'key') app.setControls(withBinding(bindings, slot, action, patch(b)));
  };

  const calibrationSteps = (b: PadBinding): string[] =>
    b.type === 'pedalAxis'
      ? ['Let go of the pedal or trigger completely, then choose Next.', 'Press it all the way, then choose Done.']
      : ['Center the wheel or stick, then choose Next.', 'Turn fully LEFT, then choose Next.', 'Turn fully RIGHT, then choose Done.'];

  const calibrateNext = () => {
    if (!calibrating) return;
    const b = bindingOf(bindings, calibrating.slot, calibrating.action);
    if (!b || (b.type !== 'pedalAxis' && b.type !== 'steerAxis')) return setCalibrating(null);
    const pad = padFor(b, pads);
    if (!pad) return;
    const values = [...calibrating.values, pad.axes[b.index] ?? 0];
    const total = b.type === 'pedalAxis' ? 2 : 3;
    if (values.length < total) return setCalibrating({ ...calibrating, step: values.length, values });
    if (b.type === 'pedalAxis' && Math.abs(values[1] - values[0]) > 0.1) updatePad(calibrating.slot, calibrating.action, () => ({ ...b, cal: { ...b.cal, rest: values[0], full: values[1] } }));
    if (b.type === 'steerAxis' && Math.abs(values[2] - values[1]) > 0.2) updatePad(calibrating.slot, calibrating.action, () => ({ ...b, cal: { ...b.cal, center: values[0], left: values[1], right: values[2] } }));
    setCalibrating(null);
  };

  const captureDef = capture ? actionDef(capture.action) : null;
  const captureText = !capture
    ? null
    : capture.slot === 'key' || capture.slot === 'key2'
      ? `Press a key for ${captureDef!.label} (Esc cancels).`
      : captureDef!.kind === 'steer'
        ? `Turn the wheel or stick to the RIGHT for ${captureDef!.label} (Esc cancels).`
        : captureDef!.kind === 'pedal'
          ? `Press the trigger, pedal or button for ${captureDef!.label} (Esc cancels).`
          : `Press a button, paddle or move an axis for ${captureDef!.label} (Esc cancels).`;

  return (
    <div className="view controls">
      <div className="view__bar">
        <Segmented<Tab>
          ariaLabel="Device"
          value={tab}
          onChange={(t) => {
            setTab(t);
            setCapture(null);
            setPending(null);
            setCalibrating(null);
          }}
          options={[
            { value: 'keyboard', label: 'Keyboard' },
            { value: 'pad', label: 'Controller' },
            { value: 'wheel', label: 'Wheel' },
            { value: 'profile', label: 'Profile' },
          ]}
        />
        {tab !== 'profile' && (
          <div className="view__bar-actions">
            <Button icon="reset" onClick={() => app.setControls(restoreDefaults(bindings, slots))}>
              Restore {tab === 'keyboard' ? 'keyboard' : tab === 'pad' ? 'controller' : 'wheel'} defaults
            </Button>
          </div>
        )}
      </div>
      {tab === 'profile' ? (
        <ProfilePanel />
      ) : (
        <>

      <div className="controls__status" ref={statusRef} tabIndex={-1} role="status" aria-live="polite">
        {captureText && (
          <div className="controls__capture">
            <span>{captureText}</span>
            <Button variant="ghost" onClick={() => setCapture(null)}>
              Cancel
            </Button>
          </div>
        )}
        {pending && (
          <div className="controls__conflict">
            <span>
              {describeBinding(pending.binding, pending.slot)} is already used for <strong>{actionDef(pending.conflict.action).label}</strong>
              {pending.conflict.slot !== pending.slot ? ` (${SLOT_LABEL[pending.conflict.slot].toLowerCase()})` : ''}.
            </span>
            <Button variant="primary" onClick={() => resolve('replace')}>
              Replace
            </Button>
            <Button onClick={() => resolve('swap')}>Swap</Button>
            <Button variant="ghost" onClick={() => resolve('cancel')}>
              Cancel
            </Button>
          </div>
        )}
      </div>

      {tab !== 'keyboard' && <DevicePanel pads={pads} tab={tab} />}

      <div className="controls__table panel">
        {ACTION_GROUPS.map((group) => {
          const rows = ACTIONS.filter((a) => a.group === group);
          return (
            <section key={group} className="controls__group" aria-label={group}>
              <h3 className="controls__group-title">{group}</h3>
              {rows.map((a) => (
                <div key={a.id} className="controls__row">
                  <div className="controls__label">
                    <span>{a.label}</span>
                    {a.hint && <small>{a.hint}</small>}
                  </div>
                  {slots.map((slot) => {
                    if (a.kind === 'steer' && (slot === 'key' || slot === 'key2'))
                      return (
                        <div key={slot} className="controls__cell controls__cell--na">
                          Controller or wheel only
                        </div>
                      );
                    const b = bindingOf(bindings, slot, a.id);
                    const def = defaultBinding(slot, a.id);
                    const capturing = capture?.slot === slot && capture.action === a.id;
                    const live = liveValue(b, pads);
                    const name = `${a.label} (${SLOT_LABEL[slot].toLowerCase()})`;
                    return (
                      <div key={slot} className="controls__cell">
                        <button
                          type="button"
                          className={`controls__binding ${capturing ? 'is-capturing' : ''} ${b ? '' : 'is-empty'}`}
                          onClick={() => startCapture(slot, a.id)}
                          aria-label={`Change binding for ${name}: ${describeBinding(b, slot)}`}
                          title="Change binding"
                        >
                          {capturing ? 'Waiting…' : describeBinding(b, slot)}
                        </button>
                        <Button variant="ghost" onClick={() => app.setControls(withBinding(bindings, slot, a.id, null))} disabled={!b} ariaLabel={`Clear binding for ${name}`}>
                          Clear
                        </Button>
                        <Button
                          variant="ghost"
                          // A default another action now uses goes through the same conflict choice as a capture.
                          onClick={() => (def ? commit(slot, a.id, def) : app.setControls(withBinding(bindings, slot, a.id, null)))}
                          disabled={JSON.stringify(b) === JSON.stringify(def)}
                          ariaLabel={`Restore default binding for ${name}`}
                        >
                          Default
                        </Button>
                        {live !== null && <LiveMeter value={live} signed={a.kind === 'steer'} label={`${a.label} live value`} />}
                        {b && b.type !== 'key' && (a.kind === 'pedal' || a.kind === 'steer') && b.type !== 'button' && b.type !== 'axisDir' && (
                          <div className="controls__cal">
                            <label>
                              Dead zone {Math.round(b.cal.deadzone * 100)} %
                              <input
                                type="range"
                                min={0}
                                max={30}
                                value={Math.round(b.cal.deadzone * 100)}
                                onChange={(e) => updatePad(slot, a.id, (x) => (x.type === 'pedalAxis' || x.type === 'steerAxis' ? ({ ...x, cal: { ...x.cal, deadzone: Number(e.target.value) / 100 } } as PadBinding) : x))}
                                aria-label={`Dead zone for ${name}`}
                              />
                            </label>
                            <label>
                              <input
                                type="checkbox"
                                checked={b.cal.invert}
                                onChange={(e) => updatePad(slot, a.id, (x) => (x.type === 'pedalAxis' || x.type === 'steerAxis' ? ({ ...x, cal: { ...x.cal, invert: e.target.checked } } as PadBinding) : x))}
                              />
                              Invert
                            </label>
                            {calibrating?.slot === slot && calibrating.action === a.id ? (
                              <span className="controls__calsteps">
                                {calibrationSteps(b)[calibrating.step]}
                                <Button onClick={calibrateNext}>{calibrating.step === calibrationSteps(b).length - 1 ? 'Done' : 'Next'}</Button>
                                <Button variant="ghost" onClick={() => setCalibrating(null)}>
                                  Cancel
                                </Button>
                              </span>
                            ) : (
                              <Button onClick={() => setCalibrating({ slot, action: a.id, step: 0, values: [] })} ariaLabel={`Calibrate ${name}`}>
                                Calibrate
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <p className="controls__note">
        Bindings are saved on this device with the rest of your profile (Profile tab: backup and restore). Presses act once each (cruise speed keys repeat
        while held); a control held while its device connects or while the app regains focus has to be released first. Touch pedals and on-screen paddles
        always work alongside.
      </p>
        </>
      )}
    </div>
  );
}

function LiveMeter({ value, signed, label }: { value: number; signed: boolean; label: string }) {
  const pct = Math.round(value * 100);
  return (
    <span className={`controls__meter ${signed ? 'is-signed' : ''}`} role="meter" aria-label={label} aria-valuemin={signed ? -100 : 0} aria-valuemax={100} aria-valuenow={pct}>
      <span className="controls__meter-bar">
        <span className="controls__meter-fill" style={signed ? { left: `${50 + Math.min(0, pct) / 2}%`, width: `${Math.abs(pct) / 2}%` } : { width: `${pct}%` }} />
      </span>
      <span className="controls__meter-value">{signed && pct > 0 ? '+' : ''}{pct}{signed ? '' : ' %'}</span>
    </span>
  );
}

function DevicePanel({ pads, tab }: { pads: readonly PadSnapshot[]; tab: DeviceTab }) {
  return (
    <div className="controls__devices panel" aria-label="Connected devices">
      {pads.length === 0 ? (
        <p className="controls__empty">
          No {tab === 'wheel' ? 'wheel' : 'controller'} detected. Connect it and press any button: browsers only report a gamepad after it has been used on
          this page.
        </p>
      ) : (
        pads.map((p) => (
          <div key={`${p.index}:${p.id}`} className="controls__device">
            <div className="controls__device-name">
              <strong>{p.id}</strong>
              <small>
                #{p.index} · {p.mapping === 'standard' ? 'standard layout' : 'non-standard layout'} · {p.buttons.length} buttons · {p.axes.length} axes
              </small>
            </div>
            <div className="controls__axes">
              {p.axes.map((v, i) => (
                <span key={i} className="controls__axis" title={`Axis ${i}`}>
                  <span className="controls__axis-label">A{i}</span>
                  <span className="controls__meter-bar">
                    <span className="controls__meter-fill" style={{ left: `${50 + Math.min(0, v) * 50}%`, width: `${Math.abs(v) * 50}%` }} />
                  </span>
                  <span className="controls__axis-value">{v.toFixed(2)}</span>
                </span>
              ))}
            </div>
            <div className="controls__buttons">
              {p.buttons.map((v, i) => (
                <Fragment key={i}>
                  <span className={`controls__button ${v >= 0.5 ? 'is-on' : v > 0 ? 'is-partial' : ''}`} title={`Button ${i}: ${v.toFixed(2)}`}>
                    {i}
                    {v > 0 && v < 1 ? <small>{Math.round(v * 100)}</small> : null}
                  </span>
                </Fragment>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}
