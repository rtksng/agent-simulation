import type { RunStatusDto } from './api';
import type { SimulationEvent } from './events';

/** Socket.IO protocol for namespace `/sim` (docs/03-api-contract.md §8). */

export const WS_NAMESPACE = '/sim';

export interface ClientToServerEvents {
  'run:subscribe': (payload: { runId: string; sinceSeq?: number }) => void;
  'run:unsubscribe': (payload: { runId: string }) => void;
}

export interface UsageTicker {
  runId: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  remainingBudgetUsd: number | null;
  inFlight: number;
  mock: boolean;
}

export interface ServerToClientEvents {
  'sim:events': (payload: { runId: string; events: SimulationEvent[] }) => void;
  'sim:status': (payload: RunStatusDto) => void;
  'sim:usage': (payload: UsageTicker) => void;
  'sim:alert': (payload: { runId: string; level: 'info' | 'warning' | 'error'; code: string; message: string }) => void;
}
