import type { Preset } from './domain';

/**
 * Model routing policy (docs/06-token-budget-strategy.md §3). A route fixes model tier, effort and output cap and is a
 * pure function of purpose + preset, identical for every agent. Effort is pinned per route because changing it
 * invalidates prompt caches.
 */

export type ModelTier = 'fast' | 'primary' | 'evaluator';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const ROUTES = [
  'persona_generation',
  'challenge_assessment',
  'negotiation',
  'social_routine',
  'challenge_planning',
  'challenge_step',
  'challenge_routine',
  'reflection_light',
  'reflection_deep',
  'memory_summary',
  'evaluation_subjective',
  'adjudication',
  'post_analysis',
] as const;
export type RouteName = (typeof ROUTES)[number];

export interface RouteSpec {
  tier: ModelTier;
  effort: Effort;
  maxTokens: number;
  /** Disabled routes are never dispatched (e.g. adjudication in economy mode). */
  enabled: boolean;
}

const r = (tier: ModelTier, effort: Effort, maxTokens: number, enabled = true): RouteSpec => ({ tier, effort, maxTokens, enabled });

export const ROUTE_TABLE: Readonly<Record<Preset, Readonly<Record<RouteName, RouteSpec>>>> = {
  economy: {
    persona_generation: r('primary', 'low', 6000),
    challenge_assessment: r('fast', 'low', 2000),
    negotiation: r('fast', 'low', 1500),
    social_routine: r('fast', 'low', 800),
    challenge_planning: r('fast', 'medium', 3000),
    challenge_step: r('fast', 'low', 2500),
    challenge_routine: r('fast', 'low', 1000),
    reflection_light: r('fast', 'low', 800),
    reflection_deep: r('fast', 'low', 1200),
    memory_summary: r('fast', 'low', 800),
    evaluation_subjective: r('primary', 'medium', 4000),
    adjudication: r('evaluator', 'high', 6000, false),
    post_analysis: r('primary', 'medium', 8000),
  },
  balanced: {
    persona_generation: r('primary', 'medium', 6000),
    challenge_assessment: r('primary', 'low', 2000),
    negotiation: r('primary', 'low', 1500),
    social_routine: r('fast', 'low', 800),
    challenge_planning: r('primary', 'medium', 3000),
    challenge_step: r('primary', 'low', 2500),
    challenge_routine: r('fast', 'low', 1000),
    reflection_light: r('fast', 'low', 800),
    reflection_deep: r('primary', 'low', 1200),
    memory_summary: r('fast', 'low', 800),
    evaluation_subjective: r('primary', 'high', 4000),
    adjudication: r('evaluator', 'high', 6000),
    post_analysis: r('primary', 'medium', 8000),
  },
  research: {
    persona_generation: r('primary', 'medium', 6000),
    challenge_assessment: r('primary', 'medium', 3000),
    negotiation: r('primary', 'low', 2000),
    social_routine: r('primary', 'low', 1000),
    challenge_planning: r('primary', 'medium', 4000),
    challenge_step: r('primary', 'medium', 3000),
    challenge_routine: r('primary', 'low', 1500),
    reflection_light: r('primary', 'low', 1000),
    reflection_deep: r('primary', 'medium', 1500),
    memory_summary: r('fast', 'low', 800),
    evaluation_subjective: r('primary', 'high', 4000),
    adjudication: r('evaluator', 'high', 6000),
    post_analysis: r('primary', 'medium', 8000),
  },
};

/** Agent-decision routes that `singleModelResearch` forces onto the primary tier. */
export const AGENT_DECISION_ROUTES: readonly RouteName[] = [
  'challenge_assessment',
  'negotiation',
  'social_routine',
  'challenge_planning',
  'challenge_step',
  'challenge_routine',
];

export function resolveRoute(preset: Preset, route: RouteName, opts: { singleModelResearch?: boolean; escalate?: boolean } = {}): RouteSpec {
  const spec = { ...ROUTE_TABLE[preset][route] };
  if ((opts.singleModelResearch || opts.escalate) && AGENT_DECISION_ROUTES.includes(route) && spec.tier === 'fast') {
    spec.tier = 'primary';
  }
  return spec;
}
