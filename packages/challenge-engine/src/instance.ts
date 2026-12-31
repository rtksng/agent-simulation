import { newId, truncate, type Decision } from '@pixel/shared';
import { Rng } from '@pixel/sim-core';
import type {
  ActionContext,
  ActionResult,
  AgentNotes,
  ArgSpec,
  ChallengeModule,
  ObjectActionDef,
  ObjectDef,
  ValidationResult,
} from './types';

/**
 * One isolated challenge instance for one team. Every team of a challenge gets an instance created from the same
 * seed, so requirements, resources, information and constraints are identical. Instances never share state.
 */

class NotesStore implements AgentNotes {
  private map = new Map<string, string>();
  get(key: string) {
    return this.map.get(key);
  }
  has(key: string) {
    return this.map.has(key);
  }
  entries() {
    return [...this.map.entries()].map(([key, text]) => ({ key, text }));
  }
  set(key: string, text: string) {
    this.map.set(key, text);
  }
  toJSON() {
    return Object.fromEntries(this.map);
  }
  static from(obj: Record<string, string>) {
    const n = new NotesStore();
    for (const [k, v] of Object.entries(obj)) n.set(k, v);
    return n;
  }
}

export interface InteractOutcome {
  ok: boolean;
  /** Private text for the acting agent. */
  result: string;
  error?: string;
  summary?: string;
  publicPatch?: Record<string, unknown>;
  npc?: ActionResult['npc'];
  activity: ActionResult['activity'];
  durationMs: number;
  moveActor?: ActionResult['moveActor'];
}

export interface VisibleAction {
  name: string;
  description: string;
  args: readonly ArgSpec[];
  usesLeft?: number;
}

export interface VisibleObject {
  id: string;
  name: string;
  description: string;
  state: Record<string, unknown>;
  actions: VisibleAction[];
}

export interface InstanceSnapshot {
  instanceId: string;
  challengeId: string;
  state: unknown;
  notes: Record<string, Record<string, string>>;
  draft: Record<string, unknown>;
  pending: ChallengeInstance['pending'];
  final: ChallengeInstance['final'];
  roles: Record<string, string>;
  counters: ChallengeInstance['counters'];
}

export class ChallengeInstance<S = unknown> {
  state: S;
  readonly notes = new Map<string, NotesStore>();
  draft: Record<string, unknown> = {};
  pending: { artifactId: string; by: string; data: Record<string, unknown> } | null = null;
  final: { artifactId: string; by: string; confirmedBy: string | null; data: Record<string, unknown> } | null = null;
  roles: Record<string, string> = {};
  counters = {
    actionsUsed: {} as Record<string, number>,
    failedActions: {} as Record<string, number>,
    resourceUse: {} as Record<string, number>,
    objectActionUses: {} as Record<string, number>,
    perAgentObjectActionUses: {} as Record<string, number>,
    insights: 0,
    fieldEdits: {} as Record<string, number>,
    revisionsRequested: 0,
    lastFailureAgent: null as string | null,
    recoveries: 0,
  };
  private rng: Rng;

  constructor(
    readonly module: ChallengeModule<S>,
    readonly instanceId: string,
    readonly teamId: string,
    readonly members: [string, string],
    readonly seed: number,
  ) {
    this.state = module.createInitialState(seed);
    this.rng = new Rng(seed).fork('instance-actions');
    for (const m of members) {
      this.notes.set(m, new NotesStore());
      this.counters.actionsUsed[m] = 0;
      this.counters.failedActions[m] = 0;
    }
  }

  teammateOf(agentId: string): string {
    return this.members[0] === agentId ? this.members[1] : this.members[0];
  }

  isMember(agentId: string): boolean {
    return this.members.includes(agentId);
  }

  actionsLeft(agentId: string): number {
    return Math.max(0, this.module.limits.actionsPerAgent - (this.counters.actionsUsed[agentId] ?? 0));
  }

  /** Record that an agent used one of its challenge actions (called by the runtime for every executed action). */
  countAction(agentId: string, ok: boolean): void {
    this.counters.actionsUsed[agentId] = (this.counters.actionsUsed[agentId] ?? 0) + 1;
    if (!ok) {
      this.counters.failedActions[agentId] = (this.counters.failedActions[agentId] ?? 0) + 1;
      this.counters.lastFailureAgent = agentId;
    } else if (this.counters.lastFailureAgent === agentId) {
      this.counters.recoveries++;
      this.counters.lastFailureAgent = null;
    }
  }

  private objectFor(objectId: string): ObjectDef<S> | undefined {
    return this.module.objects.find((o) => o.id === objectId);
  }

