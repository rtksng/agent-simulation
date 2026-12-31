import type { SystemBlock } from './types';

/**
 * Prompt-cache placement policy (docs/06-token-budget-strategy.md §6).
 * - Never mark a prefix shorter than the model's minimum cacheable length (no error, just no cache).
 * - Shared blocks are marked (reused by many agents in the phase).
 * - Agent blocks are marked only when the agent is expected to make another request within the TTL.
 * - At most 4 breakpoints per request.
 */
export interface CacheDecision {
  markers: boolean[];
  /** Tokens up to and including the last marked block. */
  cacheablePrefixTokens: number;
  /** Tokens after the last marker (incl. the user message). */
  dynamicTokens: number;
  /** Hash key of the shared prefix (for the warm-up gate), or null if no shared marker. */
  sharedPrefixKey: string | null;
}

export function decideCacheMarkers(opts: {
  blocks: SystemBlock[];
  blockTokens: number[];
  userTokens: number;
  minCacheableTokens: number;
  expectedFollowups: number;
  hashPrefix: (text: string) => string;
}): CacheDecision {
  const { blocks, blockTokens, userTokens, minCacheableTokens, expectedFollowups } = opts;
  const markers = blocks.map(() => false);
  let cumulative = 0;
  for (let i = 0; i < blocks.length; i++) {
    cumulative += blockTokens[i] ?? 0;
    const b = blocks[i]!;
    if (cumulative < minCacheableTokens) continue;
    if (b.cache === 'shared') markers[i] = true;
    else if (b.cache === 'agent' && expectedFollowups >= 1) markers[i] = true;
  }
  // Keep only the last four markers (API limit); later markers cover longer prefixes.
  let count = 0;
  for (let i = markers.length - 1; i >= 0; i--) {
    if (markers[i]) {
      count++;
      if (count > 4) markers[i] = false;
    }
  }
  const last = markers.lastIndexOf(true);
  const prefixTokens = last >= 0 ? blockTokens.slice(0, last + 1).reduce((a, b) => a + b, 0) : 0;
  const totalSystem = blockTokens.reduce((a, b) => a + b, 0);
  let sharedEnd = -1;
  for (let i = 0; i < blocks.length; i++) if (markers[i] && blocks[i]!.cache === 'shared') sharedEnd = i;
  const sharedPrefixKey =
    sharedEnd >= 0 ? opts.hashPrefix(blocks.slice(0, sharedEnd + 1).map((b) => b.text).join('\u0000')) : null;
  return {
    markers,
    cacheablePrefixTokens: prefixTokens,
    dynamicTokens: totalSystem - prefixTokens + userTokens,
    sharedPrefixKey,
  };
}

/**
 * Warm-up gate: when many agents are triggered at once, the first request for a new shared prefix runs alone and the
 * others wait (bounded) so they read the cache instead of each paying a cache write.
 */
export class PrefixWarmupGate {
  private warmUntil = new Map<string, number>();
  private leaders = new Map<string, Promise<void>>();

  constructor(
    private readonly ttlMs = 5 * 60_000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Returns a `done` callback the caller must invoke once its request has started streaming or finished. */
  async enter(key: string | null, maxWaitMs: number): Promise<() => void> {
    if (!key) return () => undefined;
    const warm = this.warmUntil.get(key);
    if (warm && warm > this.now()) {
      this.warmUntil.set(key, this.now() + this.ttlMs);
      return () => undefined;
    }
    const leader = this.leaders.get(key);
    if (leader) {
      await Promise.race([leader, new Promise<void>((r) => setTimeout(r, maxWaitMs))]);
      return () => undefined;
    }
    let resolve!: () => void;
    const p = new Promise<void>((r) => (resolve = r));
    this.leaders.set(key, p);
    return () => {
      this.warmUntil.set(key, this.now() + this.ttlMs);
      this.leaders.delete(key);
      resolve();
    };
  }
}
