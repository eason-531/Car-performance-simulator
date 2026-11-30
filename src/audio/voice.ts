import { TruePeakLimiter } from './dsp/limiter';
import { CONTROL_NAMES, LIMITER_NAME, PROCESSOR_NAME, type Controls, type Synth, type Voicing } from './dsp/types';
import { FrameMapper, type SoundFrame } from './frames';
import type { SoundProfile } from './profile';
import { createSynth } from './render';
import workletUrl from './engineWorklet.ts?worker&url';

export type { SoundFrame } from './frames';

/**
 * Shared output: every voice feeds `input`; `preLimiter` is the mix (voices plus ambience) the loudness
 * target refers to; a true-peak limiter then holds the final output under −1 dBTP (Drag runs two cars).
 */
export interface AudioBus {
  input: AudioNode;
  preLimiter: AudioNode;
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

/** Master bus: voices + a little ambience → (pre-limiter mix) → true-peak limiter → destination. */
export function createBus(context: BaseAudioContext, worklet: boolean, destination: AudioNode = context.destination): AudioBus & { dispose(): void } {
  const input = context.createGain();
  const preLimiter = context.createGain();
  const wet = context.createGain();
  // The convolver normalizes its impulse response; this keeps the ambience about 12 dB under the dry voices.
  wet.gain.value = 0.04;
  input.connect(preLimiter);
  try {
    const reverb = context.createConvolver();
    reverb.buffer = ambience(context);
    input.connect(reverb).connect(wet).connect(preLimiter);
  } catch {
    // No convolver (very old engines): dry only.
  }
  let limiter: AudioNode;
  if (worklet) {
    limiter = new AudioWorkletNode(context, LIMITER_NAME, {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit',
    });
  } else {
    const peak = new TruePeakLimiter(context.sampleRate);
    const node = context.createScriptProcessor(2048, 2, 2);
    node.onaudioprocess = (event) => {
      const l = event.outputBuffer.getChannelData(0);
      const r = event.outputBuffer.getChannelData(1);
      l.set(event.inputBuffer.getChannelData(0));
      r.set(event.inputBuffer.getChannelData(1));
      peak.process(l, r, 0, l.length);
    };
    limiter = node;
  }
  preLimiter.connect(limiter).connect(destination);
  return {
    input,
    preLimiter,
    worklet,
    dispose() {
      input.disconnect();
      preLimiter.disconnect();
      wet.disconnect();
      if (limiter instanceof ScriptProcessorNode) limiter.onaudioprocess = null;
      limiter.disconnect();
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
    options: { trimDb: number; seed: number; pan?: number; timeScale?: number; initial?: SoundFrame | null },
  ) {
    this.mapper = new FrameMapper(profile, options.timeScale ?? 1);
    this.output = context.createGain();
    this.output.gain.value = 0;
    // Start at the car's current state (no sweep up from rest when the voice is created).
    const initial = options.initial ? this.mapper.controls(options.initial, context.currentTime) : undefined;
    if (bus.worklet) {
      const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { voicing, seed: options.seed, initial },
        parameterData: initial,
      });
      this.node = node;
      this.params = new Map(CONTROL_NAMES.map((name) => [name, node.parameters.get(name)!]));
      this.synth = null;
    } else {
      const synth = createSynth(voicing, context.sampleRate, options.seed);
      if (initial) synth.setControls(initial);
      // Main-thread fallback: a larger buffer rides out main-thread jank (about 45 ms of latency at 44.1 kHz).
      const node = context.createScriptProcessor(2048, 0, 2);
      // The first buffer can arrive after the output fade-in has finished: fade the synthesizer in itself.
      let fade = 0;
      const fadeStep = 1 / (0.02 * context.sampleRate);
      node.onaudioprocess = (event) => {
        const out = event.outputBuffer;
        const l = out.getChannelData(0);
        const r = out.getChannelData(1);
        synth.render(l, r, 0, out.length);
        for (let i = 0; i < l.length && fade < 1; i++) {
          l[i] *= fade;
          r[i] *= fade;
          fade = Math.min(1, fade + fadeStep);
        }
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
