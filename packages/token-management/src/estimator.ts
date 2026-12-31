import { resolveRoute, ROUTES, TOURNAMENT_ROUNDS, isCheckpoint, type ModelTier, type Preset, type RouteName } from '@pixel/shared';
import type { CostEstimate } from '@pixel/shared';
import { PricingTable } from './pricing';

/**
 * Tournament cost estimator (docs/06-token-budget-strategy.md §8). Request counts come from the tournament structure;
 * token profiles per route come from defaults and are replaced by observed averages after each completed challenge.
 */

export interface TokenProfile {
  sharedPrefix: number;
  agentPrefix: number;
  dynamic: number;
  output: number;
}

export const DEFAULT_TOKEN_PROFILES: Record<RouteName, TokenProfile> = {
  persona_generation: { sharedPrefix: 1200, agentPrefix: 0, dynamic: 2600, output: 2600 },
  challenge_assessment: { sharedPrefix: 1700, agentPrefix: 650, dynamic: 1400, output: 450 },
  negotiation: { sharedPrefix: 1700, agentPrefix: 650, dynamic: 1200, output: 350 },
  social_routine: { sharedPrefix: 1300, agentPrefix: 650, dynamic: 700, output: 200 },
  challenge_planning: { sharedPrefix: 2200, agentPrefix: 650, dynamic: 1500, output: 700 },
  challenge_step: { sharedPrefix: 2200, agentPrefix: 650, dynamic: 1600, output: 500 },
  challenge_routine: { sharedPrefix: 2200, agentPrefix: 650, dynamic: 900, output: 250 },
  reflection_light: { sharedPrefix: 600, agentPrefix: 650, dynamic: 800, output: 250 },
  reflection_deep: { sharedPrefix: 600, agentPrefix: 650, dynamic: 1200, output: 450 },
  memory_summary: { sharedPrefix: 400, agentPrefix: 0, dynamic: 1500, output: 300 },
  evaluation_subjective: { sharedPrefix: 1200, agentPrefix: 0, dynamic: 2600, output: 1200 },
  adjudication: { sharedPrefix: 1200, agentPrefix: 0, dynamic: 2600, output: 2000 },
  post_analysis: { sharedPrefix: 800, agentPrefix: 0, dynamic: 12000, output: 3000 },
};

/** Relative output (visible + thinking) by effort level, normalized to the profiles above (measured at `low`). */
export const EFFORT_OUTPUT_SCALE: Record<string, number> = { low: 1, medium: 1.4, high: 2, xhigh: 2.6, max: 3.2 };

interface Scenario {
  tokenScale: number;
  outputScale: number;
  cacheHit: number;
  negotiationDecisions: number;
  challengeSteps: number;
  routineFraction: number;
  adjudicationProbability: number;
}

const SCENARIOS: Record<'low' | 'expected' | 'high', Scenario> = {
  low: { tokenScale: 0.75, outputScale: 0.7, cacheHit: 0.92, negotiationDecisions: 1.5, challengeSteps: 6, routineFraction: 0.3, adjudicationProbability: 0.1 },
  expected: { tokenScale: 1, outputScale: 1, cacheHit: 0.85, negotiationDecisions: 2.5, challengeSteps: 9, routineFraction: 0.25, adjudicationProbability: 0.3 },
  high: { tokenScale: 1.35, outputScale: 2, cacheHit: 0.6, negotiationDecisions: 5, challengeSteps: 14, routineFraction: 0.15, adjudicationProbability: 0.8 },
};

export interface EstimatorOptions {
  preset: Preset;
  pricing: PricingTable;
  models: Record<ModelTier, string>;
  singleModelResearch?: boolean;
  /** Challenge numbers to include (default 1..15). */
  challengeOrder?: number[];
  /** Agents competing per challenge (default: tournament structure). */
  agentsPerChallenge?: (challengeNumber: number) => number;
  includePersonas?: boolean;
  personaBatch?: boolean;
  participants?: number;
  /** Observed average cost per call by route (from completed challenges). */
  observed?: Partial<Record<RouteName, { avgUsd: number; samples: number }>>;
  /** Observed average calls per agent per challenge by route. */
  observedCallsPerAgent?: Partial<Record<RouteName, number>>;
  calibratedFromChallenges?: number[];
}

export function defaultAgentsPerChallenge(challengeNumber: number): number {
  const round = TOURNAMENT_ROUNDS.find((r) => r.challenges.includes(challengeNumber));
  return round?.agents ?? 14;
}

function callsFor(route: RouteName, n: number, challengeNumber: number, sc: Scenario, opts: EstimatorOptions): number {
  const obs = opts.observedCallsPerAgent?.[route];
  const teams = n / 2;
  switch (route) {
    case 'challenge_assessment':
      return n;
    case 'negotiation':
      return n * (obs ?? sc.negotiationDecisions);
    case 'challenge_planning':
      return n;
    case 'challenge_step':
      return n * (obs ?? sc.challengeSteps * (1 - sc.routineFraction));
    case 'challenge_routine':
      return n * (obs ?? sc.challengeSteps * sc.routineFraction);
    case 'reflection_deep':
      return n;
    case 'memory_summary':
      return n * 0.5;
    case 'evaluation_subjective':
      return teams;
    case 'adjudication':
      return isCheckpoint(challengeNumber) && teams >= 2 ? 2 * sc.adjudicationProbability : 0;
    default:
      return 0;
  }
}

