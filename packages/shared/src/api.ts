import { z } from 'zod';
import { AppearanceDescriptorSchema } from './appearance';
import {
  ChallengePhaseSchema,
  ExecutionModeSchema,
  PauseReasonSchema,
  RunConfigSchema,
  RunStatusSchema,
  SimulationModeSchema,
} from './domain';
import type { Persona, PersonaRecord, QuestionnaireAnswer } from './persona';
import type { SimulationEvent } from './events';

/** REST contract types (docs/03-api-contract.md). Request bodies are Zod schemas; responses are typed. */

export const ApiErrorCodeSchema = z.enum([
  'VALIDATION_FAILED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'BUDGET_EXHAUSTED',
  'RUN_STATE',
  'RATE_LIMITED',
  'INTERNAL',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}

export const LoginRequestSchema = z.object({ password: z.string().min(1).max(200) });

export const CreateRunRequestSchema = RunConfigSchema;
export type CreateRunRequest = z.input<typeof CreateRunRequestSchema>;

export const SpeedRequestSchema = z.object({ speed: z.union([z.literal(0.5), z.literal(1), z.literal(2), z.literal(4), z.literal(8)]) });
export const ConcurrencyRequestSchema = z.object({
  executionMode: ExecutionModeSchema,
  maxConcurrentInstances: z.number().int().min(1).max(7),
});
export const AnnounceRequestSchema = z.object({ challengeNumber: z.number().int().min(1).max(15).optional() });
export const ExtendNegotiationRequestSchema = z.object({
  extraRounds: z.number().int().min(1).max(10),
  extraUsd: z.number().min(0).max(50),
});
export const ApproveBudgetRequestSchema = z.object({ scope: z.string().min(1), newLimitUsd: z.number().positive().max(10_000) });
export const ResetMemoryRequestSchema = z.object({
  agentIds: z.array(z.string()).optional(),
  toSnapshot: z.enum(['initial', 'challengeStart']).default('initial'),
});
export const PatchParticipantRequestSchema = z.object({
  alias: z.string().min(1).max(60).optional(),
  photoConsent: z.boolean().optional(),
});
export const AppearanceRequestSchema = AppearanceDescriptorSchema;
export const CustomChallengeRequestSchema = z.object({
  title: z.string().min(3).max(80),
  brief: z.string().min(20).max(2000),
  sections: z.array(z.object({ name: z.string().min(1).max(40), description: z.string().max(300), maxWords: z.number().int().min(10).max(800) })).min(1).max(8),
  rubric: z.array(z.string().min(5).max(300)).min(1).max(10),
  theme: z.string().default('workshop'),
});
export type CustomChallengeRequest = z.infer<typeof CustomChallengeRequestSchema>;

export interface RunStatusDto {
  runId: string;
  name: string;
  status: z.infer<typeof RunStatusSchema>;
  pauseReason?: z.infer<typeof PauseReasonSchema>;
  phase: z.infer<typeof ChallengePhaseSchema>;
  currentChallenge: number | null;
  roundName: string | null;
  simTime: number;
  speed: number;
  simulationMode: z.infer<typeof SimulationModeSchema>;
  executionMode: z.infer<typeof ExecutionModeSchema>;
  maxConcurrentInstances: number;
  lastSeq: number;
  activeAgents: number;
  eliminatedAgents: number;
}

export interface UsageBucket {
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheReadTokens: number;
  costUsd: number;
}

export interface UsageSummary {
  runId: string;
  pricingVersion: string;
  totals: UsageBucket & { mockRequests: number; refusals: number; failures: number };
  byModel: Record<string, UsageBucket>;
  byAgent: Record<string, UsageBucket>;
  byTeam: Record<string, UsageBucket>;
  byChallenge: Record<string, UsageBucket>;
  byPurpose: Record<string, UsageBucket>;
  budgets: Array<{ scope: string; limitUsd: number | null; spentUsd: number; reservedUsd: number }>;
  remainingBudgetUsd: number | null;
  estimatedRemainingUsd: number | null;
  savings: { cacheUsd: number; batchUsd: number };
}

export interface CostEstimate {
  preset: string;
  low: number;
  expected: number;
  high: number;
  remaining: { low: number; expected: number; high: number } | null;
  byRoute: Record<string, { calls: number; expectedUsd: number }>;
  assumptions: string[];
  calibratedFromChallenges: number[];
}

export interface ParticipantSummary {
  id: string;
  alias: string;
  consentGiven: boolean;
  photoConsent: boolean;
  status: string;
  personaStatus: string | null;
  hasCharacter: boolean;
  spriteUrl: string | null;
}

export interface ParticipantDetail {
  participant: ParticipantSummary & { createdAt: string };
  responses: QuestionnaireAnswer[];
  persona: PersonaRecord | null;
  character: CharacterAssetDto | null;
  photoUrl: string | null;
}

export interface CharacterAssetDto {
  id: string;
  participantId: string;
  version: number;
  descriptor: z.infer<typeof AppearanceDescriptorSchema>;
  provider: string;
  spriteUrl: string;
  portraitUrl: string | null;
  active: boolean;
}

export interface ImportReport {
  batchId: string;
  filename: string;
  rows: number;
  imported: number;
  skippedNoConsent: number;
  duplicates: number;
  errors: Array<{ row: number; message: string }>;
  participants: ParticipantSummary[];
  questions: Array<{ number: number; text: string }>;
}

export interface AgentInspectorDto {
  agentId: string;
  displayName: string;
  spriteKey: string;
  status: string;
  publicSummary: string;
  /** Administrator only: the persona the agent runs with (identity summary, public summary, working style). */
  persona?: Pick<Persona, 'compactSummary' | 'publicCapabilitySummary' | 'workingStyle'> & Partial<Pick<Persona, 'traits' | 'disclaimer'>>;
  currentObjective: string | null;
  activity: { kind: string; label?: string };
  environmentId: string;
  teamId: string | null;
  teammateId: string | null;
  memories?: Array<{ kind: string; content: string; importance: number; simTime: number }>;
  relationships: Array<{ otherAgentId: string; sentiment: number; collaborations: number; summary: string }>;
  history: Array<{ challengeNumber: number; partnerId: string | null; total: number | null }>;
  recentDecisions: Array<{ decisionId: string; actionType: string; rationale: string; state: string; simTime: number }>;
  usage: { requests: number; costUsd: number };
}

export interface ChallengeSummaryDto {
  number: number;
  id: string;
  title: string;
  tagline: string;
  task: string;
  checkpoint: boolean;
  roundName: string;
  theme: string;
  custom: boolean;
}

export interface EventsPageDto {
  events: SimulationEvent[];
  nextSeq: number;
  lastSeq: number;
}
