import type { SimulationEvent } from '@pixel/shared';
import type { WorldState } from '@pixel/sim-core';

/** Append-only event log port (docs/04). The server provides a Prisma implementation. */
export interface EventStore {
  append(events: SimulationEvent[]): Promise<void>;
  read(runId: string, fromSeq: number, limit: number): Promise<SimulationEvent[]>;
  lastSeq(runId: string): Promise<number>;
  saveSnapshot(runId: string, seq: number, state: WorldState): Promise<void>;
  latestSnapshot(runId: string, atOrBeforeSeq?: number): Promise<{ seq: number; state: WorldState } | null>;
}

export class InMemoryEventStore implements EventStore {
  private events = new Map<string, SimulationEvent[]>();
  private snapshots = new Map<string, Array<{ seq: number; state: WorldState }>>();

  async append(events: SimulationEvent[]): Promise<void> {
    for (const e of events) {
      const list = this.events.get(e.runId) ?? [];
      if (list.length && list[list.length - 1]!.seq >= e.seq) continue; // idempotent
      list.push(e);
      this.events.set(e.runId, list);
    }
  }

  async read(runId: string, fromSeq: number, limit: number): Promise<SimulationEvent[]> {
    const list = this.events.get(runId) ?? [];
    // seq is 1-based and gap-free, so index = seq - 1.
    const start = Math.max(0, fromSeq - 1);
    return list.slice(start, start + limit);
  }

  async lastSeq(runId: string): Promise<number> {
    const list = this.events.get(runId);
    return list?.length ? list[list.length - 1]!.seq : 0;
  }

  async saveSnapshot(runId: string, seq: number, state: WorldState): Promise<void> {
    const list = this.snapshots.get(runId) ?? [];
    list.push({ seq, state: structuredClone(state) });
    this.snapshots.set(runId, list);
  }

  async latestSnapshot(runId: string, atOrBeforeSeq?: number): Promise<{ seq: number; state: WorldState } | null> {
    const list = (this.snapshots.get(runId) ?? []).filter((s) => atOrBeforeSeq === undefined || s.seq <= atOrBeforeSeq);
    const last = list[list.length - 1];
    return last ? { seq: last.seq, state: structuredClone(last.state) } : null;
  }

  all(runId: string): SimulationEvent[] {
    return [...(this.events.get(runId) ?? [])];
  }
}

/** Format simulated time as a friendly in-world clock: the society day starts at 08:00. */
export function formatSimClock(simTime: number): string {
  const totalMinutes = Math.floor(simTime / 60_000) + 8 * 60;
  const day = Math.floor(totalMinutes / (24 * 60)) + 1;
  const mins = totalMinutes % (24 * 60);
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `Day ${day}, ${hh}:${mm}`;
}
