import { AnthropicTransport } from '@pixel/claude-gateway';
import { loadConfig } from './config';
import { startClaudeWorker } from './queue/queue-transport';

/** Optional worker process for QUEUE_DRIVER=bullmq: `npm run worker -w @pixel/server`. */
const config = loadConfig();
if (config.QUEUE_DRIVER !== 'bullmq' || !config.REDIS_URL) {
  console.error('The worker is only needed with QUEUE_DRIVER=bullmq and REDIS_URL set.');
  process.exit(1);
}
const worker = startClaudeWorker(config.REDIS_URL, new AnthropicTransport({ apiKey: config.ANTHROPIC_API_KEY, timeoutMs: config.CLAUDE_REQUEST_TIMEOUT_MS }), config.CLAUDE_MAX_CONCURRENT_REQUESTS);
worker.on('failed', (job, err) => console.warn(`[worker] job ${job?.id} failed: ${err.message.slice(0, 200)}`));
console.log(`Claude worker consuming queue with concurrency ${config.CLAUDE_MAX_CONCURRENT_REQUESTS}`);
process.on('SIGINT', () => void worker.close().then(() => process.exit(0)));
