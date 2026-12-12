import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '../components/ui';
import type { VehicleSpec } from '../data/types';
import { useApp } from '../state/AppState';
import { loudnessTrimDb } from './calibration';
import { soundProfile } from './profile';
import { seedFor } from './render';
import { createBus, loadVoiceProcessor, PowertrainVoice, type AudioBus, type SoundFrame } from './voice';
import { voicingFor, voicingKey } from './voicing';

/** Each Drag Race lane sits 3 dB down so two cars together land at the same loudness as one car elsewhere. */
export const DRAG_LANE_MIX_DB = -3;

interface Ready {
  context: AudioContext;
  bus: AudioBus & { dispose(): void };
}

const AudioSession = createContext<{
  ready: Ready | null;
  enabled: boolean;
  toggle: () => void;
} | null>(null);

/** The sound button's accessible name (also how a first tap on it is told apart from any other tap). */
const SOUND_LABEL = 'Powertrain sound';

export function PowertrainAudioProvider({ children }: { children: ReactNode }) {
  const { notify, settings, setSound } = useApp();
  // Sound saved as on: browsers only start audio inside a tap or key press, so it starts on the first one.
  const [resumeSaved] = useState(settings.sound);
  const session = useRef<{ context: AudioContext | null; bus: Ready['bus'] | null; wanted: boolean; attempt: number }>({
    context: null, bus: null, wanted: false, attempt: 0,
  });
  const [ready, setReady] = useState<Ready | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');

  useEffect(() => {
    const audio = session.current;
    const visibility = () => setVisible(document.visibilityState !== 'hidden');
    const hide = () => setVisible(false);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', visibility);
      ++audio.attempt;
      audio.wanted = false;
      const context = audio.context;
      audio.context = null;
      audio.bus = null;
      if (context) {
        context.onstatechange = null;
        void context.close().catch(() => {});
      }
    };
  }, []);

  /** Start or stop. Only `toggle` (a deliberate tap on the sound button) changes the saved choice. */
  const switchSound = () => {
    const audio = session.current;
    const id = ++audio.attempt;
    const mute = () => {
      ++audio.attempt;
      audio.wanted = false;
      setEnabled(false);
      setReady(null);
    };
    if (audio.wanted) {
      mute();
      return;
    }
    const unavailable = () => {
      if (id !== audio.attempt) return;
      mute();
      notify('Sound could not start. Tap Powertrain sound to try again.', 'warning');
    };
    if (!window.AudioContext) {
      notify('Powertrain sound is unavailable in this browser.', 'warning');
      return;
    }

    try {
      const existing = audio.context;
      const context = existing && existing.state !== 'closed' ? existing : new AudioContext({ latencyHint: 'interactive' });
      if (context !== existing) audio.bus = null;
      audio.context = context;
      audio.wanted = true;
      setEnabled(true);
      let started = false;
      const readyToPlay = () => {
        if (id !== audio.attempt) return;
        if (context.state !== 'running') {
          unavailable();
          return;
        }
        // Voices run in an AudioWorklet; without one they fall back to the main thread.
        void loadVoiceProcessor(context).then((worklet) => {
          if (id !== audio.attempt || context.state !== 'running') return;
          audio.bus ??= createBus(context, worklet);
          started = true;
          setReady({ context, bus: audio.bus });
        });
      };
      context.onstatechange = () => {
        if (id !== audio.attempt) return;
        if (context.state === 'running') readyToPlay();
        else if (started || context.state === 'closed') mute();
      };
      // Creating/resuming the context inside the button's click also unlocks it in Safari.
      if (context.state === 'running') readyToPlay();
      else void context.resume().then(readyToPlay, unavailable);
    } catch {
      unavailable();
    }
  };

  const toggle = () => {
    setSound(!session.current.wanted);
    switchSound();
  };

  const startRef = useRef(switchSound);
  useEffect(() => {
    startRef.current = switchSound;
  });
  useEffect(() => {
    if (!resumeSaved) return;
    const events = ['click', 'touchend', 'keydown'] as const;
    const stop = () => events.forEach((e) => window.removeEventListener(e, onGesture, true));
    function onGesture(e: Event) {
      stop();
      // A first tap on the sound button itself is handled by the button.
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest(`[aria-label="${SOUND_LABEL}"]`)) return;
      if (!session.current.wanted) startRef.current();
    }
    events.forEach((e) => window.addEventListener(e, onGesture, true));
    return stop;
  }, [resumeSaved]);

  return <AudioSession.Provider value={{ ready: visible ? ready : null, enabled, toggle }}>{children}</AudioSession.Provider>;
}

export function SoundButton() {
  const audio = useContext(AudioSession);
  if (!audio) return null;
  return <Button icon={audio.enabled ? 'sound' : 'muted'} ariaLabel={SOUND_LABEL} ariaPressed={audio.enabled} onClick={audio.toggle} />;
}

/**
 * Plays one car while `frame` is non-null. `timeScale` is how much faster than
 * real time the frames advance (Tests play back at 4×), so inferred shifts keep
 * pace with the gauges.
 */
export function PowertrainSound({ spec, frame, virtualShift = false, pan = 0, timeScale = 1, mixDb = 0, spatial = false }: {
  spec: VehicleSpec;
  frame: SoundFrame | null;
  virtualShift?: boolean;
  pan?: number;
  timeScale?: number;
  /** Mix gain on top of the loudness trim: two simultaneous cars (Drag Race) each sit 3 dB lower. */
  mixDb?: number;
  /** Heard from outside (Drag Race): the frames' distance, speed and brake add distance fade, tyre roar and brake hiss. */
  spatial?: boolean;
}) {
  const ready = useContext(AudioSession)?.ready ?? null;
  const audible = frame !== null;
  const voice = useMemo(() => ({
    voicing: voicingFor(spec, virtualShift),
    profile: soundProfile(spec, virtualShift),
    key: voicingKey(spec, virtualShift),
  }), [spec, virtualShift]);
  const current = useRef<PowertrainVoice | null>(null);
  // The latest frame, so a voice created later (unmute, tab return, car change) starts from it.
  const latest = useRef<SoundFrame | null>(frame);
  useLayoutEffect(() => {
    latest.current = frame;
  });

  useLayoutEffect(() => {
    if (!ready || !audible) return;
    const v = new PowertrainVoice(ready.context, ready.bus, voice.voicing, voice.profile, {
      trimDb: loudnessTrimDb(spec, virtualShift) + mixDb,
      seed: seedFor(voice.key),
      pan,
      timeScale,
      initial: latest.current,
      spatial,
    });
    current.current = v;
    return () => {
      current.current = null;
      v.dispose();
    };
  }, [ready, audible, voice, spec, virtualShift, pan, timeScale, mixDb, spatial]);

  useLayoutEffect(() => {
    if (frame) current.current?.update(frame);
  }, [frame, ready, voice, pan, timeScale]);
  return null;
}
