import Anthropic from '@anthropic-ai/sdk';
import type { TokenUsage } from '@pixel/token-management';
import {
  TransportError,
  type BatchItem,
  type BatchResultItem,
  type BatchStatus,
  type ClaudeTransport,
  type ModelInfo,
  type TransportRequest,
  type TransportResponse,
} from './types';

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/**
 * The only module that imports the Anthropic SDK. Retries are owned by the gateway (SDK `maxRetries: 0`) so every
 * attempt is individually budgeted and accounted.
 */
export class AnthropicTransport implements ClaudeTransport {
  private readonly client: Anthropic;

  constructor(opts: { apiKey?: string; baseURL?: string; timeoutMs?: number } = {}) {
    // With no apiKey the SDK resolves credentials from the environment (ANTHROPIC_API_KEY, or an `ant auth login` profile).
    this.client = new Anthropic({
      ...(opts.apiKey ? { apiKey: opts.apiKey } : {}),
      ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
      maxRetries: 0,
      timeout: opts.timeoutMs ?? 90_000,
    });
  }

  private buildParams(req: TransportRequest) {
    const system: Anthropic.TextBlockParam[] = req.system.map((b) => ({
      type: 'text' as const,
      text: b.text,
      ...(b.cache ? { cache_control: b.cache === '1h' ? { type: 'ephemeral' as const, ttl: '1h' as const } : { type: 'ephemeral' as const } } : {}),
    }));
    const outputConfig: Anthropic.OutputConfig = {};
    if (req.effort) outputConfig.effort = req.effort;
    if (req.outputSchema) outputConfig.format = { type: 'json_schema', schema: req.outputSchema };
    return {
      model: req.model,
      max_tokens: req.maxTokens,
      system,
      messages: [{ role: 'user' as const, content: req.user }],
      ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
    };
  }

  async create(req: TransportRequest, opts: { signal?: AbortSignal; timeoutMs?: number }): Promise<TransportResponse> {
    const params = this.buildParams(req);
    const requestOptions = { signal: opts.signal, timeout: opts.timeoutMs };
    try {
      if (req.fallbacks) {
        const betaParams = { ...params, betas: [FALLBACK_BETA], fallbacks: req.fallbacks } as unknown as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
        if (req.stream) {
          const stream = this.client.beta.messages.stream(betaParams as unknown as Anthropic.Beta.Messages.MessageCreateParams, requestOptions);
          if (req.onTextDelta) stream.on('text', (t: string) => req.onTextDelta!(t));
          return mapMessage(await stream.finalMessage());
        }
        return mapMessage(await this.client.beta.messages.create(betaParams, requestOptions));
      }
      if (req.stream) {
        const stream = this.client.messages.stream(params as Anthropic.MessageStreamParams, requestOptions);
        if (req.onTextDelta) stream.on('text', (t: string) => req.onTextDelta!(t));
        return mapMessage(await stream.finalMessage());
      }
      return mapMessage(await this.client.messages.create(params as Anthropic.MessageCreateParamsNonStreaming, requestOptions));
    } catch (error) {
      throw mapError(error);
    }
  }

  async countTokens(req: TransportRequest): Promise<number> {
    const p = this.buildParams(req);
    try {
      const res = await this.client.messages.countTokens({ model: p.model, system: p.system, messages: p.messages });
      return res.input_tokens;
    } catch (error) {
      throw mapError(error);
    }
  }

  async retrieveModel(id: string): Promise<ModelInfo> {
    try {
      const m = (await this.client.models.retrieve(id)) as unknown as Record<string, unknown>;
      return {
        id: String(m.id),
        displayName: m.display_name as string | undefined,
        maxInputTokens: m.max_input_tokens as number | undefined,
        maxOutputTokens: m.max_tokens as number | undefined,
        capabilities: (m.capabilities as Record<string, unknown>) ?? undefined,
      };
    } catch (error) {
      throw mapError(error);
    }
  }

  async createBatch(items: BatchItem[]): Promise<string> {
    try {
      const batch = await this.client.messages.batches.create({
        requests: items.map((it) => ({
          custom_id: it.customId,
          params: this.buildParams(it.request) as Anthropic.MessageCreateParamsNonStreaming,
        })),
      });
      return batch.id;
    } catch (error) {
      throw mapError(error);
    }
  }