  private draftActions(): Array<ObjectActionDef<S>> {
    const fields = this.module.artifact.fields;
    return [
      {
        name: 'set_field',
        description: `Write one field of the shared ${this.module.meta.title} deliverable. Fields: ${fields.map((f) => f.name).join(', ')}`,
        args: [
          { name: 'field', type: 'enum', options: fields.map((f) => f.name), description: 'Field name', required: true },
          { name: 'value', type: 'string', description: 'Field value (JSON for list fields)', required: true },
        ],
        execute: () => ({ ok: true, result: '' }),
      },
      {
        name: 'view',
        description: 'Read the current shared draft',
        args: [],
        execute: () => ({ ok: true, result: '' }),
      },
    ];
  }

  /** Objects (and their actions) the agent can perceive, respecting role-based information asymmetry. */
  visibleObjects(agentId: string): VisibleObject[] {
    const role = this.roles[agentId];
    const out: VisibleObject[] = [];
    for (const o of this.module.objects) {
      if (o.visibleTo && !o.visibleTo(role)) continue;
      const actions = o.actions
        .filter((a) => !a.roles || (role !== undefined && a.roles.includes(role)))
        .map((a) => ({
          name: a.name,
          description: a.description,
          args: a.args,
          usesLeft: a.maxUses !== undefined ? Math.max(0, a.maxUses - (this.counters.objectActionUses[`${o.id}.${a.name}`] ?? 0)) : undefined,
        }));
      if (o.id === this.module.artifact.draftObjectId) actions.push(...this.draftActions().map((a) => ({ name: a.name, description: a.description, args: a.args, usesLeft: undefined })));
      out.push({ id: o.id, name: o.name, description: o.description, state: o.publicState(this.state), actions });
    }
    if (!this.module.objects.some((o) => o.id === this.module.artifact.draftObjectId)) {
      out.push({
        id: this.module.artifact.draftObjectId,
        name: 'Shared deliverable',
        description: 'The team deliverable for this challenge',
        state: { fieldsSet: Object.keys(this.draft) },
        actions: this.draftActions().map((a) => ({ name: a.name, description: a.description, args: a.args })),
      });
    }
    return out;
  }

  canPerceiveObject(agentId: string, objectId: string): boolean {
    return this.visibleObjects(agentId).some((o) => o.id === objectId);
  }

