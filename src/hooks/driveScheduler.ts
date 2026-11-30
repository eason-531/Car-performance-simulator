import type { DriverInput } from '../physics/types';
import type { SimClock } from './simClock';

/**
 * Logical time for Live Drive input.
 *
 * The simulation can owe a long stretch of wall time (a hidden or frozen tab)
 * and catches up in bounded chunks over several tasks. Anything the driver
 * does meanwhile happened *now*, after that backlog: it must not leak into the
 * older steps. So every pedal change is stamped with its wall time and each
 * fixed step reads the input that was in effect at its own logical time, and a
 * discrete command (shift, boost, Auto Drive, cruise, lane, traffic) issued
 * while a backlog is pending is queued and runs when the simulation reaches the
 * moment it was issued. With no backlog to speak of, commands run at once and
 * return their result as before.
 */
export class DriveScheduler {
  /**
   * Pedal changes, oldest first: wall ms, input, and the highest brake seen at that instant (a press and release
   * stamped with the same time must still count as a tap). The first entry is the input in effect.
   */
  private inputs: { t: number; input: DriverInput; peakBrake: number }[] = [{ t: -Infinity, input: { throttle: 0, brake: 0 }, peakBrake: 0 }];
  private commands: { t: number; run: () => void }[] = [];
  private readonly stepMs: number;

  constructor(
    private readonly clock: SimClock,
    private readonly step: (input: DriverInput) => void,
    stepS: number,
    /** Hand the loop the pedals in effect when a command runs (interlocks such as "release the brake" read them). */
    private readonly setDriver: (input: DriverInput) => void,
    /** A command finds at most this many owed steps before it is queued instead of run at once (they are run first). */
    private readonly immediateSteps = 250,
  ) {
    this.stepMs = stepS * 1000;
  }

  /** The driver's pedals changed at `t` (wall ms). */
  input(t: number, input: DriverInput): void {
    const last = this.inputs[this.inputs.length - 1];
    if (t <= last.t) {
      last.input = { ...input };
      last.peakBrake = Math.max(last.peakBrake, input.brake);
    } else this.inputs.push({ t, input: { ...input }, peakBrake: input.brake });
  }

  /** Input for the step starting at `wallMs`: the latest change by the end of the step; a brake tap inside it is kept. */
  private inputAt(wallMs: number): DriverInput {
    const end = wallMs + this.stepMs;
    let peakBrake = 0;
    while (this.inputs.length > 1 && this.inputs[1].t <= end) {
      this.inputs.shift();
      peakBrake = Math.max(peakBrake, this.inputs[0].peakBrake);
    }
    const current = this.inputs[0].input;
    return peakBrake > current.brake ? { throttle: current.throttle, brake: peakBrake } : current;
  }

  /** The pedals in effect at `t`, without consuming the timeline. */
  private inputAtTime(t: number): DriverInput {
    for (let i = this.inputs.length - 1; i >= 0; i--) if (this.inputs[i].t <= t) return this.inputs[i].input;
    return this.inputs[0].input;
  }

  /** Whether a command now would find a backlog (and be queued). */
  get backlogged(): boolean {
    return this.clock.pendingSteps > this.immediateSteps;
  }

  /**
   * Run a command at logical time `t` (now). With a small backlog the owed steps run first and the command
   * runs at once (returns true); otherwise it is queued and runs when the simulation reaches `t` (returns false).
   */
  command(t: number, run: () => void, now: () => number): boolean {
    this.clock.accrue(t);
    if (!this.backlogged && this.commands.length === 0) {
      this.work(now, Infinity);
      this.setDriver(this.inputAtTime(t));
      run();
      return true;
    }
    this.commands.push({ t, run: () => {
      this.setDriver(this.inputAtTime(t));
      run();
    } });
    return false;
  }

  /** Account for wall time up to now and run owed steps (and due commands) within the budget (and step limit). */
  work(now: () => number, budgetMs: number, maxSteps = Infinity): { more: boolean } {
    this.clock.accrue(now());
    const { more } = this.clock.drain((wallMs) => {
      while (this.commands.length > 0 && this.commands[0].t <= wallMs) this.commands.shift()!.run();
      this.step(this.inputAt(wallMs));
    }, budgetMs, now, maxSteps);
    if (!more) {
      // Caught up: commands issued up to now are due.
      const cursor = this.clock.cursorMs ?? Infinity;
      while (this.commands.length > 0 && this.commands[0].t <= cursor + this.stepMs) this.commands.shift()!.run();
    }
    return { more };
  }

  /** A new timeline (reset, new car): drop the backlog and anything queued for it; inputs carry on from now. */
  restart(t: number, input: DriverInput): void {
    this.clock.accrue(t);
    this.clock.discard();
    this.commands = [];
    this.inputs = [{ t: -Infinity, input: { ...input }, peakBrake: input.brake }];
  }
}
