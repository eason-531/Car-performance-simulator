import { useMemo, useState } from 'react';
import {
  CUSTOM_DISTANCE_RANGE_M,
  CUSTOM_DISTANCE_STEP_M,
  CUSTOM_TIME_RANGE_S,
  CUSTOM_TIME_STEP_S,
  DEFAULT_CUSTOM,
  GAP_PRESETS,
  STANDSTILL_GAP_M,
  customPolicy,
  fmtGapS,
  normaliseDistance,
  normaliseTime,
  policyText,
  resolveGap,
  targetGapM,
  type CustomGap,
  type CustomGapMode,
  type GapChoice,
  type GapPolicy,
} from '../assist/accGap';
import { defaultGapFor, factoryAcc } from '../assist/factoryAcc';
import { GapBars } from '../components/GapSelector';
import { Icon } from '../components/Icon';
import { Badge, Button, Panel, Segmented } from '../components/ui';
import { PLAYABLE } from '../data/catalog';
import { kmhToMs } from '../physics/units';
import { useApp } from '../state/AppState';

const PREVIEW_KMH = [0, 50, 100, 130] as const;

/** Target distance of a policy at a few speeds. */
function Preview({ policy }: { policy: GapPolicy }) {
  return (
    <div className="acc__preview" aria-label="Target distance by speed">
      {PREVIEW_KMH.map((kmh) => (
        <div key={kmh} className="acc__preview-cell">
          <span className="acc__preview-speed">{kmh === 0 ? 'At a stop' : `${kmh} km/h`}</span>
          <span className="acc__preview-value">{Math.round(targetGapM(policy, kmhToMs(kmh)))} m</span>
        </div>
      ))}
    </div>
  );
}

/**
 * ACC settings: the global following gap used by Auto Drive's lead following
 * on every playable car (Default, four presets or the driver's own number).
 */