  /** Execute an object action. Proximity is enforced by the simulation runtime before this is called. */
  interact(agentId: string, objectId: string, actionName: string, rawArgs: Record<string, string>, simTime: number): InteractOutcome {
    const fail = (error: string): InteractOutcome => ({ ok: false, result: error, error, activity: 'idle', durationMs: 0 });
    if (!this.isMember(agentId)) return fail('You are not part of this challenge instance.');
    const role = this.roles[agentId];

    if (objectId === this.module.artifact.draftObjectId && (actionName === 'set_field' || actionName === 'view')) {
      if (actionName === 'view') {
        return { ok: true, result: this.describeDraft(), activity: 'reading', durationMs: 2000 };
      }
      const r = this.setField(agentId, rawArgs.field ?? '', rawArgs.value ?? '');
      if (!r.ok) return fail(r.error);
      return {
        ok: true,
        result: `Draft field "${rawArgs.field}" updated.`,
        summary: `updated the draft (${rawArgs.field})`,
        publicPatch: { draftFields: Object.keys(this.draft) },
        activity: 'writing',
        durationMs: 4000,
      };
    }

    const obj = this.objectFor(objectId);
    if (!obj || (obj.visibleTo && !obj.visibleTo(role))) return fail(`There is no object "${objectId}" you can use here.`);
    const action = obj.actions.find((a) => a.name === actionName);
    if (!action) return fail(`"${obj.name}" has no action "${actionName}". Available: ${obj.actions.map((a) => a.name).join(', ')}.`);
    if (action.roles && (role === undefined || !action.roles.includes(role)))
      return fail(`Only the ${action.roles.join(' or ')} can use "${actionName}"${role ? ` (you are the ${role})` : ' (claim a role first)'}.`);
    const useKey = `${obj.id}.${action.name}`;
    if (action.maxUses !== undefined && (this.counters.objectActionUses[useKey] ?? 0) >= action.maxUses)
      return fail(`"${action.name}" on ${obj.name} has no uses left (limit ${action.maxUses}).`);
    const parsed = parseArgs(action.args, rawArgs);
    if (!parsed.ok) return fail(parsed.error);

    const working = structuredClone(this.state);
    const ctx: ActionContext<S> = {
      state: working,
      agentId,
      teammateId: this.teammateOf(agentId),
      role,
      roles: { ...this.roles },
      rng: this.rng,
      simTime,
      notes: this.notes.get(agentId)!,
      timesPerformed: this.counters.perAgentObjectActionUses[`${agentId}:${useKey}`] ?? 0,
      draft: this.draft,
    };
    const reason = action.precondition?.(ctx, parsed.args) ?? null;
    if (reason) return fail(reason);
    let res: ActionResult;
    try {
      res = action.execute(ctx, parsed.args);
    } catch (e) {
      return fail(`The action could not be completed: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!res.ok) return fail(res.result);
    this.state = working;
    this.counters.objectActionUses[useKey] = (this.counters.objectActionUses[useKey] ?? 0) + 1;
    this.counters.perAgentObjectActionUses[`${agentId}:${useKey}`] = ctx.timesPerformed + 1;
    if (action.resource) this.counters.resourceUse[action.resource] = (this.counters.resourceUse[action.resource] ?? 0) + 1;
    if (res.insight) this.counters.insights++;
    const notes = this.notes.get(agentId)!;
    for (const l of res.learned ?? []) notes.set(l.key, l.text);
    return {
      ok: true,
      result: res.result,
      summary: res.summary,
      publicPatch: res.publicPatch ?? obj.publicState(this.state),
      npc: res.npc,
      activity: res.activity ?? 'interacting',
      durationMs: res.durationMs ?? 4000,
      moveActor: res.moveActor,
    };
  }

  setField(agentId: string, name: string, value: string): { ok: true } | { ok: false; error: string } {
    const field = this.module.artifact.fields.find((f) => f.name === name);
    if (!field) return { ok: false, error: `Unknown field "${name}". Fields: ${this.module.artifact.fields.map((f) => f.name).join(', ')}` };
    let v: unknown = value;
    if (field.type === 'json') {
      try {
        v = JSON.parse(value);
      } catch {
        return { ok: false, error: `Field "${name}" needs valid JSON.` };
      }
    } else if (field.type === 'enum') {
      if (!field.options?.includes(value)) return { ok: false, error: `Field "${name}" must be one of: ${field.options?.join(', ')}` };
    } else v = value.trim();
    this.draft[name] = v;
    this.counters.fieldEdits[agentId] = (this.counters.fieldEdits[agentId] ?? 0) + 1;
    if (this.pending) this.pending = null; // editing after submission reopens the draft
    return { ok: true };
  }

  describeDraft(): string {
    const lines = this.module.artifact.fields.map((f) => {
      const v = this.draft[f.name];
      const shown = v === undefined ? '(empty)' : typeof v === 'string' ? v : JSON.stringify(v);
      return `- ${f.name}${f.required ? '' : ' (optional)'}: ${truncate(shown, 300)}`;
    });
    return `Shared draft:\n${lines.join('\n')}`;
  }

  /** Submit the deliverable (fields optional; existing draft values are kept). Teammate must confirm. */
  submit(agentId: string, fields: Array<{ name: string; value: string }>): { ok: true; artifactId: string; autoConfirmed: boolean } | { ok: false; error: string } {
    if (this.final) return { ok: false, error: 'The deliverable was already finalized.' };
    for (const f of fields) {
      const r = this.setField(agentId, f.name, f.value);
      if (!r.ok) return r;
    }
    const data: Record<string, unknown> = {};
    for (const f of this.module.artifact.fields) if (this.draft[f.name] !== undefined) data[f.name] = this.draft[f.name];
    const missing = this.module.artifact.fields.filter((f) => f.required && data[f.name] === undefined).map((f) => f.name);
    if (missing.length) return { ok: false, error: `Missing required fields: ${missing.join(', ')}` };
    const parsed = this.module.artifact.schema.safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 4).map((i) => `${i.path.join('.') || 'artifact'}: ${i.message}`).join('; ');
      return { ok: false, error: `The deliverable is not valid yet: ${issues}` };
    }
    const artifactId = newId('art');
    const teammate = this.teammateOf(agentId);
    if (this.actionsLeft(teammate) <= 0) {
      this.final = { artifactId, by: agentId, confirmedBy: null, data: parsed.data };
      return { ok: true, artifactId, autoConfirmed: true };
    }
    this.pending = { artifactId, by: agentId, data: parsed.data };
    return { ok: true, artifactId, autoConfirmed: false };
  }

  confirm(agentId: string, artifactId: string): { ok: true } | { ok: false; error: string } {
    if (!this.pending || this.pending.artifactId !== artifactId) return { ok: false, error: 'There is no pending deliverable with that id.' };
    if (this.pending.by === agentId) return { ok: false, error: 'Your teammate must confirm the deliverable you submitted.' };
    this.final = { ...this.pending, confirmedBy: agentId };
    this.pending = null;
    return { ok: true };
  }

  requestRevision(agentId: string, artifactId: string): { ok: true } | { ok: false; error: string } {
    if (!this.pending || this.pending.artifactId !== artifactId) return { ok: false, error: 'There is no pending deliverable with that id.' };
    if (this.pending.by === agentId) return { ok: false, error: 'You submitted it; edit the draft instead.' };
    this.pending = null;
    this.counters.revisionsRequested++;
    return { ok: true };
  }

  /** Finalize a pending submission when the instance ends (time/action limit). */
  finalizePending(): void {
    if (this.pending && !this.final) {
      this.final = { ...this.pending, confirmedBy: null };
      this.pending = null;
    }
  }

  claimRole(agentId: string, role: string): { ok: true; contested: boolean } | { ok: false; error: string } {
    const roles = this.module.roles;
    if (!roles) return { ok: false, error: 'This challenge has no roles.' };
    if (!roles.names.includes(role)) return { ok: false, error: `Unknown role "${role}". Roles: ${roles.names.join(', ')}` };
    const holder = Object.entries(this.roles).find(([, r]) => r === role)?.[0];
    if (holder && holder !== agentId) return { ok: false, error: `Your teammate already holds the ${role} role. Discuss and pick another role.` };
    this.roles[agentId] = role;
    return { ok: true, contested: false };
  }

  isComplete(): boolean {
    return this.final !== null || (this.module.isComplete?.(this.state) ?? false);
  }

  progress(): { progress: number; milestones: string[] } {
    return this.module.progress(this.state, this.draft);
  }

  validate(): ValidationResult {
    return this.module.validate(this.state, this.final?.data ?? null, {
      actionsUsed: { ...this.counters.actionsUsed },
      actionLimit: this.module.limits.actionsPerAgent,
      resourceUse: { ...this.counters.resourceUse },
      failedActions: { ...this.counters.failedActions },
      insights: this.counters.insights + this.counters.recoveries,
      members: this.members,
    });
  }

  observe(agentId: string): string {
    return this.module.observe?.(this.state, agentId, this.roles[agentId]) ?? '';
  }

  notesFor(agentId: string): Array<{ key: string; text: string }> {
    return this.notes.get(agentId)?.entries() ?? [];
  }

  /** Deterministic mock decision (zero tokens, labelled mock). */
  mockDecision(agentId: string, step: number, lastResult: string | null): Decision {
    const teammate = this.teammateOf(agentId);
    return this.module.mockPolicy({
      state: this.state,
      agentId,
      teammateId: teammate,
      role: this.roles[agentId],
      roles: { ...this.roles },
      notes: this.notes.get(agentId)!,
      step,
      rng: new Rng(this.seed).fork(`${agentId}:${step}`),
      draft: { ...this.draft },
      pendingArtifact: this.pending ? { artifactId: this.pending.artifactId, by: this.pending.by } : null,
      isLeader: agentId < teammate,
      actionsLeft: this.actionsLeft(agentId),
      lastResult,
    });
  }

  snapshot(): InstanceSnapshot {
    return {
      instanceId: this.instanceId,
      challengeId: this.module.meta.id,
      state: structuredClone(this.state),
      notes: Object.fromEntries([...this.notes.entries()].map(([k, v]) => [k, v.toJSON()])),
      draft: structuredClone(this.draft),
      pending: this.pending ? structuredClone(this.pending) : null,
      final: this.final ? structuredClone(this.final) : null,
      roles: { ...this.roles },
      counters: structuredClone(this.counters),
    };
  }

  restore(s: InstanceSnapshot): void {
    this.state = structuredClone(s.state) as S;
    for (const [k, v] of Object.entries(s.notes)) this.notes.set(k, NotesStore.from(v));
    this.draft = structuredClone(s.draft);
    this.pending = s.pending ? structuredClone(s.pending) : null;
    this.final = s.final ? structuredClone(s.final) : null;
    this.roles = { ...s.roles };
    this.counters = structuredClone(s.counters);
  }
}

export function parseArgs(specs: readonly ArgSpec[], raw: Record<string, string>): { ok: true; args: Record<string, string> } | { ok: false; error: string } {
  const out: Record<string, string> = {};
  for (const spec of specs) {
    const v = raw[spec.name];
    if (v === undefined || v === '') {
      if (spec.required !== false) return { ok: false, error: `Missing argument "${spec.name}" (${spec.description}).` };
      continue;
    }
    if (spec.type === 'number' && !Number.isFinite(Number(v))) return { ok: false, error: `Argument "${spec.name}" must be a number.` };
    if (spec.type === 'boolean' && !['true', 'false'].includes(v.toLowerCase())) return { ok: false, error: `Argument "${spec.name}" must be true or false.` };
    if (spec.type === 'enum' && spec.options && !spec.options.includes(v))
      return { ok: false, error: `Argument "${spec.name}" must be one of: ${spec.options.join(', ')}.` };
    if (spec.type === 'json') {
      try {
        JSON.parse(v);
      } catch {
        return { ok: false, error: `Argument "${spec.name}" must be valid JSON.` };
      }
    }
    out[spec.name] = v;
  }
  return { ok: true, args: out };
}
