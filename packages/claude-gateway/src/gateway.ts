import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { contentHash, newId, resolveRoute, type Effort, type ModelTier, type Preset, type RouteName } from '@pixel/shared';
import {
  addUsage,
  BudgetLedger,
  dailyScopeKey,
  estimateRequestCost,
  estimateTokens,
  ZERO_USAGE,
  type PricingTable,
  type TokenUsage,
} from '@pixel/token-management';
import { decideCacheMarkers, PrefixWarmupGate } from './cache-policy';
import { InMemoryRequestStore, type ModelRequestRecord, type RequestStore } from './request-store';
import { abortError, Semaphore, sleep } from './semaphore';
import {
  DEFAULT_GATEWAY_CONFIG,
  supportsServerFallback,
  TransportError,
  type BudgetScopeRef,
  type ClaudeTransport,
  type GatewayConfig,
  type GatewayErrorKind,
  type GatewayFailure,
  type GatewayRequest,
  type GatewayResult,
  type ModelInfo,
  type TransportRequest,
  type TransportResponse,
} from './types';

export interface GatewayLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
}

const silentLogger: GatewayLogger = { info: () => undefined, warn: () => undefined };

export interface ModelVerification {
  tier: ModelTier;
  model: string;
  ok: boolean;
  issues: string[];
  info?: ModelInfo;
}

export interface GatewayDeps {
  config: Partial<GatewayConfig> & Pick<GatewayConfig, 'mode'>;
  pricing: PricingTable;
  ledger?: BudgetLedger;
  transport?: ClaudeTransport;
  store?: RequestStore;
  logger?: GatewayLogger;
  now?: () => number;
  onRecord?: (record: ModelRequestRecord) => void;
}

/**
 * The single gateway to Claude (docs/01-architecture.md §9). Responsibilities: model routing, structured outputs,
 * prompt-cache placement, budget reservation and reconciliation, idempotent deduplication, bounded retries with
 * exponential backoff and rate-limit cool-down, timeouts, cancellation, refusal handling, batch processing and the
 * zero-token mock mode.
 */
export class ClaudeGateway {
  readonly config: GatewayConfig;
  readonly pricing: PricingTable;
  readonly ledger: BudgetLedger;
  readonly store: RequestStore;
  private readonly transport?: ClaudeTransport;
  private readonly semaphore: Semaphore;
  private readonly warmup: PrefixWarmupGate;
  private readonly inFlight = new Map<string, Promise<GatewayResult<unknown>>>();
  private readonly controllers = new Set<AbortController>();
  private readonly logger: GatewayLogger;
  private readonly now: () => number;
  private readonly onRecord?: (record: ModelRequestRecord) => void;
  private cooldownUntil = 0;
  private fallbackDisabled = false;
  private stopped = false;
  private configuredDaily = new Set<string>();

  constructor(deps: GatewayDeps) {
    this.config = { ...DEFAULT_GATEWAY_CONFIG, ...deps.config } as GatewayConfig;
    this.pricing = deps.pricing;
    this.ledger = deps.ledger ?? new BudgetLedger();
    this.store = deps.store ?? new InMemoryRequestStore();
    this.transport = deps.transport;
    this.logger = deps.logger ?? silentLogger;
    this.now = deps.now ?? (() => Date.now());
    this.onRecord = deps.onRecord;
    this.semaphore = new Semaphore(this.config.maxConcurrentRequests);
    this.warmup = new PrefixWarmupGate(5 * 60_000, this.now);
    if (this.config.mode === 'live' && !this.transport) throw new Error('Live mode requires a Claude transport');
  }

  get mode(): 'mock' | 'live' {
    return this.config.mode;
  }

  get activeRequests(): number {
    return this.semaphore.inUse;
  }

  get queuedRequests(): number {
    return this.semaphore.waiting;
  }

  setMaxConcurrency(n: number): void {
    this.semaphore.setCapacity(Math.max(1, n));
  }