  async getBatch(id: string): Promise<BatchStatus> {
    try {
      const b = await this.client.messages.batches.retrieve(id);
      return {
        id: b.id,
        status: b.processing_status as BatchStatus['status'],
        counts: {
          processing: b.request_counts.processing,
          succeeded: b.request_counts.succeeded,
          errored: b.request_counts.errored,
          canceled: b.request_counts.canceled,
          expired: b.request_counts.expired,
        },
      };
    } catch (error) {
      throw mapError(error);
    }
  }

  async batchResults(id: string): Promise<BatchResultItem[]> {
    const out: BatchResultItem[] = [];
    try {
      for await (const r of await this.client.messages.batches.results(id)) {
        if (r.result.type === 'succeeded') out.push({ customId: r.custom_id, ok: true, response: mapMessage(r.result.message) });
        else if (r.result.type === 'errored') out.push({ customId: r.custom_id, ok: false, error: r.result.error.error.type });
        else out.push({ customId: r.custom_id, ok: false, error: r.result.type });
      }
    } catch (error) {
      throw mapError(error);
    }
    return out;
  }
}

interface RawUsage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number } | null;
}

export function mapUsage(u: RawUsage | null | undefined): TokenUsage {
  const cc = u?.cache_creation;
  const w5 = cc ? (cc.ephemeral_5m_input_tokens ?? 0) : (u?.cache_creation_input_tokens ?? 0);
  const w1 = cc ? (cc.ephemeral_1h_input_tokens ?? 0) : 0;
  return {
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheWrite5mTokens: w5,
    cacheWrite1hTokens: w1,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
  };
}

/** Map an SDK message (regular or beta) to the transport response, reading blocks by type, never by position. */
export function mapMessage(msg: unknown): TransportResponse {
  const m = msg as {
    id: string;
    model: string;
    stop_reason: string | null;
    stop_details?: { category?: string | null } | null;
    content: Array<{ type: string; text?: string }>;
    usage: RawUsage & { iterations?: Array<RawUsage & { model?: string; type: string }> | null };
  };
  const text = m.content
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
  const iterations = m.usage?.iterations?.map((it) => ({ model: it.model ?? m.model, usage: mapUsage(it), type: it.type }));
  return {
    id: m.id,
    model: m.model,
    stopReason: m.stop_reason,
    refusalCategory: m.stop_reason === 'refusal' ? (m.stop_details?.category ?? null) : undefined,
    text,
    usage: mapUsage(m.usage),
    iterations: iterations && iterations.length ? iterations : undefined,
  };
}

function retryAfterMs(error: unknown): number | undefined {
  const headers = (error as { headers?: Headers | Record<string, string> | null }).headers;
  if (!headers) return undefined;
  const raw = typeof (headers as Headers).get === 'function' ? (headers as Headers).get('retry-after') : (headers as Record<string, string>)['retry-after'];
  if (!raw) return undefined;
  const secs = Number(raw);
  if (Number.isFinite(secs)) return secs * 1000;
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

/** Most-specific-first classification using the SDK's typed errors (never string matching). */
export function mapError(error: unknown): TransportError {
  if (error instanceof TransportError) return error;
  const msg = error instanceof Error ? error.message : String(error);
  if (error instanceof Anthropic.APIUserAbortError) return new TransportError('aborted', msg);
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new TransportError('timeout', msg);
  if (error instanceof Anthropic.APIConnectionError) return new TransportError('connection', msg);
  if (error instanceof Anthropic.RateLimitError) return new TransportError('rate_limit', msg, 429, retryAfterMs(error));
  if (error instanceof Anthropic.AuthenticationError) return new TransportError('auth', msg, 401);
  if (error instanceof Anthropic.PermissionDeniedError) return new TransportError('permission', msg, 403);
  if (error instanceof Anthropic.NotFoundError) return new TransportError('not_found', msg, 404);
  if (error instanceof Anthropic.BadRequestError) return new TransportError('bad_request', msg, 400);
  if (error instanceof Anthropic.UnprocessableEntityError) return new TransportError('bad_request', msg, 422);
  if (error instanceof Anthropic.APIError) {
    const status = error.status;
    if (status === 529) return new TransportError('overloaded', msg, 529, retryAfterMs(error));
    if (status === 413) return new TransportError('too_large', msg, 413);
    if (status === 402) return new TransportError('billing', msg, 402);
    if (typeof status === 'number' && status >= 500) return new TransportError('server', msg, status, retryAfterMs(error));
    return new TransportError('unknown', msg, status ?? undefined);
  }
  if (error instanceof Error && error.name === 'AbortError') return new TransportError('aborted', msg);
  return new TransportError('unknown', msg);
}
