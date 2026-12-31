/**
 * `npm run live:check` — verifies the configured models through the Models API and sends one tiny structured-output
 * request per tier (well under $0.01 in total). Requires `ant auth login` or ANTHROPIC_API_KEY.
 */
import { z } from 'zod';
import { AnthropicTransport, ClaudeGateway } from '@pixel/claude-gateway';
import { BudgetLedger, InMemoryLedgerStore, defaultPricingTable } from '@pixel/token-management';
import type { RouteName } from '@pixel/shared';
import { loadConfig } from '../config';

async function main(): Promise<void> {
  const config = loadConfig();
  const ledger = new BudgetLedger(new InMemoryLedgerStore());
  await ledger.configureScope('live-check', 'global', 0.05);
  const gateway = new ClaudeGateway({
    config: {
      mode: 'live',
      models: { fast: config.CLAUDE_FAST_MODEL, primary: config.CLAUDE_PRIMARY_MODEL, evaluator: config.CLAUDE_EVALUATOR_MODEL },
      refusalFallback: config.CLAUDE_REFUSAL_FALLBACK,
      maxRetries: 2,
    },
    pricing: defaultPricingTable(),
    ledger,
    transport: new AnthropicTransport({ apiKey: config.ANTHROPIC_API_KEY }),
  });
  console.log('Models API verification:');
  for (const v of await gateway.verifyModels({ fast: ['low'], primary: ['low', 'medium', 'high'], evaluator: ['high'] })) {
    console.log(`  ${v.ok ? 'OK ' : 'ERR'} ${v.tier.padEnd(9)} ${v.model}${v.issues.length ? ` — ${v.issues.join('; ')}` : ''}`);
  }
  const Schema = z.object({ ok: z.boolean(), word: z.string() });
  const routes: Array<[string, RouteName]> = [
    ['fast', 'memory_summary'],
    ['primary', 'negotiation'],
    ['evaluator', 'adjudication'],
  ];
  let total = 0;
  for (const [tier, route] of routes) {
    const r = await gateway.request({
      idempotencyKey: `live-check:${tier}:${Date.now()}`,
      purpose: 'live_check',
      route,
      preset: 'balanced',
      scopes: [{ key: 'live-check', kind: 'global' }],
      system: [{ text: 'You are a connectivity check. Reply with ok=true and one friendly word.', cache: 'none' }],
      user: 'Check.',
      schema: Schema,
      promptVersion: 'live-check-v1',
      maxTokensOverride: 400,
    });
    if (r.ok) {
      total += r.costUsd;
      console.log(`  ${tier.padEnd(9)} ${r.model}: ${JSON.stringify(r.output)} — $${r.costUsd.toFixed(5)} (${r.usage.inputTokens} in / ${r.usage.outputTokens} out)`);
    } else {
      console.log(`  ${tier.padEnd(9)} FAILED (${r.kind}): ${r.message}`);
      process.exitCode = 1;
    }
  }
  console.log(`Total cost: $${total.toFixed(5)}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