function callCost(route: RouteName, sc: Scenario, opts: EstimatorOptions): { usd: number; model: string } {
  const spec = resolveRoute(opts.preset, route, { singleModelResearch: opts.singleModelResearch });
  const model = opts.models[spec.tier];
  const observed = opts.observed?.[route];
  if (observed && observed.samples >= 5) return { usd: observed.avgUsd * (sc === SCENARIOS.expected ? 1 : sc.tokenScale), model };
  const p = DEFAULT_TOKEN_PROFILES[route];
  const prefix = (p.sharedPrefix + p.agentPrefix) * sc.tokenScale;
  const dynamic = p.dynamic * sc.tokenScale;
  // Adaptive thinking is billed as output; higher effort means more of it.
  const output = Math.min(spec.maxTokens, p.output * sc.outputScale * EFFORT_OUTPUT_SCALE[spec.effort]);
  const t = opts.pricing.tierFor(model, prefix + dynamic);
  const prefixCost = prefix * (sc.cacheHit * t.cacheRead + (1 - sc.cacheHit) * t.cacheWrite5m);
  const usd = (prefixCost + dynamic * t.input + output * t.output) / 1_000_000;
  return { usd, model };
}

export function estimateTournament(opts: EstimatorOptions, fromChallengeIndex = 0): CostEstimate {
  const order = opts.challengeOrder ?? Array.from({ length: 15 }, (_, i) => i + 1);
  const agentsFor = opts.agentsPerChallenge ?? defaultAgentsPerChallenge;
  const totals = { low: 0, expected: 0, high: 0 };
  const byRoute: CostEstimate['byRoute'] = {};
  for (const [name, sc] of Object.entries(SCENARIOS) as Array<[keyof typeof SCENARIOS, Scenario]>) {
    for (const challengeNumber of order.slice(fromChallengeIndex)) {
      const n = agentsFor(challengeNumber);
      for (const route of ROUTES) {
        if (route === 'persona_generation' || route === 'post_analysis' || route === 'social_routine' || route === 'reflection_light') continue;
        const spec = resolveRoute(opts.preset, route, { singleModelResearch: opts.singleModelResearch });
        if (!spec.enabled) continue;
        const calls = callsFor(route, n, challengeNumber, sc, opts);
        if (calls <= 0) continue;
        const { usd } = callCost(route, sc, opts);
        totals[name] += calls * usd;
        if (name === 'expected') {
          const b = (byRoute[route] ??= { calls: 0, expectedUsd: 0 });
          b.calls += calls;
          b.expectedUsd += calls * usd;
        }
      }
    }
    if (opts.includePersonas && fromChallengeIndex === 0) {
      const { usd } = callCost('persona_generation', sc, opts);
      const discount = opts.personaBatch ? 0.5 : 1;
      const calls = opts.participants ?? 14;
      totals[name] += calls * usd * discount;
      if (name === 'expected') byRoute.persona_generation = { calls, expectedUsd: calls * usd * discount };
    }
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  for (const r of Object.values(byRoute)) {
    r.calls = Math.round(r.calls * 10) / 10;
    r.expectedUsd = round(r.expectedUsd);
  }
  return {
    preset: opts.preset,
    low: round(totals.low),
    expected: round(totals.expected),
    high: round(totals.high),
    remaining: null,
    byRoute,
    assumptions: [
      `Pricing ${opts.pricing.version} (${opts.pricing.effectiveDate})`,
      `Models: fast=${opts.models.fast}, primary=${opts.models.primary}, evaluator=${opts.models.evaluator}`,
      'Per agent per challenge: 1 assessment, 1.5/2.5/5 negotiation decisions, 1 planning, 6/9/14 steps (15–30% routine), 1 reflection, 0.5 summaries',
      'Per team: 1 subjective evaluation; checkpoint adjudication with probability 0.1/0.3/0.8 for two teams',
      'Shared + agent prompt prefix cache-hit rate 92% / 85% / 60%',
      opts.observed ? 'Observed per-route averages replace defaults where ≥ 5 samples exist' : 'Default token profiles (no observations yet)',
    ],
    calibratedFromChallenges: opts.calibratedFromChallenges ?? [],
  };
}

/** Estimate including the remaining part of a run (from the given challenge index in the order). */
export function estimateWithRemaining(opts: EstimatorOptions, nextChallengeIndex: number): CostEstimate {
  const full = estimateTournament(opts, 0);
  const rest = estimateTournament({ ...opts, includePersonas: false }, nextChallengeIndex);
  return { ...full, remaining: { low: rest.low, expected: rest.expected, high: rest.high } };
}
