'use client';

import { io, type Socket } from 'socket.io-client';
import { useSyncExternalStore } from 'react';
import type { RunStatusDto, SimulationEvent, UsageTicker } from '@pixel/shared';
import { createWorldState, project, type WorldState } from '@pixel/sim-core';
import { API_URL, api } from './api';

/**
 * Client-side world: the same pure reducer the server uses folds streamed (live) or stored (replay) events, so the
 * browser can never show something that did not happen. Replay never contacts Claude.
 */
export interface WorldStoreLike {
  getState(): WorldState;
  getVersion(): number;
  subscribe(fn: () => void): () => void;
  /** Best estimate of the current simulated time (for smooth movement interpolation). */
  simNow(): number;
  readonly kind: 'live' | 'replay';
}

abstract class BaseStore implements WorldStoreLike {
  protected state: WorldState;
  protected version = 0;
  private listeners = new Set<() => void>();
  private scheduled = false;
  abstract readonly kind: 'live' | 'replay';

  constructor(runId: string) {
    this.state = createWorldState(runId);
  }

  getState = (): WorldState => this.state;
  getVersion = (): number => this.version;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  protected changed(): void {
    this.version++;
    if (this.scheduled) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      for (const l of this.listeners) l();
    };
    // Page panels refresh at most ~8 times a second; the game canvas reads the world directly every frame.
    setTimeout(run, 120);
  }

  abstract simNow(): number;
}

export class LiveRunStore extends BaseStore {
  readonly kind = 'live' as const;
  status: RunStatusDto | null = null;
  usage: UsageTicker | null = null;
  alerts: Array<{ level: string; code: string; message: string; at: number }> = [];
  connected = false;
  private socket: Socket;
  private anchorWall = Date.now();
  private anchorSim = 0;

  constructor(readonly runId: string) {
    super(runId);
    this.socket = io(`${API_URL}/sim`, { withCredentials: true, transports: ['websocket', 'polling'] });
    this.socket.on('connect', () => {
      this.connected = true;
      this.socket.emit('run:subscribe', { runId, sinceSeq: this.state.lastSeq });
      this.changed();
    });
    this.socket.on('disconnect', () => {
      this.connected = false;
      this.changed();
    });
    this.socket.on('sim:events', (p: { runId: string; events: SimulationEvent[] }) => {
      if (p.runId !== runId) return;
      for (const e of p.events) project(this.state, e);
      if (p.events.length) {
        const last = p.events[p.events.length - 1]!;
        if (last.simTime > this.anchorSim) {
          this.anchorSim = last.simTime;
          this.anchorWall = Date.now();
        }
      }
      this.changed();
    });
    this.socket.on('sim:status', (s: RunStatusDto) => {
      if (s.runId !== runId) return;
      this.status = s;
      this.anchorSim = s.simTime;
      this.anchorWall = Date.now();
      this.changed();
    });
    this.socket.on('sim:usage', (u: UsageTicker) => {
      if (u.runId !== runId) return;
      this.usage = u;
      this.changed();
    });
    this.socket.on('sim:alert', (a: { runId: string; level: string; code: string; message: string }) => {
      if (a.runId !== runId) return;
      this.alerts = [...this.alerts.slice(-4), { ...a, at: Date.now() }];
      this.changed();
    });
    void api.run(runId).then((r) => {
      if (r.statusDto) {
        this.status = r.statusDto;
        this.anchorSim = r.statusDto.simTime;
        this.anchorWall = Date.now();
        this.changed();
      }
    }).catch(() => undefined);
  }

  private display = 0;
  private displayWall = 0;

  /**
   * Smoothed simulated time for rendering. It advances every frame at the run speed and eases toward the server's
   * clock instead of jumping when an event batch arrives, and it never runs backwards, so walking stays fluid.
   */
  simNow(): number {
    const running = (this.status?.status ?? this.state.status) === 'running';
    const speed = this.status?.speed ?? this.state.speed ?? 1;
    const wall = performance.now();
    const target = Math.max(this.state.simTime, running ? this.anchorSim + (Date.now() - this.anchorWall) * speed : this.anchorSim);
    if (!this.displayWall) {
      this.display = target;
    } else if (running) {
      const advanced = this.display + (wall - this.displayWall) * speed;
      const error = target - advanced;
      // Far off (reconnect, resume after a long pause): jump. Otherwise correct gently.
      this.display = Math.abs(error) > 1500 * Math.max(1, speed) ? target : Math.max(this.display, advanced + error * 0.08);
    } else {
      this.display = Math.max(this.display, target);
    }
    this.displayWall = wall;
    this.display = Math.max(this.display, this.state.simTime - 50);
    return this.display;
  }

  dispose(): void {
    this.socket.emit('run:unsubscribe', { runId: this.runId });
    this.socket.disconnect();
  }
}

/** Zero-token replay of a recorded run: events are folded up to a cursor that advances with simulated time. */
export class ReplayStore extends BaseStore {
  readonly kind = 'replay' as const;
  private events: SimulationEvent[] = [];
  private index = 0;
  private clock = 0;
  playing = false;
  speed = 4;
  private raf: number | null = null;
  private lastWall = 0;

  constructor(readonly runId: string) {
    super(runId);
  }

  load(events: SimulationEvent[]): void {
    this.events = events;
    this.reset();
  }

  get length(): number {
    return this.events.length;
  }

  get position(): number {
    return this.index;
  }

  get endSimTime(): number {
    return this.events.length ? this.events[this.events.length - 1]!.simTime : 0;
  }

  reset(): void {
    this.state = createWorldState(this.runId);
    this.index = 0;
    this.clock = 0;
    this.changed();
  }

  /** Jump to an event index (re-folds from the start when going backwards). */
  seek(index: number): void {
    const target = Math.max(0, Math.min(this.events.length, index));
    if (target < this.index) {
      this.state = createWorldState(this.runId);
      this.index = 0;
    }
    while (this.index < target) project(this.state, this.events[this.index++]!);
    this.clock = this.index > 0 ? this.events[this.index - 1]!.simTime : 0;
    this.changed();
  }

  play(): void {
    if (this.playing) return;
    this.playing = true;
    this.lastWall = performance.now();
    const tick = () => {
      if (!this.playing) return;
      const now = performance.now();
      this.clock += (now - this.lastWall) * this.speed;
      this.lastWall = now;
      let advanced = false;
      while (this.index < this.events.length && this.events[this.index]!.simTime <= this.clock) {
        project(this.state, this.events[this.index++]!);
        advanced = true;
      }
      // Skip long quiet stretches so replays stay watchable.
      if (!advanced && this.index < this.events.length && this.events[this.index]!.simTime - this.clock > 20_000) this.clock = this.events[this.index]!.simTime - 500;
      if (advanced) this.changed();
      if (this.index >= this.events.length) this.playing = false;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.changed();
  }

  pause(): void {
    this.playing = false;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.changed();
  }

  simNow(): number {
    return this.clock;
  }
}

export function useWorld(store: WorldStoreLike | null): WorldState | null {
  const version = useSyncExternalStore(
    (fn) => (store ? store.subscribe(fn) : () => undefined),
    () => (store ? store.getVersion() : -1),
    () => -1,
  );
  void version;
  return store ? store.getState() : null;
}

/** Re-render periodically (for clocks and interpolated values). */
export function useTicker(ms: number): number {
  return useSyncExternalStore(
    (fn) => {
      const t = setInterval(fn, ms);
      return () => clearInterval(t);
    },
    () => Math.floor(Date.now() / ms),
    () => 0,
  );
}
