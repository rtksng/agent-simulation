/** Tournament structure, scoring weights and other published constants (see docs/08-tournament-rules.md). */

export const RULES_VERSION = 'pixel-society-rules-v1';

export interface RoundDefinition {
  name: string;
  challenges: number[];
  agents: number;
  /** Checkpoint challenge after which the lowest partnership is eliminated. */
  eliminationAfter: number;
}

export const TOURNAMENT_ROUNDS: readonly RoundDefinition[] = [
  { name: 'Qualification', challenges: [1, 2, 3], agents: 14, eliminationAfter: 3 },
  { name: 'Round 2', challenges: [4, 5], agents: 12, eliminationAfter: 5 },
  { name: 'Round 3', challenges: [6, 7], agents: 10, eliminationAfter: 7 },
  { name: 'Quarterfinals', challenges: [8, 9], agents: 8, eliminationAfter: 9 },
  { name: 'Semifinals', challenges: [10, 11, 12], agents: 6, eliminationAfter: 12 },
  { name: 'Grand Final', challenges: [13, 14, 15], agents: 4, eliminationAfter: 15 },
] as const;

export const TOTAL_CHALLENGES = 15;
export const STARTING_AGENTS = 14;
export const CHECKPOINT_CHALLENGES = TOURNAMENT_ROUNDS.map((r) => r.eliminationAfter);

export function roundForChallenge(challengeNumber: number): RoundDefinition {
  const round = TOURNAMENT_ROUNDS.find((r) => r.challenges.includes(challengeNumber));
  if (!round) throw new Error(`No round contains challenge ${challengeNumber}`);
  return round;
}

export function isCheckpoint(challengeNumber: number): boolean {
  return CHECKPOINT_CHALLENGES.includes(challengeNumber);
}

export const DIMENSIONS = [
  'taskCompletion',
  'solutionQuality',
  'collaboration',
  'resourceEfficiency',
  'adaptability',
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

export const DEFAULT_DIMENSION_WEIGHTS: Readonly<Record<Dimension, number>> = {
  taskCompletion: 0.4,
  solutionQuality: 0.25,
  collaboration: 0.15,
  resourceEfficiency: 0.1,
  adaptability: 0.1,
};

export const DIMENSION_LABELS: Readonly<Record<Dimension, string>> = {
  taskCompletion: 'Task completion',
  solutionQuality: 'Solution quality',
  collaboration: 'Collaboration',
  resourceEfficiency: 'Resource efficiency',
  adaptability: 'Adaptability',
};

/** Adjudication: bottom-two totals closer than this trigger evaluator-model re-scoring (rules §7). */
export const ADJUDICATION_MARGIN = 3.0;

export const SIM_SPEEDS = [0.5, 1, 2, 4, 8] as const;
export type SimSpeed = (typeof SIM_SPEEDS)[number];

/** Walking speed in tiles per simulated second; running is used for urgent moves. */
export const WALK_TILES_PER_SECOND = 3.2;

/** Default per-agent challenge limits (docs/09-challenges.md). */
export const DEFAULT_CHALLENGE_LIMITS = {
  actionsPerAgent: 14,
  teamMessagesPerAgent: 12,
  simMinutes: 25,
} as const;

export const DEFAULT_NEGOTIATION_LIMITS = {
  decisionsPerAgent: 6,
  messagesPerAgent: 6,
  openProposalsPerAgent: 2,
  counterProposalsPerAgent: 2,
  maxNudgeRounds: 1,
  negotiationUsd: 1.5,
} as const;

export const USE_RESTRICTION_NOTICE =
  'Simulated agents only. Results do not measure real participants and must not be used for employment or other decisions about people.';