  /** Resolve model id, effort and output cap for a route. */
  route(route: RouteName, preset: Preset, opts: { singleModelResearch?: boolean; escalate?: boolean } = {}) {
    const spec = resolveRoute(preset, route, opts);
    return { ...spec, model: this.config.models[spec.tier] };
  }

  /** Abort every in-flight request and refuse new ones until `resume()`. */
  emergencyStop(): void {
    this.stopped = true;
    for (const c of this.controllers) c.abort();
  }

  resume(): void {
    this.stopped = false;
  }

  /** Abort in-flight requests matching a predicate on their idempotency key (stale request cancellation). */
  cancelWhere(predicate: (idempotencyKey: string) => boolean): number {
    let n = 0;
    for (const c of this.controllers) {
      const key = (c as AbortController & { key?: string }).key;
      if (key && predicate(key)) {
        c.abort();
        n++;
      }
    }
    return n;
  }

  async request<T>(req: GatewayRequest<T>): Promise<GatewayResult<T>> {
    const existing = await this.store.get(req.idempotencyKey);
    if (existing && existing.status === 'succeeded') {
      const parsed = req.schema.safeParse(existing.output);
      if (parsed.success) {
        return {
          ok: true,
          output: parsed.data,
          requestId: existing.id,
          model: existing.model,
          usage: existing.usage,
          costUsd: existing.costUsd,
          mock: existing.mock,
          deduplicated: true,
          stopReason: existing.stopReason ?? null,
          latencyMs: existing.latencyMs ?? 0,
        };
      }
    }
    const pending = this.inFlight.get(req.idempotencyKey);
    if (pending) return pending as Promise<GatewayResult<T>>;
    const p = this.execute(req).finally(() => this.inFlight.delete(req.idempotencyKey));
    this.inFlight.set(req.idempotencyKey, p as Promise<GatewayResult<unknown>>);
    return p;
  }

