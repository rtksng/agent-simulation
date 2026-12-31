import { z } from 'zod';

/** Versioned model pricing (USD per million tokens). Prices are configuration, never code. */

const TierSchema = z.object({
  maxPromptTokens: z.number().int().positive().nullable(),
  input: z.number().nonnegative(),
  output: z.number().nonnegative(),
  cacheWrite5m: z.number().nonnegative(),
  cacheWrite1h: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
});

export const PricingFileSchema = z.object({
  version: z.string(),
  effectiveDate: z.string(),
  currency: z.literal('USD'),
  unit: z.literal('per_million_tokens').optional(),
  source: z.string(),
  models: z.record(
    z.string(),
    z.object({
      tiers: z.array(TierSchema).min(1),
      batchDiscount: z.number().min(0).max(1).default(0.5),
      minCacheableTokens: z.number().int().nonnegative().default(1024),
    }),
  ),
});
export type PricingFile = z.infer<typeof PricingFileSchema>;
export type PriceTier = z.infer<typeof TierSchema>;

/** Token usage as reported by the provider (one attempt / iteration). */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  cacheReadTokens: number;
}

export const ZERO_USAGE: TokenUsage = { inputTokens: 0, outputTokens: 0, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0 };

export function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWrite5mTokens: a.cacheWrite5mTokens + b.cacheWrite5mTokens,
    cacheWrite1hTokens: a.cacheWrite1hTokens + b.cacheWrite1hTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  };
}

export class PricingTable {
  readonly version: string;
  private readonly file: PricingFile;
  private readonly fallbackTier: PriceTier;

  constructor(file: PricingFile) {
    this.file = PricingFileSchema.parse(file);
    this.version = this.file.version;
    // Conservative fallback for unknown models: the most expensive known value for every field.
    const tiers = Object.values(this.file.models).flatMap((m) => m.tiers);
    this.fallbackTier = {
      maxPromptTokens: null,
      input: Math.max(...tiers.map((t) => t.input)),
      output: Math.max(...tiers.map((t) => t.output)),
      cacheWrite5m: Math.max(...tiers.map((t) => t.cacheWrite5m)),
      cacheWrite1h: Math.max(...tiers.map((t) => t.cacheWrite1h)),
      cacheRead: Math.max(...tiers.map((t) => t.cacheRead)),
    };
  }

  get source(): string {
    return this.file.source;
  }

  get effectiveDate(): string {
    return this.file.effectiveDate;
  }

  knows(model: string): boolean {
    return model in this.file.models;
  }

  models(): string[] {
    return Object.keys(this.file.models);
  }

  minCacheableTokens(model: string): number {
    return this.file.models[model]?.minCacheableTokens ?? 1024;
  }

  /** Price tier for a model given the total prompt size (input + cache write + cache read). */
  tierFor(model: string, promptTokens: number): PriceTier & { unknownModel: boolean } {
    const m = this.file.models[model];
    if (!m) return { ...this.fallbackTier, unknownModel: true };
    const tier = m.tiers.find((t) => t.maxPromptTokens === null || promptTokens <= t.maxPromptTokens) ?? m.tiers[m.tiers.length - 1]!;
    return { ...tier, unknownModel: false };
  }

  batchDiscount(model: string): number {
    return this.file.models[model]?.batchDiscount ?? 0.5;
  }

  /** USD cost of a usage record. */
  cost(model: string, usage: TokenUsage, opts: { batch?: boolean } = {}): { usd: number; unknownModel: boolean } {
    const prompt = usage.inputTokens + usage.cacheWrite5mTokens + usage.cacheWrite1hTokens + usage.cacheReadTokens;
    const t = this.tierFor(model, prompt);
    let usd =
      (usage.inputTokens * t.input +
        usage.cacheWrite5mTokens * t.cacheWrite5m +
        usage.cacheWrite1hTokens * t.cacheWrite1h +
        usage.cacheReadTokens * t.cacheRead +
        usage.outputTokens * t.output) /
      1_000_000;
    if (opts.batch) usd *= 1 - this.batchDiscount(model);
    return { usd, unknownModel: t.unknownModel };
  }

  /** What the same usage would have cost with no cache reads (all read tokens billed as plain input). */
  costWithoutCacheReads(model: string, usage: TokenUsage): number {
    return this.cost(model, { ...usage, inputTokens: usage.inputTokens + usage.cacheReadTokens, cacheReadTokens: 0 }).usd;
  }

  toJSON(): PricingFile {
    return this.file;
  }
}

export interface RequestCostInput {
  model: string;
  /** Tokens in cache-marked stable blocks. */
  cacheablePrefixTokens: number;
  /** Tokens after the last cache breakpoint (or all tokens when caching is off). */
  dynamicTokens: number;
  maxOutputTokens: number;
  expectedOutputTokens?: number;
  caching: boolean;
  /** Probability that the prefix is already cached (for the expected estimate). */
  expectedCacheHitRate?: number;
  ttl?: '5m' | '1h';
  batch?: boolean;
}

/**
 * Worst-case (`maxUsd`) and expected (`expectedUsd`) cost of a request before sending it.
 * Worst case assumes a cache write on every marked token and the full output budget used.
 */
export function estimateRequestCost(pricing: PricingTable, input: RequestCostInput): { maxUsd: number; expectedUsd: number } {
  const prompt = input.cacheablePrefixTokens + input.dynamicTokens;
  const t = pricing.tierFor(input.model, prompt);
  const writePrice = input.ttl === '1h' ? t.cacheWrite1h : t.cacheWrite5m;
  const prefixMax = input.caching ? input.cacheablePrefixTokens * Math.max(writePrice, t.input) : input.cacheablePrefixTokens * t.input;
  const maxUsd = (prefixMax + input.dynamicTokens * t.input + input.maxOutputTokens * t.output) / 1_000_000;
  const hit = input.caching ? (input.expectedCacheHitRate ?? 0.8) : 0;
  const prefixExpected = input.caching
    ? input.cacheablePrefixTokens * (hit * t.cacheRead + (1 - hit) * writePrice)
    : input.cacheablePrefixTokens * t.input;
  const out = input.expectedOutputTokens ?? Math.min(input.maxOutputTokens, 400);
  let expectedUsd = (prefixExpected + input.dynamicTokens * t.input + out * t.output) / 1_000_000;
  let max = maxUsd;
  if (input.batch) {
    const d = 1 - pricing.batchDiscount(input.model);
    expectedUsd *= d;
    max *= d;
  }
  return { maxUsd: max, expectedUsd };
}
