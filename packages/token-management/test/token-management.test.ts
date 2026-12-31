import { describe, expect, it } from 'vitest';
import {
  BudgetLedger,
  InMemoryLedgerStore,
  defaultPricingTable,
  estimateRequestCost,
  estimateTournament,
  estimateWithRemaining,
} from '@pixel/token-management';

const pricing = defaultPricingTable();
const models = { fast: 'claude-haiku-5-5', primary: 'claude-sonnet-5-5', evaluator: 'claude-opus-5-5' };

describe('PricingTable', () => {
  it('prices every usage component (cache write 5m/1h, cache read, output)', () => {
    const { usd } = pricing.cost('claude-sonnet-5-5', {
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheWrite5mTokens: 1_000_000,
      cacheWrite1hTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
    });
    expect(usd).toBeCloseTo(2 + 10 + 2.5 + 4 + 0.1, 6);
  });

  it('applies the batch discount', () => {
    const u = { inputTokens: 1_000_000, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 };
    expect(pricing.cost('claude-opus-5-5', u, { batch: true }).usd).toBeCloseTo(2, 6);
  });

  it('switches Haiku to the long-prompt tier above 100K prompt tokens', () => {
    const small = pricing.cost('claude-haiku-5-5', { inputTokens: 100_000, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 });
    const large = pricing.cost('claude-haiku-5-5', { inputTokens: 100_001, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 });
    expect(small.usd).toBeCloseTo(0.01, 6);
    expect(large.usd).toBeCloseTo(0.0500005, 6);
  });

  it('prices unknown models conservatively and flags them', () => {
    const r = pricing.cost('claude-unknown-9', { inputTokens: 1_000_000, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 });
    expect(r.unknownModel).toBe(true);
    expect(r.usd).toBeGreaterThanOrEqual(5);
  });

  it('worst-case request estimate covers cache writes and the full output budget', () => {
    const { maxUsd, expectedUsd } = estimateRequestCost(pricing, {
      model: 'claude-sonnet-5-5',
      cacheablePrefixTokens: 2000,
      dynamicTokens: 1000,
      maxOutputTokens: 1500,
      caching: true,
    });
    expect(maxUsd).toBeCloseTo((2000 * 2.5 + 1000 * 2 + 1500 * 10) / 1e6, 9);
    expect(expectedUsd).toBeLessThan(maxUsd);
  });
});

describe('BudgetLedger', () => {
  it('reserves across scopes and refuses when any limit would be exceeded', async () => {
    const ledger = new BudgetLedger(new InMemoryLedgerStore());
    await ledger.configureScope('tournament:r', 'tournament', 1.0);
    await ledger.configureScope('agent:r:a', 'agent', 0.3);
    const scopes = [
      { key: 'tournament:r', kind: 'tournament' as const },
      { key: 'agent:r:a', kind: 'agent' as const },
    ];
    const a = await ledger.reserve(scopes, 0.2);
    expect(a.ok).toBe(true);
    const b = await ledger.reserve(scopes, 0.2);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.scope).toBe('agent:r:a');
    if (a.ok) await ledger.settle(a.reservation.id, 0.05);
    const s = await ledger.scope('agent:r:a');
    expect(s?.spentUsd).toBeCloseTo(0.05);
    expect(s?.reservedUsd).toBeCloseTo(0);
  });

  it('prevents parallel reservations from collectively exceeding the limit', async () => {
    const ledger = new BudgetLedger(new InMemoryLedgerStore());
    await ledger.configureScope('tournament:r', 'tournament', 1.0);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.15)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(6);
    const s = await ledger.scope('tournament:r');
    expect(s!.reservedUsd).toBeLessThanOrEqual(1.0 + 1e-9);
  });

  it('enforces the per-request cap and supports release and limit changes', async () => {
    const warnings: number[] = [];
    const ledger = new BudgetLedger(new InMemoryLedgerStore(), { onWarning: (_s, pct) => warnings.push(pct) });
    await ledger.configureScope('tournament:r', 'tournament', 1.0);
    const big = await ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.5, 0.3);
    expect(big.ok).toBe(false);
    const r = await ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.25);
    if (!r.ok) throw new Error('expected ok');
    await ledger.release(r.reservation.id);
    expect((await ledger.scope('tournament:r'))!.reservedUsd).toBe(0);
    const r2 = await ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.9);
    if (!r2.ok) throw new Error('expected ok');
    await ledger.settle(r2.reservation.id, 0.9);
    expect(warnings.length).toBeGreaterThan(0);
    const blocked = await ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.2);
    expect(blocked.ok).toBe(false);
    await ledger.setLimit('tournament:r', 2.0);
    expect((await ledger.reserve([{ key: 'tournament:r', kind: 'tournament' }], 0.2)).ok).toBe(true);
  });
});

describe('Tournament estimator', () => {
  it('produces ordered low/expected/high estimates within the default $50 budget for balanced', () => {
    const e = estimateTournament({ preset: 'balanced', pricing, models, includePersonas: true, personaBatch: true });
    expect(e.low).toBeLessThan(e.expected);
    expect(e.expected).toBeLessThan(e.high);
    expect(e.expected).toBeLessThan(50);
    expect(e.byRoute.challenge_step!.calls).toBeGreaterThan(0);
  });

  it('economy is cheaper than balanced, research is more expensive', () => {
    const eco = estimateTournament({ preset: 'economy', pricing, models });
    const bal = estimateTournament({ preset: 'balanced', pricing, models });
    const res = estimateTournament({ preset: 'research', pricing, models });
    expect(eco.expected).toBeLessThan(bal.expected);
    expect(res.expected).toBeGreaterThan(bal.expected);
  });

  it('computes the remaining estimate from a challenge index', () => {
    const e = estimateWithRemaining({ preset: 'balanced', pricing, models }, 14);
    expect(e.remaining!.expected).toBeLessThan(e.expected);
    expect(e.remaining!.expected).toBeGreaterThan(0);
  });
});
