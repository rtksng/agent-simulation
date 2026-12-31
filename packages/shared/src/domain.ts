import { z } from 'zod';
import { DEFAULT_NEGOTIATION_LIMITS } from './constants';

// ───────────────────────── Geometry & world ─────────────────────────

export interface Vec2 {
  x: number;
  y: number;
}

export const FacingSchema = z.enum(['down', 'up', 'left', 'right']);
export type Facing = z.infer<typeof FacingSchema>;

export const ACTIVITY_KINDS = [
  'idle',
  'walking',
  'running',
  'sitting',
  'talking',
  'thinking',
  'reading',
  'writing',
  'working',
  'handshake',
  'celebrating',
  'interacting',
] as const;
export const ActivityKindSchema = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;

export const AgentStatusSchema = z.enum(['active', 'eliminated', 'winner']);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const ChannelSchema = z.enum(['public', 'private', 'team', 'announcement']);
export type Channel = z.infer<typeof ChannelSchema>;

export const MessageKindSchema = z.enum([
  'chat',
  'question',
  'answer',
  'volunteer',
  'recommendation',
  'clarification',
  'help_request',
  'system',
]);
export type MessageKind = z.infer<typeof MessageKindSchema>;

/** Environment ids: the central society map or a challenge instance. */
export const SOCIETY_ENVIRONMENT_ID = 'society';

// ───────────────────────── Runs ─────────────────────────

export const RunModeSchema = z.enum([
  'tournament',
  'non_elimination',
  'independent_challenge',
  'continuous_society',
  'free_simulation',
]);
export type RunMode = z.infer<typeof RunModeSchema>;

export const PresetSchema = z.enum(['economy', 'balanced', 'research']);
export type Preset = z.infer<typeof PresetSchema>;

export const SimulationModeSchema = z.enum(['mock', 'live']);
export type SimulationMode = z.infer<typeof SimulationModeSchema>;

export const ExecutionModeSchema = z.enum(['parallel', 'sequential', 'hybrid']);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const RunStatusSchema = z.enum(['created', 'ready', 'running', 'paused', 'stopped', 'completed']);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const PauseReasonSchema = z.enum(['admin', 'budget', 'negotiation_stalled', 'provider', 'step', 'awaiting_announcement']);
export type PauseReason = z.infer<typeof PauseReasonSchema>;

export const ChallengePhaseSchema = z.enum([
  'society',
  'announced',
  'negotiating',
  'stalled',
  'teams_locked',
  'executing',
  'evaluating',
  'eliminating',
  'dissolving',
  'completed',
]);
export type ChallengePhase = z.infer<typeof ChallengePhaseSchema>;

export const BudgetConfigSchema = z.object({
  tournamentUsd: z.number().positive().default(50),
  dailyUsd: z.number().positive().optional(),
  perChallengeUsd: z.number().positive().optional(),
  perNegotiationUsd: z.number().positive().optional(),
  perTeamUsd: z.number().positive().optional(),
  perAgentUsd: z.number().positive().optional(),
  perRequestUsd: z.number().positive().optional(),
});
export type BudgetConfig = z.infer<typeof BudgetConfigSchema>;

export const NegotiationLimitsSchema = z.object({
  decisionsPerAgent: z.number().int().min(1).max(30).default(DEFAULT_NEGOTIATION_LIMITS.decisionsPerAgent),
  messagesPerAgent: z.number().int().min(0).max(30).default(DEFAULT_NEGOTIATION_LIMITS.messagesPerAgent),
  openProposalsPerAgent: z.number().int().min(1).max(5).default(DEFAULT_NEGOTIATION_LIMITS.openProposalsPerAgent),
  counterProposalsPerAgent: z.number().int().min(0).max(5).default(DEFAULT_NEGOTIATION_LIMITS.counterProposalsPerAgent),
  maxNudgeRounds: z.number().int().min(0).max(3).default(DEFAULT_NEGOTIATION_LIMITS.maxNudgeRounds),
});
export type NegotiationLimits = z.infer<typeof NegotiationLimitsSchema>;

export const RunConfigSchema = z.object({
  name: z.string().min(1).max(80),
  mode: RunModeSchema.default('tournament'),
  preset: PresetSchema.default('balanced'),
  simulationMode: SimulationModeSchema.default('mock'),
  executionMode: ExecutionModeSchema.default('parallel'),
  maxConcurrentInstances: z.number().int().min(1).max(7).default(7),
  seed: z.number().int().nonnegative().optional(),
  challengeOrder: z.array(z.number().int().min(1).max(15)).min(1).optional(),
  participantIds: z.array(z.string()).optional(),
  budget: BudgetConfigSchema.default({ tournamentUsd: 50 }),
  negotiation: NegotiationLimitsSchema.default({
    decisionsPerAgent: DEFAULT_NEGOTIATION_LIMITS.decisionsPerAgent,
    messagesPerAgent: DEFAULT_NEGOTIATION_LIMITS.messagesPerAgent,
    openProposalsPerAgent: DEFAULT_NEGOTIATION_LIMITS.openProposalsPerAgent,
    counterProposalsPerAgent: DEFAULT_NEGOTIATION_LIMITS.counterProposalsPerAgent,
    maxNudgeRounds: DEFAULT_NEGOTIATION_LIMITS.maxNudgeRounds,
  }),
  /** Research option: every primary agent decision uses the primary (Sonnet) tier. */
  singleModelResearch: z.boolean().default(false),
  /** Announce the next challenge automatically when the society phase begins. */
  autoAdvance: z.boolean().default(true),
  /** Allow eliminated agents to keep making (budgeted) society decisions. Off by default. */
  spectatorsActive: z.boolean().default(false),
  /** Independent-challenge mode: reset memories before these challenges (default: all). */
  resetBeforeChallenges: z.array(z.number().int().min(1).max(15)).optional(),
});
export type RunConfig = z.infer<typeof RunConfigSchema>;
export type RunConfigInput = z.input<typeof RunConfigSchema>;

// ───────────────────────── Agents ─────────────────────────

export interface AgentIdentity {
  agentId: string;
  participantId: string;
  displayName: string;
  spriteKey: string;
  /** ≤ 60-word summary other agents may see. */
  publicSummary: string;
}

export const ROLE_NAMES = ['guide', 'navigator'] as const;
