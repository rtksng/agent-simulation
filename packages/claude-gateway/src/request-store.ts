import type { TokenUsage } from '@pixel/token-management';
import { ZERO_USAGE, type PricingTable } from '@pixel/token-management';
import type { UsageBucket, UsageSummary } from '@pixel/shared';

export type ModelRequestStatus =
  | 'reserved'
  | 'in_flight'
  | 'succeeded'
  | 'failed'
  | 'refused'
  | 'canceled'
  | 'indeterminate'
  | 'rejected_budget';

export interface ModelRequestRecord {
  id: string;
  idempotencyKey: string;
  runId?: string;
  agentId?: string;
  teamId?: string;
  challengeNumber?: number;
  purpose: string;
  route: string;
  model: string;
  effort?: string;
  status: ModelRequestStatus;
  attempts: number;
  promptHash: string;
  promptVersion: string;
  output?: unknown;
  stopReason?: string | null;
  usage: TokenUsage;
  costUsd: number;
  estimatedMaxUsd: number;
  pricingVersion: string;
  latencyMs?: number;
  error?: string;
  mock: boolean;
  batchId?: string;
  createdAt: string;
  completedAt?: string;
}

/** Persistence port for requests: idempotency, persisted outputs and usage. */
export interface RequestStore {
  get(idempotencyKey: string): Promise<ModelRequestRecord | undefined>;
  upsert(record: ModelRequestRecord): Promise<void>;
  list(filter?: { runId?: string }): Promise<ModelRequestRecord[]>;
}

export class InMemoryRequestStore implements RequestStore {
  private byKey = new Map<string, ModelRequestRecord>();

  async get(idempotencyKey: string): Promise<ModelRequestRecord | undefined> {
    const r = this.byKey.get(idempotencyKey);
    return r ? { ...r } : undefined;
  }

  async upsert(record: ModelRequestRecord): Promise<void> {
    this.byKey.set(record.idempotencyKey, { ...record });
  }

  async list(filter?: { runId?: string }): Promise<ModelRequestRecord[]> {
    return [...this.byKey.values()].filter((r) => !filter?.runId || r.runId === filter.runId).map((r) => ({ ...r }));
  }
}

function emptyBucket(): UsageBucket {
  return { requests: 0, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, costUsd: 0 };
}

function add(bucket: UsageBucket, r: ModelRequestRecord): void {
  bucket.requests += 1;
  bucket.inputTokens += r.usage.inputTokens;
  bucket.outputTokens += r.usage.outputTokens;
  bucket.cacheWriteTokens += r.usage.cacheWrite5mTokens + r.usage.cacheWrite1hTokens;
  bucket.cacheReadTokens += r.usage.cacheReadTokens;
  bucket.costUsd += r.costUsd;
}

/** Aggregate request records into the dashboard summary (docs/06 §10). */
export function summarizeUsage(
  runId: string,
  records: ModelRequestRecord[],
  pricing: PricingTable,
  budgets: UsageSummary['budgets'],
  estimatedRemainingUsd: number | null,
): UsageSummary {
  const totals = { ...emptyBucket(), mockRequests: 0, refusals: 0, failures: 0 };
  const byModel: Record<string, UsageBucket> = {};
  const byAgent: Record<string, UsageBucket> = {};
  const byTeam: Record<string, UsageBucket> = {};
  const byChallenge: Record<string, UsageBucket> = {};
  const byPurpose: Record<string, UsageBucket> = {};
  let cacheSavings = 0;
  let batchSavings = 0;
  for (const r of records) {
    if (r.status === 'rejected_budget') continue;
    add(totals, r);
    if (r.mock) totals.mockRequests++;
    if (r.status === 'refused') totals.refusals++;
    if (r.status === 'failed' || r.status === 'indeterminate') totals.failures++;
    add((byModel[r.model] ??= emptyBucket()), r);
    if (r.agentId) add((byAgent[r.agentId] ??= emptyBucket()), r);
    if (r.teamId) add((byTeam[r.teamId] ??= emptyBucket()), r);
    if (r.challengeNumber !== undefined) add((byChallenge[String(r.challengeNumber)] ??= emptyBucket()), r);
    add((byPurpose[r.route] ??= emptyBucket()), r);
    if (!r.mock && r.usage !== ZERO_USAGE) {
      cacheSavings += Math.max(0, pricing.costWithoutCacheReads(r.model, r.usage) - pricing.cost(r.model, r.usage).usd);
      if (r.batchId) batchSavings += pricing.cost(r.model, r.usage).usd - r.costUsd;
    }
  }
  const tournament = budgets.find((b) => b.scope.startsWith('tournament:'));
  return {
    runId,
    pricingVersion: pricing.version,
    totals,
    byModel,
    byAgent,
    byTeam,
    byChallenge,
    byPurpose,
    budgets,
    remainingBudgetUsd: tournament && tournament.limitUsd !== null ? Math.max(0, tournament.limitUsd - tournament.spentUsd - tournament.reservedUsd) : null,
    estimatedRemainingUsd,
    savings: { cacheUsd: Math.round(cacheSavings * 10_000) / 10_000, batchUsd: Math.round(Math.max(0, batchSavings) * 10_000) / 10_000 },
  };
}

export function usageCsv(records: ModelRequestRecord[]): string {
  const header = [
    'createdAt',
    'id',
    'runId',
    'agentId',
    'teamId',
    'challengeNumber',
    'route',
    'purpose',
    'model',
    'effort',
    'status',
    'attempts',
    'inputTokens',
    'outputTokens',
    'cacheWrite5mTokens',
    'cacheWrite1hTokens',
    'cacheReadTokens',
    'costUsd',
    'pricingVersion',
    'latencyMs',
    'mock',
  ];
  const esc = (v: unknown) => {
    const s = v === undefined || v === null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = records.map((r) =>
    [
      r.createdAt,
      r.id,
      r.runId,
      r.agentId,
      r.teamId,
      r.challengeNumber,
      r.route,
      r.purpose,
      r.model,
      r.effort,
      r.status,
      r.attempts,
      r.usage.inputTokens,
      r.usage.outputTokens,
      r.usage.cacheWrite5mTokens,
      r.usage.cacheWrite1hTokens,
      r.usage.cacheReadTokens,
      r.costUsd.toFixed(6),
      r.pricingVersion,
      r.latencyMs,
      r.mock,
    ]
      .map(esc)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n') + '\n';
}
