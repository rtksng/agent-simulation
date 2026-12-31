import { Queue, QueueEvents, Worker, type ConnectionOptions } from 'bullmq';
import IORedis from 'ioredis';
import { AnthropicTransport, TransportError, type BatchItem, type ClaudeTransport, type TransportErrorKind, type TransportRequest, type TransportResponse } from '@pixel/claude-gateway';

/**
 * QUEUE_DRIVER=bullmq: provider calls run in worker processes. The gateway (budget, dedup, retries) stays in the API
 * process; each attempt is one BullMQ job whose id is `<idempotencyKey>:<attempt>`, so duplicate submissions of the
 * same attempt never produce a second paid request, and failed jobs remain inspectable in Redis.
 */
export const CLAUDE_QUEUE = 'claude-requests';

function connection(redisUrl: string): ConnectionOptions {
  return new IORedis(redisUrl, { maxRetriesPerRequest: null }) as unknown as ConnectionOptions;
}

type WireRequest = Omit<TransportRequest, 'onTextDelta'>;

export class QueueTransport implements ClaudeTransport {
  private readonly queue: Queue;
  private readonly events: QueueEvents;

  constructor(
    redisUrl: string,
    private readonly direct: AnthropicTransport,
  ) {
    this.queue = new Queue(CLAUDE_QUEUE, { connection: connection(redisUrl) });
    this.events = new QueueEvents(CLAUDE_QUEUE, { connection: connection(redisUrl) });
  }

  async create(req: TransportRequest, opts: { signal?: AbortSignal; timeoutMs?: number }): Promise<TransportResponse> {
    const { onTextDelta: _ignored, ...wire } = req;
    const jobId = req.meta ? `${req.meta.idempotencyKey}:${req.meta.attempt}`.replace(/:/g, '_') : undefined;
    const job = await this.queue.add('create', { req: { ...wire, stream: false } satisfies WireRequest, timeoutMs: opts.timeoutMs }, { jobId, removeOnComplete: { age: 3600 }, removeOnFail: { age: 7 * 86400 }, attempts: 1 });
    try {
      return (await job.waitUntilFinished(this.events, (opts.timeoutMs ?? 90_000) + 15_000)) as TransportResponse;
    } catch (e) {
      const raw = e instanceof Error ? e.message : String(e);
      try {
        const parsed = JSON.parse(raw) as { kind: TransportErrorKind; message: string; status?: number; retryAfterMs?: number };
        throw new TransportError(parsed.kind, parsed.message, parsed.status, parsed.retryAfterMs);
      } catch (inner) {
        if (inner instanceof TransportError) throw inner;
        throw new TransportError(/timed out/i.test(raw) ? 'timeout' : 'unknown', raw);
      }
    }
  }

  countTokens(req: TransportRequest) {
    return this.direct.countTokens(req);
  }
  retrieveModel(id: string) {
    return this.direct.retrieveModel(id);
  }
  createBatch(items: BatchItem[]) {
    return this.direct.createBatch(items);
  }
  getBatch(id: string) {
    return this.direct.getBatch(id);
  }
  batchResults(id: string) {
    return this.direct.batchResults(id);
  }
}

/** Worker side: execute queued attempts with the official SDK transport. */
export function startClaudeWorker(redisUrl: string, transport: AnthropicTransport, concurrency: number): Worker {
  return new Worker(
    CLAUDE_QUEUE,
    async (job) => {
      const { req, timeoutMs } = job.data as { req: WireRequest; timeoutMs?: number };
      try {
        return await transport.create(req, { timeoutMs });
      } catch (e) {
        const te = e instanceof TransportError ? e : new TransportError('unknown', String(e));
        throw new Error(JSON.stringify({ kind: te.kind, message: te.message, status: te.status, retryAfterMs: te.retryAfterMs }));
      }
    },
    { connection: connection(redisUrl), concurrency },
  );
}
