/**
 * AudioWorklet processor: runs one car's synthesizer on the audio thread.
 * Controls arrive as k-rate AudioParams (set once per simulation frame) and
 * are smoothed per sample inside the synthesizer, exactly as in offline renders.
 */
import { CONTROL_NAMES, IDLE_CONTROLS, PROCESSOR_NAME, type Controls, type Synth, type Voicing } from './dsp/types';
import { createSynth } from './render';

// Minimal AudioWorkletGlobalScope declarations (not in the DOM lib).
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}

class PowertrainProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return CONTROL_NAMES.map((name) => ({ name, defaultValue: IDLE_CONTROLS[name], minValue: -1e7, maxValue: 1e7, automationRate: 'k-rate' }));
  }

  private readonly synth: Synth;
  private readonly controls: Controls = { ...IDLE_CONTROLS };
  private alive = true;

  constructor(options: { processorOptions: { voicing: Voicing; seed: number } }) {
    super(options);
    this.synth = createSynth(options.processorOptions.voicing, sampleRate, options.processorOptions.seed);
    this.port.onmessage = (event) => {
      if (event.data === 'stop') this.alive = false;
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) return this.alive;
    for (const name of CONTROL_NAMES) this.controls[name] = parameters[name][0];
    this.synth.setControls(this.controls);
    const left = out[0];
    const right = out[1] ?? out[0];
    this.synth.render(left, right, 0, left.length);
    return this.alive;
  }
}

registerProcessor(PROCESSOR_NAME, PowertrainProcessor);
