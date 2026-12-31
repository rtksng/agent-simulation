/**
 * Simulated clock and timer queue. Simulated time advances as wall time × speed while running and stops when
 * paused. Timers fire in (time, insertion) order, so runs are deterministic given the same inputs.
 */

export interface ClockSource {
  now(): number;
}

export const systemClock: ClockSource = { now: () => Date.now() };

export class SimClock {
  private simTime = 0;
  private running = false;
  private lastWall = 0;
  private speed = 1;

  constructor(private readonly source: ClockSource = systemClock) {}

  get isRunning(): boolean {
    return this.running;
  }

  get currentSpeed(): number {
    return this.speed;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastWall = this.source.now();
  }

  pause(): void {
    if (!this.running) return;
    this.sync();
    this.running = false;
  }

  setSpeed(speed: number): void {
    this.sync();
    this.speed = speed;
  }

  /** Bring simTime up to date with the wall clock and return it. */
  sync(): number {
    if (this.running) {
      const wall = this.source.now();
      this.simTime += Math.max(0, wall - this.lastWall) * this.speed;
      this.lastWall = wall;
    }
    return this.simTime;
  }

  now(): number {
    return Math.floor(this.sync());
  }

  /** Jump forward (used by step mode to reach the next scheduled timer while paused). */
  advanceTo(simTime: number): void {
    this.sync();
    if (simTime > this.simTime) this.simTime = simTime;
    if (this.running) this.lastWall = this.source.now();
  }

  restore(simTime: number): void {
    this.simTime = simTime;
    this.lastWall = this.source.now();
  }
}

export interface Timer<T> {
  id: number;
  at: number;
  payload: T;
}

export class TimerQueue<T> {
  private timers: Timer<T>[] = [];
  private counter = 0;

  schedule(at: number, payload: T): number {
    const id = ++this.counter;
    const timer = { id, at, payload };
    // Insert keeping (at, id) order; queues are small (hundreds), so binary insertion is plenty.
    let lo = 0;
    let hi = this.timers.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const m = this.timers[mid]!;
      if (m.at < at || (m.at === at && m.id < id)) lo = mid + 1;
      else hi = mid;
    }
    this.timers.splice(lo, 0, timer);
    return id;
  }

  cancel(id: number): boolean {
    const idx = this.timers.findIndex((t) => t.id === id);
    if (idx >= 0) {
      this.timers.splice(idx, 1);
      return true;
    }
    return false;
  }

  cancelWhere(pred: (payload: T) => boolean): number {
    const before = this.timers.length;
    this.timers = this.timers.filter((t) => !pred(t.payload));
    return before - this.timers.length;
  }

  /** Remove and return every timer due at or before `simTime`. */
  popDue(simTime: number): Timer<T>[] {
    let n = 0;
    while (n < this.timers.length && this.timers[n]!.at <= simTime) n++;
    return this.timers.splice(0, n);
  }

  peek(): Timer<T> | undefined {
    return this.timers[0];
  }

  get size(): number {
    return this.timers.length;
  }

  clear(): void {
    this.timers = [];
  }
}