  private async execute<T>(req: GatewayRequest<T>): Promise<GatewayResult<T>> {
    const started = this.now();
    const spec = this.route(req.route, req.preset, { singleModelResearch: req.singleModelResearch, escalate: req.escalate });
    const model = spec.model;
    const requestId = newId('mreq');
    const cpt = this.config.charsPerToken ?? 3.2;
    const format = zodOutputFormat(req.schema as never) as unknown as { schema: Record<string, unknown> };
    const schemaJson = JSON.stringify(format.schema);
    const blockTokens = req.system.map((b) => estimateTokens(b.text, cpt));
    const userTokens = estimateTokens(req.user, cpt) + estimateTokens(schemaJson, cpt);
    const cache = decideCacheMarkers({
      blocks: req.system,
      blockTokens,
      userTokens,
      minCacheableTokens: this.pricing.minCacheableTokens(model),
      expectedFollowups: req.expectedFollowups ?? 0,
      hashPrefix: (t) => contentHash(`${model}|${t}`),
    });
    const maxTokens = req.maxTokensOverride ?? spec.maxTokens;
    const promptHash = contentHash(req.system.map((b) => b.text).join('\u0000') + '\u0001' + req.user + '\u0002' + schemaJson);

    const baseRecord: ModelRequestRecord = {
      id: requestId,
      idempotencyKey: req.idempotencyKey,
      runId: req.runId,
      agentId: req.agentId,
      teamId: req.teamId,
      challengeNumber: req.challengeNumber,
      purpose: req.purpose,
      route: req.route,
      model,
      effort: spec.effort,
      status: 'reserved',
      attempts: 0,
      promptHash,
      promptVersion: req.promptVersion,
      usage: ZERO_USAGE,
      costUsd: 0,
      estimatedMaxUsd: 0,
      pricingVersion: this.pricing.version,
      mock: this.config.mode === 'mock',
      createdAt: new Date(started).toISOString(),
    };

    const fail = async (kind: GatewayErrorKind, message: string, extra: Partial<GatewayFailure> = {}, record: Partial<ModelRequestRecord> = {}): Promise<GatewayFailure> => {
      const rec: ModelRequestRecord = {
        ...baseRecord,
        status: kind === 'budget' ? 'rejected_budget' : kind === 'refusal' ? 'refused' : kind === 'canceled' ? 'canceled' : 'failed',
        error: message,
        completedAt: new Date(this.now()).toISOString(),
        latencyMs: this.now() - started,
        ...record,
      };
      await this.persist(rec);
      return { ok: false, kind, message, requestId, model, costUsd: rec.costUsd, ...extra };
    };

    if (!spec.enabled) return fail('config', `Route ${req.route} is disabled for preset ${req.preset}`);
    const estimatedInput = blockTokens.reduce((a, b) => a + b, 0) + userTokens;
    if (estimatedInput + maxTokens > this.config.maxRequestTokens) {
      return fail('config', `Request too large: ~${estimatedInput} input + ${maxTokens} output tokens exceeds CLAUDE_MAX_REQUEST_TOKENS=${this.config.maxRequestTokens}`);
    }

    // ───────────── Mock mode: zero tokens, clearly labelled ─────────────
    if (this.config.mode === 'mock') {
      if (!req.mockResponse) return fail('config', 'Mock mode requires a mockResponse for every request');
      const [lo, hi] = this.config.mockLatencyMs ?? [0, 0];
      if (hi > 0) {
        try {
          await sleep(lo + Math.floor(Math.random() * Math.max(1, hi - lo)), req.signal);
        } catch {
          return fail('canceled', 'Canceled');
        }
      }
      const output = await req.mockResponse();
      const parsed = req.schema.safeParse(output);
      if (!parsed.success) return fail('schema', `Mock output failed validation: ${parsed.error.message}`);
      const rec: ModelRequestRecord = {
        ...baseRecord,
        model: `mock:${model}`,
        status: 'succeeded',
        attempts: 1,
        output: parsed.data,
        stopReason: 'end_turn',
        completedAt: new Date(this.now()).toISOString(),
        latencyMs: this.now() - started,
      };
      await this.persist(rec);
      return { ok: true, output: parsed.data, requestId, model: rec.model, usage: ZERO_USAGE, costUsd: 0, mock: true, deduplicated: false, stopReason: 'end_turn', latencyMs: rec.latencyMs! };
    }

    // ───────────── Live mode ─────────────
    if (this.stopped) return fail('canceled', 'Emergency stop is active');
    const transport = this.transport!;
    const useFallback = this.config.refusalFallback === 'default' && !this.fallbackDisabled && supportsServerFallback(model);
    const treq: TransportRequest = {
      model,
      maxTokens,
      system: req.system.map((b, i) => ({ text: b.text, cache: cache.markers[i] ? '5m' : undefined })),
      user: req.user,
      effort: spec.effort as Effort,
      outputSchema: format.schema,
      fallbacks: useFallback ? 'default' : undefined,
      stream: req.stream ?? maxTokens > 12_000,
      onTextDelta: req.onTextDelta,
    };

    let prefixTokens = cache.cacheablePrefixTokens;
    let dynamicTokens = cache.dynamicTokens;
    if (estimatedInput > this.config.countTokensThreshold) {
      try {
        const counted = await transport.countTokens(treq);
        const ratio = counted / Math.max(1, estimatedInput);
        prefixTokens = Math.round(prefixTokens * ratio);
        dynamicTokens = counted - prefixTokens;
      } catch (e) {
        this.logger.warn('count_tokens failed; using local estimate', { error: String(e) });
      }
    }
    const estimate = estimateRequestCost(this.pricing, {
      model,
      cacheablePrefixTokens: prefixTokens,
      dynamicTokens,
      maxOutputTokens: maxTokens,
      caching: cache.markers.some(Boolean),
    });
    const conservativeInputUsd = this.pricing.cost(model, { ...ZERO_USAGE, inputTokens: prefixTokens + dynamicTokens }).usd;
    baseRecord.estimatedMaxUsd = estimate.maxUsd;

    const scopes = await this.budgetScopes(req.scopes);
    const reservations: string[] = [];
    const reserve = async () => {
      const r = await this.ledger.reserve(scopes, estimate.maxUsd, this.config.perRequestUsd);
      if (!r.ok) return r;
      reservations.push(r.reservation.id);
      return r;
    };
    const first = await reserve();
    if (!first.ok) {
      return fail('budget', `Budget limit reached for ${first.scope}`, {
        budget: { scope: first.scope, limitUsd: first.limitUsd, spentUsd: first.spentUsd, reservedUsd: first.reservedUsd, neededUsd: first.neededUsd },
      });
    }

    const controller = new AbortController() as AbortController & { key?: string };
    controller.key = req.idempotencyKey;
    const onOuterAbort = () => controller.abort();
    req.signal?.addEventListener('abort', onOuterAbort, { once: true });
    if (req.signal?.aborted) controller.abort();
    this.controllers.add(controller);

    let usage: TokenUsage = ZERO_USAGE;
    let costUsd = 0;
    let indeterminate = false;
    let attempts = 0;
    let repaired = false;
    let user = req.user;
    let releaseSlot: (() => void) | null = null;
    let warmDone: (() => void) | null = null;

    const settle = async () => {
      const [primary, ...extra] = reservations;
      if (primary) await this.ledger.settle(primary, costUsd, { indeterminate });
      for (const r of extra) await this.ledger.release(r);
    };

    try {
      warmDone = await this.warmup.enter(cache.sharedPrefixKey, this.config.warmupWaitMs ?? 20_000);
      releaseSlot = await this.semaphore.acquire(controller.signal);
      await this.persist({ ...baseRecord, status: 'in_flight' });

      for (;;) {
        attempts++;
        const wait = this.cooldownUntil - this.now();
        if (wait > 0) await sleep(wait, controller.signal);
        let response: TransportResponse;
        try {
          response = await transport.create(
            { ...treq, user, meta: { idempotencyKey: req.idempotencyKey, attempt: attempts } },
            { signal: controller.signal, timeoutMs: req.timeoutMs ?? this.config.timeoutMs },
          );
        } catch (raw) {
          const err = raw instanceof TransportError ? raw : new TransportError(isAbort(raw) ? 'aborted' : 'unknown', String(raw));
          if (err.indeterminate) {
            costUsd += conservativeInputUsd;
            indeterminate = true;
          }
          if (err.kind === 'aborted' || controller.signal.aborted) {
            await settle();
            return await fail('canceled', 'Request canceled', {}, { status: indeterminate ? 'indeterminate' : 'canceled', attempts, usage, costUsd });
          }
          if (err.kind === 'bad_request' && treq.fallbacks && !this.fallbackDisabled) {
            // Defensive: if the fallback beta is rejected, continue without it for this process.
            this.fallbackDisabled = true;
            treq.fallbacks = undefined;
            this.logger.warn('Server-side fallback rejected; continuing without it', { error: err.message });
            continue;
          }
          const canRetry = err.retryable && attempts <= this.config.maxRetries;
          if (!canRetry) {
            await settle();
            const kind: GatewayErrorKind =
              err.kind === 'timeout' ? 'timeout' : ['auth', 'permission', 'not_found', 'billing'].includes(err.kind) ? 'config' : 'provider';
            return await fail(kind, `${err.kind}: ${err.message}`, {}, { status: indeterminate ? 'indeterminate' : 'failed', attempts, usage, costUsd });
          }
          const delay = this.backoffMs(attempts, err.retryAfterMs);
          if (err.kind === 'rate_limit' || err.kind === 'overloaded') this.cooldownUntil = Math.max(this.cooldownUntil, this.now() + delay);
          if (indeterminate) {
            // The previous attempt may have been billed: reserve again before retrying.
            const again = await reserve();
            if (!again.ok) {
              await settle();
              return await fail('budget', `Budget limit reached for ${again.scope} during retry`, {
                budget: { scope: again.scope, limitUsd: again.limitUsd, spentUsd: again.spentUsd, reservedUsd: again.reservedUsd, neededUsd: again.neededUsd },
              }, { status: 'indeterminate', attempts, usage, costUsd });
            }
          }
          this.logger.warn('Retrying Claude request', { attempt: attempts, kind: err.kind, delayMs: delay });
          await sleep(delay, controller.signal);
          continue;
        }

        warmDone?.();
        warmDone = null;
        const charge = this.costOf(response);
        costUsd += charge.usd;
        usage = addUsage(usage, charge.usage);

        if (response.stopReason === 'refusal') {
          await settle();
          return await fail('refusal', `Declined (${response.refusalCategory ?? 'no category'})`, { refusalCategory: response.refusalCategory ?? null }, {
            status: 'refused',
            attempts,
            usage,
            costUsd,
            stopReason: 'refusal',
            model: response.model,
          });
        }

        const parsed = parseStructured(response.text, req.schema);
        if (parsed.ok) {
          const rec: ModelRequestRecord = {
            ...baseRecord,
            model: response.model || model,
            status: 'succeeded',
            attempts,
            output: parsed.value,
            stopReason: response.stopReason,
            usage,
            costUsd,
            completedAt: new Date(this.now()).toISOString(),
            latencyMs: this.now() - started,
          };
          await settle();
          await this.persist(rec); // persisted before the caller executes anything that depends on it
          return {
            ok: true,
            output: parsed.value,
            requestId,
            model: rec.model,
            usage,
            costUsd,
            mock: false,
            deduplicated: false,
            stopReason: response.stopReason,
            latencyMs: rec.latencyMs!,
          };
        }
        if (!repaired && attempts <= this.config.maxRetries) {
          // One bounded repair attempt with the validation feedback.
          repaired = true;
          const again = await reserve();
          if (!again.ok) {
            await settle();
            return await fail('schema', `Invalid output and no budget for a repair attempt: ${parsed.error}`, {}, { attempts, usage, costUsd, stopReason: response.stopReason });
          }
          user = `${req.user}\n\n<validation_feedback>Your previous reply could not be used: ${parsed.error}. Reply again with valid JSON matching the schema.</validation_feedback>`;
          continue;
        }
        await settle();
        return await fail('schema', `Output failed validation: ${parsed.error}`, {}, { attempts, usage, costUsd, stopReason: response.stopReason });
      }
    } catch (e) {
      await settle();
      const aborted = isAbort(e) || controller.signal.aborted;
      return fail(aborted ? 'canceled' : 'provider', aborted ? 'Request canceled' : String(e), {}, {
        status: aborted ? (indeterminate ? 'indeterminate' : 'canceled') : 'failed',
        attempts,
        usage,
        costUsd,
      });
    } finally {
      warmDone?.();
      releaseSlot?.();
      this.controllers.delete(controller);
      req.signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  /** Submit many independent requests through the Message Batches API (50% price, asynchronous). */
  async runBatch<T>(requests: Array<GatewayRequest<T>>, opts: { pollMs?: number; signal?: AbortSignal; maxWaitMs?: number } = {}): Promise<Map<string, GatewayResult<T>>> {
    const results = new Map<string, GatewayResult<T>>();
    if (this.config.mode === 'mock' || requests.length === 0) {
      for (const r of requests) results.set(r.idempotencyKey, await this.request(r));
      return results;
    }
    const transport = this.transport!;
    const pending: Array<{ req: GatewayRequest<T>; reservation: string; model: string; requestId: string; started: number }> = [];
    const items: Array<{ customId: string; request: TransportRequest }> = [];
    for (const req of requests) {
      const done = await this.store.get(req.idempotencyKey);
      if (done?.status === 'succeeded') {
        results.set(req.idempotencyKey, await this.request(req));
        continue;
      }
      const spec = this.route(req.route, req.preset, { singleModelResearch: req.singleModelResearch });
      const format = zodOutputFormat(req.schema as never) as unknown as { schema: Record<string, unknown> };
      const inputTokens = req.system.reduce((a, b) => a + estimateTokens(b.text), 0) + estimateTokens(req.user) + estimateTokens(JSON.stringify(format.schema));
      const est = estimateRequestCost(this.pricing, { model: spec.model, cacheablePrefixTokens: 0, dynamicTokens: inputTokens, maxOutputTokens: spec.maxTokens, caching: false, batch: true });
      const scopes = await this.budgetScopes(req.scopes);
      const r = await this.ledger.reserve(scopes, est.maxUsd, this.config.perRequestUsd);
      if (!r.ok) {
        results.set(req.idempotencyKey, { ok: false, kind: 'budget', message: `Budget limit reached for ${r.scope}`, requestId: '', model: spec.model, costUsd: 0 });
        continue;
      }
      const customId = `b${items.length}_${contentHash(req.idempotencyKey)}`;
      items.push({
        customId,
        request: { model: spec.model, maxTokens: spec.maxTokens, system: req.system.map((b) => ({ text: b.text })), user: req.user, effort: spec.effort, outputSchema: format.schema },
      });
      pending.push({ req, reservation: r.reservation.id, model: spec.model, requestId: newId('mreq'), started: this.now() });
    }
    if (items.length === 0) return results;
    const batchId = await transport.createBatch(items);
    const deadline = this.now() + (opts.maxWaitMs ?? 24 * 3600_000);
    for (;;) {
      const status = await transport.getBatch(batchId);
      if (status.status === 'ended') break;
      if (this.now() > deadline) throw new Error(`Batch ${batchId} did not finish in time`);
      await sleep(opts.pollMs ?? 30_000, opts.signal);
    }
    const byCustom = new Map((await transport.batchResults(batchId)).map((r) => [r.customId, r]));
    for (let i = 0; i < pending.length; i++) {
      const p = pending[i]!;
      const item = byCustom.get(items[i]!.customId);
      const base: ModelRequestRecord = {
        id: p.requestId,
        idempotencyKey: p.req.idempotencyKey,
        runId: p.req.runId,
        agentId: p.req.agentId,
        teamId: p.req.teamId,
        challengeNumber: p.req.challengeNumber,
        purpose: p.req.purpose,
        route: p.req.route,
        model: p.model,
        status: 'failed',
        attempts: 1,
        promptHash: contentHash(p.req.user),
        promptVersion: p.req.promptVersion,
        usage: ZERO_USAGE,
        costUsd: 0,
        estimatedMaxUsd: 0,
        pricingVersion: this.pricing.version,
        mock: false,
        batchId,
        createdAt: new Date(p.started).toISOString(),
        completedAt: new Date(this.now()).toISOString(),
      };
      if (!item?.ok || !item.response) {
        await this.ledger.settle(p.reservation, 0);
        await this.persist({ ...base, error: item?.error ?? 'missing result' });
        results.set(p.req.idempotencyKey, { ok: false, kind: 'provider', message: item?.error ?? 'missing batch result', requestId: p.requestId, model: p.model, costUsd: 0 });
        continue;
      }
      const cost = this.pricing.cost(item.response.model || p.model, item.response.usage, { batch: true }).usd;
      await this.ledger.settle(p.reservation, cost);
      const parsed = parseStructured(item.response.text, p.req.schema);
      if (item.response.stopReason === 'refusal' || !parsed.ok) {
        const kind: GatewayErrorKind = item.response.stopReason === 'refusal' ? 'refusal' : 'schema';
        await this.persist({ ...base, status: kind === 'refusal' ? 'refused' : 'failed', usage: item.response.usage, costUsd: cost, error: parsed.ok ? 'refusal' : parsed.error });
        results.set(p.req.idempotencyKey, { ok: false, kind, message: parsed.ok ? 'refused' : parsed.error, requestId: p.requestId, model: p.model, costUsd: cost });
        continue;
      }
      await this.persist({ ...base, status: 'succeeded', output: parsed.value, usage: item.response.usage, costUsd: cost, stopReason: item.response.stopReason });
      results.set(p.req.idempotencyKey, {
        ok: true,
        output: parsed.value,
        requestId: p.requestId,
        model: item.response.model || p.model,
        usage: item.response.usage,
        costUsd: cost,
        mock: false,
        deduplicated: false,
        stopReason: item.response.stopReason,
        latencyMs: this.now() - p.started,
      });
    }
    return results;
  }

  /** Confirm configured models exist and support what the routes need (Models API). */
  async verifyModels(requiredEfforts: Partial<Record<ModelTier, Effort[]>> = {}): Promise<ModelVerification[]> {
    const out: ModelVerification[] = [];
    for (const tier of ['fast', 'primary', 'evaluator'] as ModelTier[]) {
      const model = this.config.models[tier];
      if (this.config.mode === 'mock' || !this.transport) {
        out.push({ tier, model, ok: true, issues: ['mock mode: not verified against the Models API'] });
        continue;
      }
      try {
        const info = await this.transport.retrieveModel(model);
        const issues: string[] = [];
        const caps = (info.capabilities ?? {}) as Record<string, Record<string, unknown>>;
        if (caps.structured_outputs && (caps.structured_outputs as { supported?: boolean }).supported === false) issues.push('structured outputs not supported');
        for (const effort of requiredEfforts[tier] ?? []) {
          const e = caps.effort as Record<string, { supported?: boolean }> | undefined;
          if (e && e[effort] && e[effort]!.supported === false) issues.push(`effort ${effort} not supported`);
        }
        if (!this.pricing.knows(model)) issues.push('no price configured for this model (costs will be estimated conservatively)');
        out.push({ tier, model, ok: issues.filter((i) => !i.startsWith('no price')).length === 0, issues, info });
      } catch (e) {
        out.push({ tier, model, ok: false, issues: [e instanceof Error ? e.message : String(e)] });
      }
    }
    return out;
  }

  private async budgetScopes(scopes: BudgetScopeRef[]): Promise<BudgetScopeRef[]> {
    const all = [...scopes];
    if (this.config.dailyUsd !== undefined) {
      const key = dailyScopeKey(new Date(this.now()));
      if (!this.configuredDaily.has(key)) {
        const existing = await this.ledger.scope(key);
        if (!existing) await this.ledger.configureScope(key, 'daily', this.config.dailyUsd);
        this.configuredDaily.add(key);
      }
      all.push({ key, kind: 'daily' });
    }
    return all;
  }

  private costOf(res: TransportResponse): { usd: number; usage: TokenUsage } {
    if (res.iterations && res.iterations.length) {
      let usd = 0;
      let usage = ZERO_USAGE;
      for (const it of res.iterations) {
        const c = this.pricing.cost(it.model, it.usage);
        if (c.unknownModel) this.logger.warn('Unknown model in usage iterations; priced conservatively', { model: it.model });
        usd += c.usd;
        usage = addUsage(usage, it.usage);
      }
      return { usd, usage };
    }
    const c = this.pricing.cost(res.model, res.usage);
    if (c.unknownModel) this.logger.warn('Unknown model in usage; priced conservatively', { model: res.model });
    return { usd: c.usd, usage: res.usage };
  }

  private backoffMs(attempt: number, retryAfterMs?: number): number {
    const base = this.config.backoffBaseMs ?? 1000;
    const exp = Math.min(30_000, base * 2 ** (attempt - 1));
    const jitter = exp * 0.3 * Math.random();
    return Math.max(retryAfterMs ?? 0, Math.round(exp + jitter));
  }

  private async persist(record: ModelRequestRecord): Promise<void> {
    await this.store.upsert(record);
    this.onRecord?.(record);
  }
}

function isAbort(e: unknown): boolean {
  return e instanceof Error && (e.name === 'AbortError' || e.message === abortError().message);
}

export function parseStructured<T>(text: string, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } }):
  | { ok: true; value: T }
  | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return { ok: false, error: 'response was not JSON' };
    try {
      json = JSON.parse(text.slice(start, end + 1));
    } catch {
      return { ok: false, error: 'response was not valid JSON (possibly truncated)' };
    }
  }
  const r = schema.safeParse(json);
  if (r.success) return { ok: true, value: r.data };
  const issues = r.error.issues
    .slice(0, 5)
    .map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`)
    .join('; ');
  return { ok: false, error: issues };
}
