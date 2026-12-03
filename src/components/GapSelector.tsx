import { GAP_PRESETS, fmtGapS, policyText, type AccGapSettings, type GapChoice, type ResolvedGap } from '../assist/accGap';

/** Four bars, the first `lit` of them on (the usual following-distance symbol). */
export function GapBars({ lit, size = 'md' }: { lit: number; size?: 'sm' | 'md' }) {
  return (
    <span className={`gap-bars gap-bars--${size}`} aria-hidden="true">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={`gap-bars__bar ${i <= lit ? 'is-lit' : ''}`} />
      ))}
    </span>
  );
}

/**
 * Following-gap quick choice: Default, the four presets and the saved custom
 * gap. Used in the Live Drive assist controls and in the ACC cluster; the
 * ACC settings page edits the custom gap.
 */
export function GapSelector({
  settings,
  resolved,
  onChange,
  variant = 'bar',
  tabbable = true,
}: {
  settings: AccGapSettings;
  resolved: ResolvedGap;
  onChange: (choice: GapChoice) => void;
  variant?: 'bar' | 'cluster';
  /** False while the selector is not on screen (e.g. a cluster layout that is not shown). */
  tabbable?: boolean;
}) {
  const def = resolved.def;
  const custom = settings.custom;
  const tab = tabbable ? undefined : -1;
  const chip = (choice: GapChoice) => `gap-sel__chip ${settings.choice === choice ? 'is-active' : ''}`;
  return (
    <div className={`gap-sel gap-sel--${variant}`} role="group" aria-label="Following gap">
      {variant === 'bar' && <span className="gap-sel__title">Gap</span>}
      <button
        type="button"
        className={chip('default')}
        aria-pressed={settings.choice === 'default'}
        aria-label={`Following gap: Default (${def.label.toLowerCase()}, ${policyText(def.policy)})`}
        title={`${def.label}: ${policyText(def.policy)}. ${def.reason}`}
        tabIndex={tab}
        onClick={() => onChange('default')}
      >
        <span className="gap-sel__name">Default</span>
        <span className="gap-sel__value">{policyText(def.policy)}</span>
      </button>
      {GAP_PRESETS.map((p) => {
        const choice = `preset-${p.bars}` as GapChoice;
        return (
          <button
            key={p.bars}
            type="button"
            className={`${chip(choice)} gap-sel__chip--preset`}
            aria-pressed={settings.choice === choice}
            aria-label={`Following gap: ${p.bars} ${p.bars === 1 ? 'bar' : 'bars'}, ${p.timeGapS.toFixed(1)} s`}
            title={`${p.bars} ${p.bars === 1 ? 'bar' : 'bars'}: ${p.timeGapS.toFixed(1)} s time gap`}
            tabIndex={tab}
            onClick={() => onChange(choice)}
          >
            <GapBars lit={p.bars} size="sm" />
            <span className="gap-sel__value">{p.timeGapS.toFixed(1)} s</span>
          </button>
        );
      })}
      {custom ? (
        <button
          type="button"
          className={chip('custom')}
          aria-pressed={settings.choice === 'custom'}
          aria-label={`Following gap: custom, ${custom.mode === 'time' ? `${fmtGapS(custom.timeS)} s` : `${custom.distanceM} m`}`}
          title="Your saved custom gap (change it on the ACC page)"
          tabIndex={tab}
          onClick={() => onChange('custom')}
        >
          <span className="gap-sel__name">Custom</span>
          <span className="gap-sel__value">{custom.mode === 'time' ? `${fmtGapS(custom.timeS)} s` : `${custom.distanceM} m`}</span>
        </button>
      ) : (
        <a className="gap-sel__chip gap-sel__chip--link" href="#/acc" tabIndex={tab} aria-label="Set up a custom following gap on the ACC page" title="Enter your own time gap or distance on the ACC page">
          <span className="gap-sel__name">Custom</span>
          <span className="gap-sel__value">Set…</span>
        </a>
      )}
    </div>
  );
}
