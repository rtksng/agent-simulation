import { CHECKPOINT_CHALLENGES, TOURNAMENT_ROUNDS, type ChallengePhase, type ExecutionMode, type RunMode } from '@pixel/shared';

/** Tournament structure and experiment modes (spec §14, §39). */

export interface ModePolicy {
  eliminations: boolean;
  /** Reset agents to their initial memory snapshot before these challenges. */
  resetBefore: (challengeNumber: number) => boolean;
  /** Free society time between challenges (sim minutes; 0 = announce immediately). */
  societyMinutesBetween: number;
  challenges: boolean;
}

export function modePolicy(mode: RunMode, resetBeforeChallenges?: number[]): ModePolicy {
  switch (mode) {
    case 'tournament':
      return { eliminations: true, resetBefore: () => false, societyMinutesBetween: 0, challenges: true };
    case 'non_elimination':
      return { eliminations: false, resetBefore: () => false, societyMinutesBetween: 0, challenges: true };
    case 'independent_challenge':
      return {
        eliminations: false,
        resetBefore: (n) => (resetBeforeChallenges ? resetBeforeChallenges.includes(n) : true),
        societyMinutesBetween: 0,
        challenges: true,
      };
    case 'continuous_society':
      return { eliminations: false, resetBefore: () => false, societyMinutesBetween: 6, challenges: true };
    case 'free_simulation':
      return { eliminations: false, resetBefore: () => false, societyMinutesBetween: 30, challenges: false };
  }
}

export function challengeOrder(order?: number[]): number[] {
  return order && order.length ? [...order] : Array.from({ length: 15 }, (_, i) => i + 1);
}

export function isEliminationCheckpoint(mode: RunMode, challengeNumber: number): boolean {
  return modePolicy(mode).eliminations && CHECKPOINT_CHALLENGES.includes(challengeNumber);
}

export function roundNameFor(challengeNumber: number): string {
  return TOURNAMENT_ROUNDS.find((r) => r.challenges.includes(challengeNumber))?.name ?? 'Custom';
}

export function roundChallengesFor(challengeNumber: number): number[] {
  return TOURNAMENT_ROUNDS.find((r) => r.challenges.includes(challengeNumber))?.challenges ?? [challengeNumber];
}

/** Which instances may start now under parallel / sequential / hybrid execution. */
export class InstanceScheduler {
  private readonly pending: string[];
  private readonly running = new Set<string>();
  private readonly done = new Set<string>();

  constructor(
    private mode: ExecutionMode,
    private maxConcurrent: number,
    instanceIds: string[],
  ) {
    this.pending = [...instanceIds];
  }

  configure(mode: ExecutionMode, maxConcurrent: number): void {
    this.mode = mode;
    this.maxConcurrent = maxConcurrent;
  }

  get capacity(): number {
    if (this.mode === 'parallel') return Number.POSITIVE_INFINITY;
    if (this.mode === 'sequential') return 1;
    return Math.max(1, this.maxConcurrent);
  }

  /** Instances that should start now (removes them from pending and marks them running). */
  next(): string[] {
    const out: string[] = [];
    while (this.pending.length && this.running.size < this.capacity) {
      const id = this.pending.shift()!;
      this.running.add(id);
      out.push(id);
    }
    return out;
  }

  complete(id: string): void {
    if (this.running.delete(id)) this.done.add(id);
  }

  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  get waiting(): string[] {
    return [...this.pending];
  }

  allDone(): boolean {
    return this.pending.length === 0 && this.running.size === 0;
  }
}

// ───────────────────────── Phase machine (docs/07 §2) ─────────────────────────

const TRANSITIONS: Record<ChallengePhase, ChallengePhase[]> = {
  society: ['announced', 'completed'],
  announced: ['negotiating'],
  negotiating: ['teams_locked', 'stalled'],
  stalled: ['negotiating', 'teams_locked'],
  teams_locked: ['executing'],
  executing: ['evaluating'],
  evaluating: ['eliminating', 'dissolving'],
  eliminating: ['dissolving'],
  dissolving: ['society', 'completed'],
  completed: [],
};

export class PhaseMachine {
  private current: ChallengePhase = 'society';

  get phase(): ChallengePhase {
    return this.current;
  }

  can(to: ChallengePhase): boolean {
    return TRANSITIONS[this.current].includes(to);
  }

  transition(to: ChallengePhase): void {
    if (!this.can(to)) throw new Error(`Illegal phase transition ${this.current} → ${to}`);
    this.current = to;
  }

  restore(phase: ChallengePhase): void {
    this.current = phase;
  }
}
