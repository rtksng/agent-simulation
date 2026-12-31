import type { z } from 'zod';
import type { Effort, ModelTier, Preset, RouteName } from '@pixel/shared';
import type { ScopeKind, TokenUsage } from '@pixel/token-management';

/** Provider-agnostic request handed to a transport. */
export interface TransportRequest {
  model: string;
  maxTokens: number;
  system: Array<{ text: string; cache?: '5m' | '1h' }>;
  user: string;
  effort?: Effort;
  /** JSON schema for structured output (already transformed for the API). */
  outputSchema?: Record<string, unknown>;
  /** Server-side refusal fallback (beta). */
  fallbacks?: 'default';
  stream?: boolean;
  onTextDelta?: (delta: string) => void;
  /** Correlation data for queue-backed transports (job id = idempotency key + attempt). Never sent to the API. */
  meta?: { idempotencyKey: string; attempt: number };
}

export interface TransportResponse {
  id: string;
  model: string;
  stopReason: string | null;
  refusalCategory?: string | null;
  text: string;
  usage: TokenUsage;
  /** Per-attempt usage when server-side fallback ran (billing source of truth). */
  iterations?: Array<{ model: string; usage: TokenUsage; type: string }>;
}

export type TransportErrorKind =
  | 'rate_limit'
  | 'overloaded'
  | 'server'
  | 'timeout'
  | 'connection'
  | 'bad_request'
  | 'auth'
  | 'permission'
  | 'not_found'
  | 'too_large'
  | 'aborted'
  | 'billing'
  | 'unknown';

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'TransportError';
  }

  /** Whether a retry can help. */
  get retryable(): boolean {
    return ['rate_limit', 'overloaded', 'server', 'timeout', 'connection'].includes(this.kind);
  }

  /** Whether the provider may have processed (and billed) the request despite the error. */
  get indeterminate(): boolean {
    return this.kind === 'timeout' || this.kind === 'connection' || this.kind === 'aborted';
  }
}

export interface ModelInfo {
  id: string;
  displayName?: string;
  maxInputTokens?: number;
  maxOutputTokens?: number;
  capabilities?: Record<string, unknown>;
}

export interface BatchItem {
  customId: string;
  request: TransportRequest;
}

export interface BatchStatus {
  id: string;
  status: 'in_progress' | 'canceling' | 'ended';
  counts: { processing: number; succeeded: number; errored: number; canceled: number; expired: number };
}

export interface BatchResultItem {
  customId: string;
  ok: boolean;
  response?: TransportResponse;
  error?: string;
}

export interface ClaudeTransport {
  create(req: TransportRequest, opts: { signal?: AbortSignal; timeoutMs?: number }): Promise<TransportResponse>;
  countTokens(req: TransportRequest): Promise<number>;
  retrieveModel(id: string): Promise<ModelInfo>;
  createBatch(items: BatchItem[]): Promise<string>;
  getBatch(id: string): Promise<BatchStatus>;
  batchResults(id: string): Promise<BatchResultItem[]>;
}

// ───────────────────────── Gateway-level types ─────────────────────────

export interface SystemBlock {
  text: string;
  /** shared = identical for many agents; agent = private to one agent; none = never cached. */
  cache: 'shared' | 'agent' | 'none';
}

export interface BudgetScopeRef {
  key: string;
  kind: ScopeKind;
  runId?: string;
}

export interface GatewayRequest<T> {
  idempotencyKey: string;
  purpose: string;
  route: RouteName;
  preset: Preset;
  singleModelResearch?: boolean;
  escalate?: boolean;
  runId?: string;
  agentId?: string;
  teamId?: string;
  challengeNumber?: number;
  scopes: BudgetScopeRef[];
  system: SystemBlock[];
  user: string;
  schema: z.ZodType<T>;
  promptVersion: string;
  maxTokensOverride?: number;
  /** Expected further requests from the same agent within the cache TTL (drives agent-block caching). */
  expectedFollowups?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  stream?: boolean;
  onTextDelta?: (delta: string) => void;
  /** Zero-token deterministic responder used in mock mode (must be provided by every caller). */
  mockResponse?: () => T | Promise<T>;
  /** Batch requests are priced with the batch discount (only used by BatchRunner). */
  batch?: boolean;
}

export type GatewayErrorKind = 'budget' | 'refusal' | 'schema' | 'timeout' | 'provider' | 'canceled' | 'config';

export interface GatewayFailure {
  ok: false;
  kind: GatewayErrorKind;
  message: string;
  requestId: string;
  model: string;
  costUsd: number;
  budget?: { scope: string; limitUsd: number; spentUsd: number; reservedUsd: number; neededUsd: number };
  refusalCategory?: string | null;
}

export interface GatewaySuccess<T> {
  ok: true;
  output: T;
  requestId: string;
  model: string;
  usage: TokenUsage;
  costUsd: number;
  mock: boolean;
  /** True when served from the idempotency store without a provider call. */
  deduplicated: boolean;
  stopReason: string | null;
  latencyMs: number;
}

export type GatewayResult<T> = GatewaySuccess<T> | GatewayFailure;

export interface GatewayConfig {
  mode: 'mock' | 'live';
  models: Record<ModelTier, string>;
  maxConcurrentRequests: number;
  /** Cap on estimated input + max_tokens for one request. */
  maxRequestTokens: number;
  timeoutMs: number;
  maxRetries: number;
  refusalFallback: 'default' | 'off';
  countTokensThreshold: number;
  /** USD cap for a single request's worst case. */
  perRequestUsd?: number;
  dailyUsd?: number;
  /** Characters per token for local estimates. */
  charsPerToken?: number;
  /** Max time a request waits for a warm-up leader before proceeding (ms). */
  warmupWaitMs?: number;
  /** Base delay for exponential backoff (ms). */
  backoffBaseMs?: number;
  /** Simulated latency range for mock responses (ms). */
  mockLatencyMs?: [number, number];
}

export const DEFAULT_GATEWAY_CONFIG: Omit<GatewayConfig, 'mode'> = {
  models: { fast: 'claude-haiku-5-5', primary: 'claude-sonnet-5-5', evaluator: 'claude-opus-5-5' },
  maxConcurrentRequests: 4,
  maxRequestTokens: 24_000,
  timeoutMs: 90_000,
  maxRetries: 3,
  refusalFallback: 'default',
  countTokensThreshold: 6000,
  warmupWaitMs: 20_000,
  backoffBaseMs: 1000,
  mockLatencyMs: [150, 600],
};

/** Models that support server-side refusal fallback (Haiku 5.5 does not). */
export function supportsServerFallback(model: string): boolean {
  return /^claude-(sonnet|opus|fable)-/.test(model) && !/haiku/.test(model);
}
