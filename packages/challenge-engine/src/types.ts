import type { z } from 'zod';
import type { ActivityKind, Decision, Dimension } from '@pixel/shared';
import type { EnvironmentDefinition, Rng } from '@pixel/sim-core';

/**
 * Shared challenge framework (docs/09-challenges.md). A challenge is data + pure functions over a plain-JSON scenario
 * state. The instance runtime (instance.ts) owns cloning, permissions, artifacts and counters; modules never mutate
 * anything outside the state they are given.
 */

export interface ChallengeMeta {
  number: number;
  id: string;
  title: string;
  tagline: string;
  task: string;
  theme: string;
}

export interface ArgSpec {
  name: string;
  type: 'string' | 'number' | 'enum' | 'json' | 'boolean';
  description: string;
  options?: readonly string[];
  required?: boolean;
}

/** Private, per-agent knowledge gathered inside an instance (e.g. documents read). */
export interface AgentNotes {
  get(key: string): string | undefined;
  has(key: string): boolean;
  entries(): Array<{ key: string; text: string }>;
}

export interface ActionContext<S> {
  /** Mutable working copy of the scenario state (committed only if the action succeeds). */
  state: S;
  agentId: string;
  teammateId: string;
  role: string | undefined;
  roles: Record<string, string>;
  rng: Rng;
  simTime: number;
  notes: AgentNotes;
  /** Number of times this agent has already performed this object action. */
  timesPerformed: number;
  /** Read-only view of the shared artifact draft. */
  draft: Readonly<Record<string, unknown>>;
}

export interface ActionResult {
  ok: boolean;
  /** Text returned privately to the acting agent. */
  result: string;
  /** Observable change to the object's public state (emitted as object.state_changed). */
  publicPatch?: Record<string, unknown>;
  /** One-line public description (visible to teammate and observers). */
  summary?: string;
  /** Knowledge added to the actor's private notes. */
  learned?: Array<{ key: string; text: string }>;
  /** NPC state transitions to emit. */
  npc?: Array<{ npcId: string; state: string; line?: string }>;
  activity?: ActivityKind;
  /** Simulated duration in ms (default 4000). */
  durationMs?: number;
  /** Counts toward adaptability: the action produced new information that contradicts/changes the plan. */
  insight?: boolean;
  /**
   * Move the acting agent's sprite along these tiles (environment coordinates), e.g. the maze navigator stepping
   * through corridors. The challenge logic has already validated the path; the runtime only animates it.
   */
  moveActor?: { path: Array<[number, number]> };
}

export interface ObjectActionDef<S> {
  name: string;
  description: string;
  args: readonly ArgSpec[];
  /** Roles allowed to use this action (undefined = everyone). */
  roles?: readonly string[];
  /** Resource name counted for efficiency metrics (e.g. 'tests', 'attempts'). */
  resource?: string;
  /** Maximum uses per team (shared), enforced by the runtime. */
  maxUses?: number;
  precondition?: (ctx: ActionContext<S>, args: Record<string, string>) => string | null;
  execute: (ctx: ActionContext<S>, args: Record<string, string>) => ActionResult;
}

export interface ObjectDef<S> {
  id: string;
  name: string;
  description: string;
  publicState: (state: S) => Record<string, unknown>;
  actions: ReadonlyArray<ObjectActionDef<S>>;
  /** Hide the whole object from some roles (information asymmetry). */
  visibleTo?: (role: string | undefined) => boolean;
}

export interface ArtifactFieldSpec {
  name: string;
  description: string;
  type: 'string' | 'json' | 'enum';
  options?: readonly string[];
  required: boolean;
}

export interface ValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  dimension: Dimension;
  /** Relative weight inside its dimension. */
  weight: number;
  detail?: string;
}

export interface ValidationContext {
  actionsUsed: Record<string, number>;
  actionLimit: number;
  resourceUse: Record<string, number>;
  failedActions: Record<string, number>;
  /** Agents that changed the plan after a failure or new insight. */
  insights: number;
  members: [string, string];
}

export interface ValidationResult {
  checks: ValidationCheck[];
  /** Deterministic 0–100 scores per dimension (only for dimensions the challenge measures itself). */
  scores: Partial<Record<Dimension, number>>;
  metrics: Record<string, number | string | boolean>;
  summary: string;
}

export interface RubricDimension {
  /** Share (0–1) of the dimension taken from the challenge's deterministic score; the rest is subjective/generic. */
  deterministicWeight: number;
  /** Criteria for the Claude subjective evaluation of this dimension (omit when fully deterministic). */
  subjective?: readonly string[];
}

export interface Rubric {
  version: string;
  dimensions: Record<Dimension, RubricDimension>;
}

export interface MockContext<S> {
  state: S;
  agentId: string;
  teammateId: string;
  role: string | undefined;
  roles: Record<string, string>;
  notes: AgentNotes;
  /** How many decisions this agent has made in the instance. */
  step: number;
  rng: Rng;
  draft: Record<string, unknown>;
  pendingArtifact: { artifactId: string; by: string } | null;
  /** Deterministic leader flag (lower agent id) for coordination in mock mode. */
  isLeader: boolean;
  actionsLeft: number;
  lastResult: string | null;
}

/** Zero-token, rule-based behaviour used only in clearly labelled mock mode. */
export type MockPolicy<S> = (ctx: MockContext<S>) => Decision;

export interface ChallengeModule<S = unknown> {
  meta: ChallengeMeta;
  environment: EnvironmentDefinition;
  roles?: { names: readonly string[]; description: string };
  limits: { actionsPerAgent: number; teamMessagesPerAgent: number; simMinutes: number };
  /** Agent-facing reusable brief (stable text, cache-friendly). */
  brief: string;
  createInitialState(seed: number): S;
  objects: ReadonlyArray<ObjectDef<S>>;
  npcs?: ReadonlyArray<{ id: string; name: string; initialState: string }>;
  artifact: {
    fields: readonly ArtifactFieldSpec[];
    schema: z.ZodType<Record<string, unknown>>;
    /** Prop/object id that visually represents the shared draft (agents use set_field/view on it). */
    draftObjectId: string;
  };
  /** Extra agent-specific observation text (respects information asymmetry). */
  observe?(state: S, agentId: string, role: string | undefined): string;
  progress(state: S, draft: Record<string, unknown>): { progress: number; milestones: string[] };
  validate(state: S, artifact: Record<string, unknown> | null, ctx: ValidationContext): ValidationResult;
  rubric: Rubric;
  mockPolicy: MockPolicy<S>;
  /** Completion independent of artifact submission (e.g. maze exit reached and confirmed). */
  isComplete?(state: S): boolean;
}

/** Helper for typed module definitions. */
export function defineChallenge<S>(module: ChallengeModule<S>): ChallengeModule<S> {
  return module;
}
