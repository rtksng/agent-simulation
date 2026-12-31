import fs from 'node:fs';
import path from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AnthropicTransport, ClaudeGateway, type ClaudeTransport, type ModelRequestRecord } from '@pixel/claude-gateway';

export type ModelRecordListener = (record: ModelRequestRecord) => void;
import { BudgetLedger, defaultPricingTable, pricingFromJson, type PricingTable, type ScopeState } from '@pixel/token-management';
import { APP_CONFIG, type AppConfig } from '../config';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';
import { QueueTransport } from '../queue/queue-transport';

export type GatewayMode = 'mock' | 'live';

/**
 * Owns the Claude gateways (one mock, one live, created lazily) sharing a single budget ledger and request store, so
 * budgets and idempotency are global to the server. The API key never leaves this process.
 */
@Injectable()
export class GatewayService {
  private readonly logger = new Logger('Gateway');
  readonly pricing: PricingTable;
  readonly ledger: BudgetLedger;
  private mock: ClaudeGateway | null = null;
  private live: ClaudeGateway | null = null;
  private recordListeners = new Set<ModelRecordListener>();
  private warningListeners = new Set<(scope: ScopeState, pct: number) => void>();
  private transportOverride: ClaudeTransport | null = null;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORAGE) private readonly storage: StorageHolder,
  ) {
    this.pricing = this.loadPricing();
    this.ledger = new BudgetLedger(storage.current.ledger, {
      onWarning: (scope, pct) => {
        for (const l of this.warningListeners) l(scope, pct);
      },
    });
  }

  private loadPricing(): PricingTable {
    const dir = path.join(this.config.repoRoot, 'config', 'pricing');
    try {
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
      const latest = files[files.length - 1];
      if (latest) return pricingFromJson(JSON.parse(fs.readFileSync(path.join(dir, latest), 'utf8')));
    } catch {
      /* fall back to bundled pricing */
    }
    return defaultPricingTable();
  }

  onRecord(listener: ModelRecordListener): () => void {
    this.recordListeners.add(listener);
    return () => this.recordListeners.delete(listener);
  }

  onBudgetWarning(listener: (scope: ScopeState, pct: number) => void): () => void {
    this.warningListeners.add(listener);
    return () => this.warningListeners.delete(listener);
  }

  /** For tests: route live requests through a fake transport. */
  useTransport(transport: ClaudeTransport): void {
    this.transportOverride = transport;
    this.live = null;
  }

  private common() {
    return {
      models: { fast: this.config.CLAUDE_FAST_MODEL, primary: this.config.CLAUDE_PRIMARY_MODEL, evaluator: this.config.CLAUDE_EVALUATOR_MODEL },
      maxConcurrentRequests: this.config.CLAUDE_MAX_CONCURRENT_REQUESTS,
      maxRequestTokens: this.config.CLAUDE_MAX_REQUEST_TOKENS,
      timeoutMs: this.config.CLAUDE_REQUEST_TIMEOUT_MS,
      maxRetries: this.config.CLAUDE_MAX_RETRIES,
      refusalFallback: this.config.CLAUDE_REFUSAL_FALLBACK,
      countTokensThreshold: this.config.CLAUDE_COUNT_TOKENS_THRESHOLD,
      perRequestUsd: this.config.CLAUDE_PER_REQUEST_USD,
      dailyUsd: this.config.DAILY_BUDGET_USD,
    };
  }

  gateway(mode: GatewayMode): ClaudeGateway {
    if (mode === 'mock') {
      this.mock ??= new ClaudeGateway({
        config: { mode: 'mock', ...this.common(), mockLatencyMs: [120, 600] },
        pricing: this.pricing,
        ledger: this.ledger,
        store: this.storage.current.requests,
        onRecord: (r) => this.recordListeners.forEach((l) => l(r)),
      });
      return this.mock;
    }
    if (!this.live) {
      const direct = new AnthropicTransport({ apiKey: this.config.ANTHROPIC_API_KEY, timeoutMs: this.config.CLAUDE_REQUEST_TIMEOUT_MS });
      const transport =
        this.transportOverride ?? (this.config.QUEUE_DRIVER === 'bullmq' && this.config.REDIS_URL ? new QueueTransport(this.config.REDIS_URL, direct) : direct);
      this.live = new ClaudeGateway({
        config: { mode: 'live', ...this.common() },
        pricing: this.pricing,
        ledger: this.ledger,
        store: this.storage.current.requests,
        transport,
        logger: { info: (m, meta) => this.logger.log(`${m} ${meta ? JSON.stringify(meta) : ''}`), warn: (m, meta) => this.logger.warn(`${m} ${meta ? JSON.stringify(meta) : ''}`) },
        onRecord: (r) => this.recordListeners.forEach((l) => l(r)),
      });
    }
    return this.live;
  }

  defaultMode(): GatewayMode {
    return this.config.SIMULATION_MODE;
  }
}
