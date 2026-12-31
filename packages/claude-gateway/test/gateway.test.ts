import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ClaudeGateway,
  TransportError,
  decideCacheMarkers,
  type ClaudeTransport,
  type GatewayRequest,
  type TransportRequest,
  type TransportResponse,
} from '@pixel/claude-gateway';
import { BudgetLedger, InMemoryLedgerStore, defaultPricingTable } from '@pixel/token-management';

const Out = z.object({ answer: z.string() });
type OutT = z.infer<typeof Out>;

class FakeTransport implements ClaudeTransport {
  calls: TransportRequest[] = [];
  script: Array<(req: TransportRequest) => TransportResponse | Promise<TransportResponse>> = [];
  async create(req: TransportRequest): Promise<TransportResponse> {
    this.calls.push(req);
    const step = this.script.shift();
    if (!step) return ok('{"answer":"default"}');
    return step(req);
  }
  async countTokens(): Promise<number> {
    return 100;
  }
  async retrieveModel(id: string) {
    return { id, capabilities: { structured_outputs: { supported: true }, effort: { low: { supported: true } } } };
  }
  async createBatch(): Promise<string> {
    return 'batch_1';
  }
  async getBatch() {
    return { id: 'batch_1', status: 'ended' as const, counts: { processing: 0, succeeded: 1, errored: 0, canceled: 0, expired: 0 } };
  }
  async batchResults() {
    return [];
  }
}

function ok(text: string, extra: Partial<TransportResponse> = {}): TransportResponse {
  return {
    id: 'msg_1',
    model: 'claude-sonnet-5-5',
    stopReason: 'end_turn',
    text,
    usage: { inputTokens: 1000, outputTokens: 200, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 },
    ...extra,
  };
}

function makeGateway(transport: FakeTransport, limitUsd = 10) {
  const ledger = new BudgetLedger(new InMemoryLedgerStore());
  void ledger.configureScope('tournament:r1', 'tournament', limitUsd);
  const gw = new ClaudeGateway({
    config: { mode: 'live', maxRetries: 2, backoffBaseMs: 1, warmupWaitMs: 10 },
    pricing: defaultPricingTable(),
    ledger,
    transport,
  });
  return { gw, ledger };
}

function req(key: string, overrides: Partial<GatewayRequest<OutT>> = {}): GatewayRequest<OutT> {
  return {
    idempotencyKey: key,
    purpose: 'decision',
    route: 'negotiation',
    preset: 'balanced',
    runId: 'r1',
    agentId: 'agt_a',
    scopes: [{ key: 'tournament:r1', kind: 'tournament' }],
    system: [
      { text: 'core rules '.repeat(300), cache: 'shared' },
      { text: 'agent persona '.repeat(80), cache: 'agent' },
    ],
    user: 'What now?',
    schema: Out,
    promptVersion: 'test-v1',
    expectedFollowups: 1,
    ...overrides,
  };
}

