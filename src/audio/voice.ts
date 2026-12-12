import { TruePeakLimiter } from './dsp/limiter';
import { CONTROL_NAMES, LIMITER_NAME, PROCESSOR_NAME, type Controls, type Synth, type Voicing } from './dsp/types';
import { FrameMapper, type SoundFrame } from './frames';
import type { SoundProfile } from './profile';
import { createSynth } from './render';
import { airCutoffHz, brakeHissLevel, distanceGainDb, tyreRoarLevel } from './spatial';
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

/** Per-channel RMS of the road-noise loops at unit gain: about the −20 LUFS a full-throttle voice is matched to. */
const ROAR_RMS = 0.077;
/** Brake hiss sits where K-weighting adds about 4 dB, so its loop is that much lower for the same loudness. */
const HISS_RMS = 0.048;

/** A seamless stereo noise loop, band-limited with one-pole filters (run twice so the loop has no seam), normalized. */
function noiseLoop(context: BaseAudioContext, lowHz: number, highHz: number, rms: number, seed: number): AudioBuffer {
  const sr = context.sampleRate;
  const n = Math.round(sr * 2);
  const buffer = context.createBuffer(2, n, sr);
  let state = seed >>> 0 || 1;
  const rand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 31 - 1;
  };
  const aHp = Math.exp((-2 * Math.PI * lowHz) / sr);
  const aLp = Math.exp((-2 * Math.PI * highHz) / sr);
  for (let ch = 0; ch < 2; ch++) {
    const white = new Float32Array(n);
    for (let i = 0; i < n; i++) white[i] = rand();
    const out = buffer.getChannelData(ch);
    let lp = 0;
    let lp2 = 0;
    let hpIn = 0;
    let hpOut = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        lp = lp * aLp + white[i] * (1 - aLp);
        lp2 = lp2 * aLp + lp * (1 - aLp);
        hpOut = aHp * (hpOut + lp2 - hpIn);
        hpIn = lp2;
        out[i] = hpOut;
      }
    }
    let sum = 0;
    for (let i = 0; i < n; i++) sum += out[i] * out[i];
    const k = rms / Math.sqrt(sum / n || 1);
    for (let i = 0; i < n; i++) out[i] *= k;
  }
  return buffer;
}

const noiseLoops = new WeakMap<BaseAudioContext, { roar: AudioBuffer; hiss: AudioBuffer }>();
/**
 * The road-noise loops, made once per context. They are made before a voice's synthesizer starts, so two voices
 * created together (Drag Race) still start together (making a loop takes milliseconds on the main thread).
 */
function roadNoise(context: BaseAudioContext): { roar: AudioBuffer; hiss: AudioBuffer } {
  let loops = noiseLoops.get(context);
  if (!loops) {
    loops = { roar: noiseLoop(context, 180, 1400, ROAR_RMS, 0x51a7), hiss: noiseLoop(context, 2500, 9000, HISS_RMS, 0xb4a3) };
    noiseLoops.set(context, loops);
  }
  return loops;
}

/** Drag Race: distance, air absorption, tyre roar and brake hiss on one voice (see spatial.ts). */
interface SpatialChain {
  air: BiquadFilterNode;
  distance: GainNode;
  roar: GainNode;
  hiss: GainNode;
  nodes: AudioNode[];
  sources: AudioBufferSourceNode[];
}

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
  private readonly spatial: SpatialChain | null = null;
  private disposed = false;

  constructor(
    private readonly context: BaseAudioContext,
    bus: AudioBus,
    voicing: Voicing,
    profile: SoundProfile,
    options: {
      trimDb: number;
      seed: number;
      pan?: number;
      timeScale?: number;
      initial?: SoundFrame | null;
      /** Heard from outside (Drag Race): distance fade, air absorption, tyre roar and brake hiss from the frames. */
      spatial?: boolean;
    },
  ) {
    this.mapper = new FrameMapper(profile, options.timeScale ?? 1);
    const noise = options.spatial ? roadNoise(context) : null;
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
    const trim = 10 ** (options.trimDb / 20);
    if (noise) {
      // engine (trimmed) + tyre roar + brake hiss → air absorption → distance → fade.
      const engine = context.createGain();
      engine.gain.value = trim;
      const mix = context.createGain();
      const air = context.createBiquadFilter();
      air.type = 'lowpass';
      air.Q.value = 0.5;
      const distance = context.createGain();
      const roar = context.createGain();
      const hiss = context.createGain();
      roar.gain.value = 0;
      hiss.gain.value = 0;
      const roarSrc = context.createBufferSource();
      roarSrc.buffer = noise.roar;
      roarSrc.loop = true;
      const hissSrc = context.createBufferSource();
      hissSrc.buffer = noise.hiss;
      hissSrc.loop = true;
      this.node.connect(engine).connect(mix);
      roarSrc.connect(roar).connect(mix);
      hissSrc.connect(hiss).connect(mix);
      mix.connect(air).connect(distance).connect(this.output);
      // Each voice starts the shared loops at its own point, so two cars' road noise is not one sound.
      const offset = (((options.seed + Math.round((options.pan ?? 0) * 1000)) % 997) + 997) % 997 / 997;
      roarSrc.start(0, offset * noise.roar.duration);
      hissSrc.start(0, (1 - offset) * noise.hiss.duration);
      this.spatial = { air, distance, roar, hiss, nodes: [engine, mix, air, distance, roar, hiss], sources: [roarSrc, hissSrc] };
      if (options.initial) this.applySpatial(options.initial);
    } else {
      this.node.connect(this.output);
    }
    if (pan !== 0 && typeof context.createStereoPanner === 'function') {
      this.stereo = context.createStereoPanner();
      this.stereo.pan.value = pan;
      this.output.connect(this.stereo).connect(bus.input);
    } else {
      this.output.connect(bus.input);
    }
    this.output.gain.setTargetAtTime(this.spatial ? 1 : trim, context.currentTime, FADE_S);
  }

  /** Distance, air absorption and road noise from a frame (direct writes: the values move slowly between frames). */
  private applySpatial(frame: SoundFrame): void {
    const sp = this.spatial;
    if (!sp) return;
    const d = frame.distanceM ?? 0;
    sp.distance.gain.value = 10 ** ((distanceGainDb(d) + Math.min(0, frame.fadeDb ?? 0)) / 20);
    sp.air.frequency.value = Math.min(airCutoffHz(d), this.context.sampleRate * 0.45);
    sp.roar.gain.value = tyreRoarLevel(frame.speedKmh ?? 0);
    sp.hiss.gain.value = brakeHissLevel(frame.speedKmh ?? 0, frame.brake ?? 0);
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
    this.applySpatial(frame);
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
      if (this.spatial) {
        for (const src of this.spatial.sources) {
          try {
            src.stop();
          } catch {
            /* already stopped */
          }
          src.disconnect();
        }
        for (const node of this.spatial.nodes) node.disconnect();
      }
    };
    if (running) setTimeout(release, 90);
    else release();
  }
}
