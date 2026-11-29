import { CONTROL_NAMES, PROCESSOR_NAME, type Controls, type Synth, type Voicing } from './dsp/types';
import { FrameMapper, type SoundFrame } from './frames';
import type { SoundProfile } from './profile';
import { createSynth } from './render';
import workletUrl from './engineWorklet.ts?worker&url';

export type { SoundFrame } from './frames';

/** Shared output: every voice feeds `input`; a gentle limiter keeps two cars (Drag) from clipping. */
export interface AudioBus {
  input: AudioNode;
  /** Voices run in an AudioWorklet, or on the main thread where worklets are unavailable. */
  worklet: boolean;
}

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();

/** Load the voice processor once per context. Resolves false when AudioWorklet is unavailable. */
export function loadVoiceProcessor(context: BaseAudioContext): Promise<boolean> {
  let promise = loaded.get(context);
  if (!promise) {
    promise = context.audioWorklet && typeof AudioWorkletNode === 'function'
      ? context.audioWorklet.addModule(workletUrl).then(() => true, () => false)
      : Promise.resolve(false);
    loaded.set(context, promise);
  }
  return promise;
}

/** Procedural room/road ambience: short stereo decaying noise with a few early reflections. */
function ambience(context: BaseAudioContext): AudioBuffer {
  const length = Math.round(context.sampleRate * 0.5);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  let seed = 0x2545f491;
  const rand = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed | 0) / 2147483648;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] = rand() * Math.exp(-i / (context.sampleRate * 0.11));
    for (const [ms, g] of [[11 + ch * 3, 0.5], [23 + ch * 5, 0.35], [37 - ch * 4, 0.25]] as const) {
      data[Math.round((ms / 1000) * context.sampleRate)] += g;
    }
  }
  return buffer;
}

/** Master bus: dry + a little ambience → limiter → destination. */
export function createBus(context: BaseAudioContext, worklet: boolean): AudioBus & { dispose(): void } {
  const input = context.createGain();
  // DynamicsCompressorNode adds automatic makeup gain (about +2 dB at these settings); take it back at the input
  // so the app's level stays at the calibrated target.
  input.gain.value = 10 ** (-2.1 / 20);
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  const wet = context.createGain();
  // The convolver normalizes its impulse response; this keeps the ambience about 12 dB under the dry voice.
  wet.gain.value = 0.04;
  input.connect(limiter);
  try {
    const reverb = context.createConvolver();
    reverb.buffer = ambience(context);
    input.connect(reverb).connect(wet).connect(limiter);
  } catch {
    // No convolver (very old engines): dry only.
  }
  limiter.connect(context.destination);
  return {
    input,
    worklet,
    dispose() {
      input.disconnect();
      limiter.disconnect();
      wet.disconnect();
    },
  };
}

/** Fade time constant when a voice starts or stops, s. */
const FADE_S = 0.02;

/**
 * One car's voice on the audio graph: synthesizer (AudioWorklet, or a
 * ScriptProcessor running the same code) → trim and fade → pan → bus.
 */
export class PowertrainVoice {
  private readonly node: AudioWorkletNode | ScriptProcessorNode;
  private readonly params: Map<string, AudioParam> | null;
  private readonly synth: Synth | null;
  private readonly output: GainNode;
  private readonly stereo?: StereoPannerNode;
  private readonly mapper: FrameMapper;
  private disposed = false;

  constructor(
    private readonly context: BaseAudioContext,
    bus: AudioBus,
    voicing: Voicing,
    profile: SoundProfile,
    options: { trimDb: number; seed: number; pan?: number; timeScale?: number },
  ) {
    this.mapper = new FrameMapper(profile, options.timeScale ?? 1);
    this.output = context.createGain();
    this.output.gain.value = 0;
    if (bus.worklet) {
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { voicing, seed: options.seed },
      });
      this.node = node;
      this.params = new Map(CONTROL_NAMES.map((name) => [name, node.parameters.get(name)!]));
      this.synth = null;
    } else {
      const synth = createSynth(voicing, context.sampleRate, options.seed);
      const node = context.createScriptProcessor(1024, 0, 2);
      node.onaudioprocess = (event) => {
        const out = event.outputBuffer;
        synth.render(out.getChannelData(0), out.getChannelData(1), 0, out.length);
      };
      this.node = node;
      this.params = null;
      this.synth = synth;
    }
    const pan = options.pan ?? 0;
    this.node.connect(this.output);
    if (pan !== 0 && typeof context.createStereoPanner === 'function') {
      this.stereo = context.createStereoPanner();
      this.stereo.pan.value = pan;
      this.output.connect(this.stereo).connect(bus.input);
    } else {
      this.output.connect(bus.input);
    }
    this.output.gain.setTargetAtTime(10 ** (options.trimDb / 20), context.currentTime, FADE_S);
  }

  update(frame: SoundFrame): void {
    if (this.disposed) return;
    const now = this.context.currentTime;
    const controls: Controls = this.mapper.controls(frame, now);
    if (this.params) {
      // Direct value writes take effect at the next render quantum without growing an automation list.
      for (const name of CONTROL_NAMES) this.params.get(name)!.value = controls[name];
    } else {
      this.synth!.setControls(controls);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const running = this.context.state === 'running';
    const now = this.context.currentTime;
    this.output.gain.cancelScheduledValues(now);
    this.output.gain.setTargetAtTime(0, now, FADE_S / 2);
    const release = () => {
      if (this.node instanceof ScriptProcessorNode) this.node.onaudioprocess = null;
      else this.node.port.postMessage('stop');
      this.node.disconnect();
      this.output.disconnect();
      this.stereo?.disconnect();
    };
    if (running) setTimeout(release, 90);
    else release();
  }
}
