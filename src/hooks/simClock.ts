/**
 * Wall-clock account for the fixed-step Live Drive simulation.
 *
 * Rendering and the simulation clock are decoupled: whoever wakes up first —
 * an animation frame, a (throttled) background timer, a continuation task or a
 * page lifecycle event — calls `accrue()` with the current time, which adds
 * the wall time since the previous call exactly once, and `drain()` runs the
 * owed fixed steps within a time budget, leaving the rest for the next call.
 * Chrome throttles background timers and can freeze a hidden page; whatever
 * time passed is still accounted for when the page runs again, bounded by
 * `maxOwedS` (a machine that slept for hours does not replay hours).
 */
export interface SimClockOptions {
  /** Fixed simulation step, s. */
  stepS: number;
  /** Most simulation time that can be owed, s; older time is dropped (and counted in `droppedS`). */
  maxOwedS: number;
  /** Steps run between budget checks. */
  chunkSteps?: number;
}

export class SimClock {
  private last: number | null = null;
  /** Simulation time owed and not yet run, s. */
  owedS = 0;
  /** Wall time accounted for in total, s. */
  accruedS = 0;
  /** Owed time dropped by the cap, s. */
  droppedS = 0;
  private readonly o: Required<SimClockOptions>;

  constructor(opts: SimClockOptions) {
    this.o = { chunkSteps: 200, ...opts };
  }

  /** Add the wall time since the previous call (ms timestamps from one monotonic clock). */
  accrue(nowMs: number): void {
    if (this.last === null) {
      this.last = nowMs;
      return;
    }
    const dt = Math.max(0, (nowMs - this.last) / 1000);
    this.last = nowMs;
    this.accruedS += dt;
    this.owedS += dt;
    if (this.owedS > this.o.maxOwedS) {
      this.droppedS += this.owedS - this.o.maxOwedS;
      this.owedS = this.o.maxOwedS;
    }
  }

  /** Steps owed now. */
  get pendingSteps(): number {
    return Math.floor(this.owedS / this.o.stepS + 1e-9);
  }

  /**
   * Run owed steps until none are left or `budgetMs` (measured with `now`) is
   * spent. Returns how many ran and whether some are still owed.
   */
  drain(step: () => void, budgetMs: number, now: () => number): { steps: number; more: boolean } {
    const deadline = now() + budgetMs;
    let ran = 0;
    let n = this.pendingSteps;
    while (n > 0) {
      const chunk = Math.min(n, this.o.chunkSteps);
      for (let i = 0; i < chunk; i++) step();
      ran += chunk;
      n -= chunk;
      this.owedS -= chunk * this.o.stepS;
      if (now() >= deadline) break;
    }
    if (this.owedS < 0) this.owedS = 0;
    return { steps: ran, more: n > 0 };
  }
}