describe('ClaudeGateway (live, fake transport)', () => {
  it('routes, sends structured output + effort without sampling params, and records usage and cost', async () => {
    const t = new FakeTransport();
    t.script.push(() => ok('{"answer":"yes"}'));
    const { gw, ledger } = makeGateway(t);
    const r = await gw.request(req('k1'));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output.answer).toBe('yes');
    const sent = t.calls[0]!;
    expect(sent.model).toBe('claude-sonnet-5-5');
    expect(sent.effort).toBe('low');
    expect(sent.outputSchema).toBeDefined();
    expect(JSON.stringify(sent)).not.toMatch(/temperature|top_p|top_k/);
    expect(sent.system[0]!.cache).toBe('5m');
    expect(sent.fallbacks).toBe('default');
    expect(r.costUsd).toBeCloseTo((1000 * 2 + 200 * 10) / 1e6, 9);
    const scope = await ledger.scope('tournament:r1');
    expect(scope!.spentUsd).toBeCloseTo(r.costUsd, 9);
    expect(scope!.reservedUsd).toBeCloseTo(0, 9);
  });

  it('deduplicates by idempotency key (no second provider call)', async () => {
    const t = new FakeTransport();
    t.script.push(() => ok('{"answer":"once"}'));
    const { gw } = makeGateway(t);
    const [a, b] = await Promise.all([gw.request(req('same')), gw.request(req('same'))]);
    const c = await gw.request(req('same'));
    expect(t.calls).toHaveLength(1);
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (c.ok) expect(c.deduplicated).toBe(true);
  });

  it('retries rate limits with backoff and succeeds', async () => {
    const t = new FakeTransport();
    t.script.push(() => {
      throw new TransportError('rate_limit', 'slow down', 429, 5);
    });
    t.script.push(() => ok('{"answer":"after retry"}'));
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-rl'));
    expect(r.ok).toBe(true);
    expect(t.calls).toHaveLength(2);
  });

  it('stops after the bounded number of retries', async () => {
    const t = new FakeTransport();
    for (let i = 0; i < 5; i++)
      t.script.push(() => {
        throw new TransportError('overloaded', 'busy', 529);
      });
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-ov'));
    expect(r.ok).toBe(false);
    expect(t.calls).toHaveLength(3); // 1 + maxRetries(2)
    if (!r.ok) expect(r.kind).toBe('provider');
  });

  it('charges indeterminate timeouts conservatively', async () => {
    const t = new FakeTransport();
    t.script.push(() => {
      throw new TransportError('timeout', 'timed out');
    });
    t.script.push(() => ok('{"answer":"ok"}'));
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-to'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.costUsd).toBeGreaterThan((1000 * 2 + 200 * 10) / 1e6);
  });

  it('handles refusals before reading content', async () => {
    const t = new FakeTransport();
    t.script.push(() => ok('', { stopReason: 'refusal', refusalCategory: 'general_harms' }));
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-ref'));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe('refusal');
      expect(r.refusalCategory).toBe('general_harms');
    }
  });

  it('makes exactly one repair attempt for invalid output', async () => {
    const t = new FakeTransport();
    t.script.push(() => ok('{"wrong":1}'));
    t.script.push(() => ok('{"still":"wrong"}'));
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-bad'));
    expect(r.ok).toBe(false);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]!.user).toContain('validation_feedback');
  });

  it('bills server-side fallback attempts from usage iterations', async () => {
    const t = new FakeTransport();
    t.script.push(() =>
      ok('{"answer":"fallback"}', {
        model: 'claude-sonnet-5',
        iterations: [
          { model: 'claude-sonnet-5-5', type: 'message', usage: { inputTokens: 1000, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 } },
          { model: 'claude-sonnet-5', type: 'fallback_message', usage: { inputTokens: 1000, outputTokens: 100, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 } },
        ],
      }),
    );
    const { gw } = makeGateway(t);
    const r = await gw.request(req('k-fb'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.costUsd).toBeCloseTo((1000 * 2 + 1000 * 2 + 100 * 10) / 1e6, 9);
  });

  it('refuses to dispatch when the budget cannot cover the worst case', async () => {
    const t = new FakeTransport();
    const { gw } = makeGateway(t, 0.001);
    const r = await gw.request(req('k-budget'));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe('budget');
      expect(r.budget?.scope).toBe('tournament:r1');
    }
    expect(t.calls).toHaveLength(0);
  });

  it('cancels in-flight requests on emergency stop', async () => {
    const t = new FakeTransport();
    t.script.push(
      (r) =>
        new Promise((_res, rej) => {
          setTimeout(() => rej(new TransportError('aborted', 'aborted')), 50);
          void r;
        }),
    );
    const { gw } = makeGateway(t);
    const p = gw.request(req('k-stop'));
    setTimeout(() => gw.emergencyStop(), 5);
    const r = await p;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('canceled');
    const after = await gw.request(req('k-after'));
    expect(after.ok).toBe(false);
  });

  it('verifies models through the Models API', async () => {
    const t = new FakeTransport();
    const { gw } = makeGateway(t);
    const report = await gw.verifyModels({ primary: ['low'] });
    expect(report.map((m) => m.model)).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']);
    expect(report.every((m) => m.ok)).toBe(true);
  });
});

describe('ClaudeGateway (mock mode)', () => {
  it('uses the mock responder, costs nothing and labels the record', async () => {
    const gw = new ClaudeGateway({ config: { mode: 'mock', mockLatencyMs: [0, 0] }, pricing: defaultPricingTable() });
    const r = await gw.request(req('m1', { mockResponse: () => ({ answer: 'mocked' }) }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.mock).toBe(true);
      expect(r.costUsd).toBe(0);
      expect(r.model.startsWith('mock:')).toBe(true);
    }
  });
});

describe('cache policy', () => {
  it('never marks prefixes below the minimum and only marks agent blocks when reuse is expected', () => {
    const blocks = [
      { text: 'a', cache: 'shared' as const },
      { text: 'b', cache: 'agent' as const },
    ];
    const short = decideCacheMarkers({ blocks, blockTokens: [100, 100], userTokens: 50, minCacheableTokens: 512, expectedFollowups: 1, hashPrefix: (s) => s });
    expect(short.markers).toEqual([false, false]);
    const noReuse = decideCacheMarkers({ blocks, blockTokens: [600, 300], userTokens: 50, minCacheableTokens: 512, expectedFollowups: 0, hashPrefix: (s) => s });
    expect(noReuse.markers).toEqual([true, false]);
    const reuse = decideCacheMarkers({ blocks, blockTokens: [600, 300], userTokens: 50, minCacheableTokens: 512, expectedFollowups: 2, hashPrefix: (s) => s });
    expect(reuse.markers).toEqual([true, true]);
    expect(reuse.cacheablePrefixTokens).toBe(900);
  });
});