export function AccView() {
  const app = useApp();
  const spec = app.activeVehicle;
  const settings = app.settings.accGap;
  const def = useMemo(() => defaultGapFor(spec.id), [spec.id]);
  const resolved = resolveGap(settings, def);
  const saved = settings.custom ?? DEFAULT_CUSTOM;
  // The number being typed (committed on Enter, blur or a step button).
  const [draft, setDraft] = useState<{ mode: CustomGapMode; text: string } | null>(null);
  const [mode, setMode] = useState<CustomGapMode>(saved.mode);
  const value = mode === 'time' ? saved.timeS : saved.distanceM;
  const text = draft && draft.mode === mode ? draft.text : mode === 'time' ? fmtGapS(value) : String(value);
  const range = mode === 'time' ? CUSTOM_TIME_RANGE_S : CUSTOM_DISTANCE_RANGE_M;
  const stepSize = mode === 'time' ? CUSTOM_TIME_STEP_S : CUSTOM_DISTANCE_STEP_M;
  const unit = mode === 'time' ? 's' : 'm';
  // Empty, whitespace-only or non-numeric text is not a number (Number('') would be 0 and clamp to the minimum).
  const parsed = text.trim() === '' ? NaN : Number(text.trim().replace(',', '.'));
  const normalised = mode === 'time' ? normaliseTime(parsed) : normaliseDistance(parsed);
  const invalid = normalised === null;
  const clamped = !invalid && normalised !== parsed;

  const counts = useMemo(() => {
    const c = { documented: 0, none: 0, unknown: 0 };
    for (const v of PLAYABLE) c[factoryAcc(v.id).status]++;
    return c;
  }, []);

  const choose = (choice: GapChoice) => app.setAccGap({ ...settings, choice });

  /** The custom gap as it would be saved with the number in the field. */
  const candidate = (): CustomGap | null => {
    // Invalid text never replaces the saved (and possibly active) gap.
    if (invalid || normalised === null) return null;
    return mode === 'time' ? { ...saved, mode, timeS: normalised } : { ...saved, mode, distanceM: normalised };
  };
  const commit = (select: boolean) => {
    const c = candidate();
    if (!c) return;
    // Every valid number is saved as soon as it is committed (leaving the field, Enter, a step or the button),
    // also before a custom gap was ever used, so it is there on the next visit. Because leaving the field saves
    // it, the "Use custom gap" click that follows the field's blur finds the same number (Codex P2).
    setDraft(null);
    // Leaving the field saves an unselected custom gap without switching to it; Enter and "Use custom gap" use it.
    app.setAccGap({ choice: select ? 'custom' : settings.choice, custom: c });
  };
  const step = (dir: 1 | -1) => {
    const base = invalid || normalised === null ? value : normalised;
    const next = mode === 'time' ? normaliseTime(base + dir * stepSize) : normaliseDistance(base + dir * stepSize);
    if (next === null) return;
    setDraft({ mode, text: mode === 'time' ? fmtGapS(next) : String(next) });
    app.setAccGap({ ...settings, custom: mode === 'time' ? { ...saved, mode, timeS: next } : { ...saved, mode, distanceM: next } });
  };
  const switchMode = (m: CustomGapMode) => {
    setMode(m);
    setDraft(null);
    // With the custom gap in use, switching the mode switches what Auto Drive follows (each mode keeps its number).
    if (settings.custom) app.setAccGap({ ...settings, custom: { ...saved, mode: m } });
  };
  const preview = candidate() ?? saved;
  const isDefault = settings.choice === 'default';

  return (
    <div className="view acc">
      <Panel
        title="Following gap in use"
        subtitle="Auto Drive is the simulator's adaptive cruise control. This gap applies to every playable car, also when you switch cars mid-drive, and is saved on this device."
        actions={
          <Button icon="reset" onClick={() => choose('default')} disabled={isDefault}>
            Reset to Default
          </Button>
        }
      >
        <div className="acc__current">
          <div className="acc__current-main">
            <span className="acc__current-value">{policyText(resolved.policy)}</span>
            <span className="acc__current-kind">{resolved.policy.kind === 'time' ? 'time gap' : 'fixed distance'}</span>
          </div>
          <div className="acc__current-meta">
            <Badge tone={resolved.choice === 'default' ? 'neutral' : 'good'}>{resolved.label}</Badge>
            <span className="acc__current-car">
              Default for the {spec.shortName}: <strong>{def.label}</strong> ({policyText(def.policy)}). {def.reason}
            </span>
          </div>
          <Preview policy={resolved.policy} />
        </div>
      </Panel>

      <div className="grid-2 acc__grid">
        <Panel title="Choose a gap" subtitle="The same choices sit under Live Drive and on the cluster with the lead-car view.">
          <div className="acc__choices" role="radiogroup" aria-label="Following gap choice">
            <button type="button" role="radio" aria-checked={settings.choice === 'default'} className={`acc__choice ${settings.choice === 'default' ? 'is-active' : ''}`} onClick={() => choose('default')}>
              <span className="acc__choice-name">Default</span>
              <span className="acc__choice-detail">
                {def.label} · {policyText(def.policy)}
              </span>
            </button>
            {GAP_PRESETS.map((p) => {
              const choice = `preset-${p.bars}` as GapChoice;
              return (
                <button key={p.bars} type="button" role="radio" aria-checked={settings.choice === choice} className={`acc__choice ${settings.choice === choice ? 'is-active' : ''}`} onClick={() => choose(choice)}>
                  <span className="acc__choice-name">
                    <GapBars lit={p.bars} /> {p.bars} {p.bars === 1 ? 'bar' : 'bars'}
                  </span>
                  <span className="acc__choice-detail">{p.timeGapS.toFixed(1)} s time gap</span>
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={settings.choice === 'custom'}
              aria-disabled={!settings.custom}
              className={`acc__choice ${settings.choice === 'custom' ? 'is-active' : ''}`}
              onClick={() => (settings.custom ? choose('custom') : commit(true))}
              disabled={!settings.custom && invalid}
            >
              <span className="acc__choice-name">Custom</span>
              <span className="acc__choice-detail">{settings.custom ? policyText(customPolicy(settings.custom)) : 'Not set yet — enter a number'}</span>
            </button>
          </div>
        </Panel>

        <Panel title="Custom gap" subtitle="Your own number, as a time gap or a fixed distance.">
          <Segmented
            ariaLabel="Custom gap type"
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'time', label: 'Time gap (s)' },
              { value: 'distance', label: 'Distance (m)' },
            ]}
          />
          <div className="acc__input-row">
            <button type="button" className="acc__step" aria-label={`Decrease by ${stepSize} ${unit}`} onClick={() => step(-1)} disabled={!invalid && normalised! <= range[0]}>
              <Icon name="minus" size={18} />
            </button>
            <label className="acc__field">
              <span className="visually-hidden">{mode === 'time' ? 'Custom time gap in seconds' : 'Custom distance in metres'}</span>
              <input
                className="acc__input"
                inputMode="decimal"
                value={text}
                aria-invalid={invalid}
                onChange={(e) => setDraft({ mode, text: e.target.value })}
                onBlur={() => {
                  // Leaving the field with no valid number shows the saved value again (nothing is saved).
                  if (invalid) setDraft(null);
                  else commit(false);
                }}
                onKeyDown={(e) => {
                  // Enter does what the button beside the field does: save the number and use it.
                  if (e.key === 'Enter') commit(true);
                }}
              />
              <span className="acc__unit">{unit}</span>
            </label>
            <button type="button" className="acc__step" aria-label={`Increase by ${stepSize} ${unit}`} onClick={() => step(1)} disabled={!invalid && normalised! >= range[1]}>
              <Icon name="plus" size={18} />
            </button>
            <Button variant="primary" icon="check" onClick={() => commit(true)} disabled={invalid}>
              {settings.choice === 'custom' ? 'Save' : 'Use custom gap'}
            </Button>
          </div>
          <p className={`acc__hint ${invalid ? 'is-error' : clamped ? 'is-warning' : ''}`} role="status">
            {invalid
              ? `Enter a number between ${range[0]} and ${range[1]} ${unit}.`
              : clamped
                ? `Will be saved as ${mode === 'time' ? fmtGapS(normalised!) : normalised} ${unit} (range ${range[0]}–${range[1]} ${unit}${mode === 'time' ? ', to 0.01 s' : `, steps of ${stepSize} ${unit}`}).`
                : mode === 'time'
                  ? normalised !== null && normalised < 0.6
                    ? `Very short: ${STANDSTILL_GAP_M} m plus ${fmtGapS(normalised)} s of travel${normalised === 0 ? ' (5 m at every speed)' : ''}. Collision avoidance still brakes for a lead that closes in.`
                    : `Grows with speed: ${STANDSTILL_GAP_M} m at a stop plus this many seconds of travel.`
                  : 'Held at every speed, including at a stop.'}
          </p>
          <Preview policy={customPolicy(preview)} />
          <p className="acc__note">
            Collision avoidance, the brake cancelling Auto Drive and cut-in handling work the same at every setting. Conventional cruise (Auto Drive off) does not follow traffic, so the gap does not affect it.
          </p>
        </Panel>
      </div>

      <Panel title="Factory defaults" subtitle="What Default means on each car.">
        <p className="acc__note">
          Default uses a car's documented factory ACC setting only when the manufacturer's documentation for that exact configuration could be verified. Otherwise it keeps the simulator's default of {policyText(def.source === 'simulator' ? def.policy : { kind: 'time', timeGapS: 2 })} with {STANDSTILL_GAP_M} m at a stop. Auto Drive works on every car either way.
        </p>
        <ul className="acc__counts">
          <li>
            <strong>{counts.documented}</strong> verified factory defaults
          </li>
          <li>
            <strong>{counts.none}</strong> without factory ACC
          </li>
          <li>
            <strong>{counts.unknown}</strong> not verified
          </li>
          <li>
            of <strong>{PLAYABLE.length}</strong> playable cars
          </li>
        </ul>
      </Panel>
    </div>
  );
}
