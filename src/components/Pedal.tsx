import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * Touch pedal. Press anywhere on it: the higher the finger, the deeper the
 * pedal. Releasing returns it to zero. Each pedal tracks its own pointer, so
 * throttle and brake can be pressed at the same time (left-foot braking).
 */
export function Pedal({
  kind,
  value,
  onChange,
  keyHint,
}: {
  kind: 'throttle' | 'brake';
  value: number;
  onChange: (v: number) => void;
  keyHint: string;
}) {
  const pointer = useRef<number | null>(null);
  /**
   * Pedal position last asked for with the arrow keys. `value` is the applied pedal, which follows a request at a
   * foot's speed, so stepping from it made quick presses add less than 10 % each (Codex P3
   * live_drive_audio_harness_mislabels_light_pedal): four quick presses now ask for 40 % however fast they come.
   */
  const keyTarget = useRef<number | null>(null);
  const label = kind === 'throttle' ? 'Throttle' : 'Brake';
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // Losing focus or hiding the app releases the pedal, whether it was held by a finger or by its own keys.
  useEffect(() => {
    const release = () => {
      pointer.current = null;
      keyTarget.current = null;
      onChangeRef.current(0);
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') release();
    };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  const fromEvent = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = 1 - (e.clientY - rect.top) / rect.height;
    // Top 15 % = full pedal, bottom 8 % = light touch.
    return Math.min(1, Math.max(0.08, (raw - 0.04) / 0.81));
  };

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== null) return;
    pointer.current = e.pointerId;
    keyTarget.current = null;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChange(fromEvent(e));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId === pointer.current) onChange(fromEvent(e));
  };
  // Lifted, cancelled (e.g. a system gesture) or capture lost: the pedal returns to zero.
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== pointer.current) return;
    pointer.current = null;
    onChange(0);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const base = keyTarget.current ?? value;
    // Steps land on whole tens (35 % + ↑ = 40 %), as the slider's 10 % keyboard step suggests.
    const step = (dir: 1 | -1) => Math.min(1, Math.max(0, (dir > 0 ? Math.floor(base * 10 + 1e-6) + 1 : Math.ceil(base * 10 - 1e-6) - 1) / 10));
    let next: number;
    if (e.key === 'ArrowUp' || e.key === 'PageUp') next = step(1);
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') next = step(-1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = 1;
    else return;
    keyTarget.current = next;
    onChange(next);
    e.preventDefault();
  };

  return (
    <div
      className={`pedal pedal--${kind} ${value > 0 ? 'is-pressed' : ''}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={`${Math.round(value * 100)} %`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onLostPointerCapture={up}
      onKeyDown={key}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="pedal__fill" style={{ transform: `scaleY(${value})` }} />
      <div className="pedal__ridges" aria-hidden="true" />
      <div className="pedal__text">
        <span className="pedal__name">{label}</span>
        <span className="pedal__pct">{Math.round(value * 100)}%</span>
        <span className="pedal__hint">{keyHint}</span>
      </div>
    </div>
  );
}
