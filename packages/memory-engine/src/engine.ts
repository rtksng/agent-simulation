import { z } from 'zod';
import { clamp, contentHash, newId, truncate } from '@pixel/shared';
import { CachedEmbedder, cosine, HashingEmbedder, type Embedder } from './embedder';
import type { MemoryKind, MemoryRecord, MemoryStore, Relationship, WorkingMemory } from './types';

/** In-memory store (dev/tests); the server provides a Prisma implementation of the same port. */
export class InMemoryMemoryStore implements MemoryStore {
  private records = new Map<string, MemoryRecord[]>();
  private key(runId: string, agentId: string) {
    return `${runId}:${agentId}`;
  }
  async add(r: MemoryRecord): Promise<boolean> {
    const list = this.records.get(this.key(r.runId, r.agentId)) ?? [];
    if (list.some((x) => x.contentHash === r.contentHash)) return false;
    list.push(r);
    this.records.set(this.key(r.runId, r.agentId), list);
    return true;
  }
  async list(runId: string, agentId: string) {
    return [...(this.records.get(this.key(runId, agentId)) ?? [])];
  }
  async update(r: MemoryRecord) {
    const list = this.records.get(this.key(r.runId, r.agentId)) ?? [];
    const i = list.findIndex((x) => x.id === r.id);
    if (i >= 0) list[i] = r;
  }
  async deleteAgent(runId: string, agentId: string) {
    this.records.delete(this.key(runId, agentId));
  }
}

export interface RetrieveOptions {
  query: string;
  simTime: number;
  /** Approximate token budget for the returned memories. */
  tokenBudget: number;
  maxItems?: number;
  kinds?: MemoryKind[];
  /** Boost memories involving these agents (e.g. the partner being considered). */
  focusAgentIds?: string[];
  charsPerToken?: number;
}

export interface RetrievedMemory {
  record: MemoryRecord;
  score: number;
}

/** Reflection output requested from Claude (structured output). Evidence must reference ids the agent can see. */
export const ReflectionSchema = z.object({
  summary: z.string().describe('2–4 sentences, second person, what you learned from recent events (max 400 characters)'),
  lessons: z.array(z.string()).describe('Up to 3 short lessons for future challenges'),
  relationshipNotes: z
    .array(
      z.object({
        agentId: z.string(),
        note: z.string().describe('One sentence about working with this agent, based only on what happened'),
        evidenceEventIds: z.array(z.string()).describe('Ids of the listed events that support the note'),
      }),
    )
    .describe('Notes only about agents you actually interacted with (may be empty)'),
  nextGoals: z.array(z.string()).describe('Up to 3 goals for what comes next'),
});
export type Reflection = z.infer<typeof ReflectionSchema>;

export const MemorySummarySchema = z.object({
  summary: z.string().describe('A compact summary of the listed memories in the second person (max 400 characters)'),
});

/**
 * Per-run memory engine: episodic/semantic/reflection memories with deduplication and cached embeddings, working
 * memory, and social memory derived only from recorded interactions.
 */
export class MemoryEngine {
  private readonly embedder: CachedEmbedder;
  private readonly working = new Map<string, WorkingMemory>();
  private readonly relationships = new Map<string, Relationship>();

  constructor(
    readonly runId: string,
    private readonly store: MemoryStore = new InMemoryMemoryStore(),
    embedder: Embedder = new HashingEmbedder(),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.embedder = new CachedEmbedder(embedder);
  }

  get embeddingStats() {
    return { hits: this.embedder.hits, misses: this.embedder.misses };
  }

  async record(input: {
    agentId: string;
    kind: MemoryKind;
    content: string;
    importance: number;
    simTime: number;
    challengeNumber?: number;
    relatedAgentIds?: string[];
    sourceEventIds?: string[];
  }): Promise<MemoryRecord | null> {
    const content = truncate(input.content.trim(), 400);
    const record: MemoryRecord = {
      id: newId('mem'),
      runId: this.runId,
      agentId: input.agentId,
      kind: input.kind,
      content,
      importance: clamp(Math.round(input.importance), 1, 10),
      simTime: input.simTime,
      challengeNumber: input.challengeNumber,
      relatedAgentIds: input.relatedAgentIds ?? [],
      sourceEventIds: input.sourceEventIds ?? [],
      contentHash: contentHash(`${input.kind}|${content}`),
      createdAt: this.now(),
    };
    if (input.kind !== 'commitment') record.embedding = await this.embedder.embed(content);
    const added = await this.store.add(record);
    return added ? record : null;
  }

  async all(agentId: string): Promise<MemoryRecord[]> {
    return this.store.list(this.runId, agentId);
  }

  /**
   * Retrieve the most relevant memories within a token budget. Score = 0.55·similarity + 0.25·recency +
   * 0.2·importance, plus a boost for memories involving focus agents. Summarized originals are skipped.
   */
  async retrieve(agentId: string, opts: RetrieveOptions): Promise<RetrievedMemory[]> {
    const all = (await this.store.list(this.runId, agentId)).filter((r) => !r.summarizedBy && (!opts.kinds || opts.kinds.includes(r.kind)));
    if (all.length === 0) return [];
    const q = await this.embedder.embed(opts.query);
    const newest = Math.max(...all.map((r) => r.simTime), opts.simTime);
    const span = Math.max(1, newest - Math.min(...all.map((r) => r.simTime)));
    const scored = all.map((r) => {
      const sim = r.embedding ? Math.max(0, cosine(q, r.embedding)) : 0.2;
      const recency = 1 - (newest - r.simTime) / span;
      const focus = opts.focusAgentIds?.some((a) => r.relatedAgentIds.includes(a)) ? 0.15 : 0;
      const commitment = r.kind === 'commitment' ? 0.1 : 0;
      return { record: r, score: 0.55 * sim + 0.25 * recency + 0.2 * (r.importance / 10) + focus + commitment };
    });
    scored.sort((a, b) => b.score - a.score || b.record.simTime - a.record.simTime);
    const cpt = opts.charsPerToken ?? 3.2;
    const out: RetrievedMemory[] = [];
    let used = 0;
    for (const s of scored) {
      const cost = Math.ceil((s.record.content.length + 12) / cpt);
      if (used + cost > opts.tokenBudget) continue;
      out.push(s);
      used += cost;
      if (out.length >= (opts.maxItems ?? 10)) break;
    }
    return out;
  }

  /** Episodic memories of a challenge that should be summarized (only when many exist and none is summarized yet). */
  async summarizationCandidates(agentId: string, challengeNumber: number, threshold = 8): Promise<MemoryRecord[]> {
    const list = (await this.store.list(this.runId, agentId)).filter(
      (r) => r.kind === 'episodic' && r.challengeNumber === challengeNumber && !r.summarizedBy,
    );
    return list.length >= threshold ? list : [];
  }

  /** Store a summary and mark its sources so unchanged summaries are never re-summarized. */
  async applySummary(agentId: string, challengeNumber: number, summary: string, sources: MemoryRecord[], simTime: number): Promise<MemoryRecord | null> {
    const rec = await this.record({
      agentId,
      kind: 'semantic',
      content: summary,
      importance: Math.max(...sources.map((s) => s.importance), 5),
      simTime,
      challengeNumber,
      relatedAgentIds: [...new Set(sources.flatMap((s) => s.relatedAgentIds))],
      sourceEventIds: [...new Set(sources.flatMap((s) => s.sourceEventIds))].slice(0, 50),
    });
    if (rec) for (const s of sources) await this.store.update({ ...s, summarizedBy: rec.id });
    return rec;
  }

  /**
   * Apply a validated reflection. Relationship notes are kept only for agents the agent really interacted with and
   * only when every cited event id is one the agent could perceive.
   */
  async applyReflection(agentId: string, reflection: Reflection, accessibleEventIds: Set<string>, simTime: number, challengeNumber?: number): Promise<{ accepted: number; rejected: number }> {
    await this.record({ agentId, kind: 'reflection', content: reflection.summary, importance: 7, simTime, challengeNumber });
    for (const lesson of reflection.lessons.slice(0, 3)) {
      await this.record({ agentId, kind: 'semantic', content: `Lesson: ${lesson}`, importance: 6, simTime, challengeNumber });
    }
    const wm = this.workingMemory(agentId);
    wm.goals = reflection.nextGoals.slice(0, 3).map((g) => truncate(g, 160));
    let accepted = 0;
    let rejected = 0;
    for (const note of reflection.relationshipNotes) {
      const rel = this.relationships.get(`${agentId}|${note.agentId}`);
      const evidenceOk = note.evidenceEventIds.length > 0 && note.evidenceEventIds.every((id) => accessibleEventIds.has(id));
      if (!rel || rel.interactions === 0 || !evidenceOk) {
        rejected++;
        continue;
      }
      rel.notes.push({ text: truncate(note.note, 200), evidenceEventIds: note.evidenceEventIds, simTime });
      if (rel.notes.length > 5) rel.notes.shift();
      accepted++;
    }
    return { accepted, rejected };
  }

  workingMemory(agentId: string): WorkingMemory {
    let wm = this.working.get(agentId);
    if (!wm) {
      wm = { agentId, goals: [], commitments: [], recentActions: [], notes: [] };
      this.working.set(agentId, wm);
    }
    return wm;
  }

  noteAction(agentId: string, simTime: number, action: string, result: string, ok: boolean): void {
    const wm = this.workingMemory(agentId);
    wm.recentActions.push({ simTime, action: truncate(action, 120), result: truncate(result, 240), ok });
    if (wm.recentActions.length > 8) wm.recentActions.shift();
  }

  addCommitment(agentId: string, text: string, withAgentId?: string, challengeNumber?: number): void {
    const wm = this.workingMemory(agentId);
    wm.commitments.push({ text: truncate(text, 200), withAgentId, challengeNumber });
    if (wm.commitments.length > 6) wm.commitments.shift();
  }

  /** Clear temporary team commitments (partnership dissolution); memories and relationships are preserved. */
  clearTemporaryCommitments(agentId: string): void {
    const wm = this.workingMemory(agentId);
    wm.commitments = [];
    wm.notes = [];
  }

  // ───────────────────────── Social memory (deterministic, evidence-based) ─────────────────────────

  relationship(agentId: string, otherAgentId: string): Relationship {
    const key = `${agentId}|${otherAgentId}`;
    let r = this.relationships.get(key);
    if (!r) {
      r = {
        agentId,
        otherAgentId,
        sentiment: 0,
        interactions: 0,
        messagesExchanged: 0,
        proposalsSent: 0,
        proposalsReceived: 0,
        acceptedByOther: 0,
        rejectedByOther: 0,
        acceptedFromOther: 0,
        rejectedFromOther: 0,
        collaborations: [],
        notes: [],
        evidenceEventIds: [],
        lastInteractionSimTime: 0,
      };
      this.relationships.set(key, r);
    }
    return r;
  }

  hasRelationship(agentId: string, otherAgentId: string): boolean {
    const r = this.relationships.get(`${agentId}|${otherAgentId}`);
    return !!r && r.interactions > 0;
  }

  relationshipsOf(agentId: string): Relationship[] {
    return [...this.relationships.values()].filter((r) => r.agentId === agentId && r.interactions > 0);
  }

  /** Update social memory from one recorded interaction. Returns the sentiment delta. */
  observeInteraction(
    agentId: string,
    otherAgentId: string,
    kind:
      | 'message'
      | 'proposal_sent'
      | 'proposal_received'
      | 'accepted_by_other'
      | 'rejected_by_other'
      | 'accepted_from_other'
      | 'rejected_from_other'
      | 'collaborated',
    eventId: string,
    simTime: number,
    extra: { challengeNumber?: number; total?: number | null } = {},
  ): number {
    const r = this.relationship(agentId, otherAgentId);
    r.interactions++;
    r.lastInteractionSimTime = simTime;
    r.evidenceEventIds.push(eventId);
    if (r.evidenceEventIds.length > 30) r.evidenceEventIds.shift();
    let delta = 0;
    switch (kind) {
      case 'message':
        r.messagesExchanged++;
        delta = 0.01;
        break;
      case 'proposal_sent':
        r.proposalsSent++;
        delta = 0.03;
        break;
      case 'proposal_received':
        r.proposalsReceived++;
        delta = 0.05;
        break;
      case 'accepted_by_other':
        r.acceptedByOther++;
        delta = 0.15;
        break;
      case 'rejected_by_other':
        r.rejectedByOther++;
        delta = -0.08;
        break;
      case 'accepted_from_other':
        r.acceptedFromOther++;
        delta = 0.12;
        break;
      case 'rejected_from_other':
        r.rejectedFromOther++;
        delta = -0.03;
        break;
      case 'collaborated': {
        r.collaborations.push({ challengeNumber: extra.challengeNumber ?? 0, total: extra.total ?? null });
        const t = extra.total ?? 50;
        delta = 0.1 + ((t - 55) / 45) * 0.15;
        break;
      }
    }
    r.sentiment = clamp(r.sentiment + delta, -1, 1);
    return delta;
  }

  /** Compact relationship line for prompts (facts only). */
  describeRelationship(r: Relationship, nameOf: (id: string) => string): string {
    const parts: string[] = [];
    if (r.collaborations.length)
      parts.push(`teamed up ${r.collaborations.length}× (${r.collaborations.map((c) => `C${c.challengeNumber}${c.total !== null ? `: ${Math.round(c.total)}` : ''}`).join(', ')})`);
    if (r.proposalsSent) parts.push(`you proposed ${r.proposalsSent}× (${r.acceptedByOther} accepted, ${r.rejectedByOther} declined)`);
    if (r.proposalsReceived) parts.push(`they proposed ${r.proposalsReceived}× (you accepted ${r.acceptedFromOther}, declined ${r.rejectedFromOther})`);
    if (r.messagesExchanged) parts.push(`${r.messagesExchanged} messages`);
    const tone = r.sentiment > 0.25 ? 'positive' : r.sentiment < -0.15 ? 'strained' : 'neutral';
    const note = r.notes.at(-1)?.text;
    return `${nameOf(r.otherAgentId)}: ${parts.join('; ') || 'met briefly'}; overall ${tone}${note ? `. Your note: ${note}` : ''}`;
  }

  /** Snapshot for persistence / independent-challenge resets. */
  exportState(): { working: WorkingMemory[]; relationships: Relationship[] } {
    return {
      working: structuredClone([...this.working.values()]),
      relationships: structuredClone([...this.relationships.values()]),
    };
  }

  importState(state: { working: WorkingMemory[]; relationships: Relationship[] }): void {
    this.working.clear();
    this.relationships.clear();
    for (const w of state.working) this.working.set(w.agentId, structuredClone(w));
    for (const r of state.relationships) this.relationships.set(`${r.agentId}|${r.otherAgentId}`, structuredClone(r));
  }

  async resetAgent(agentId: string): Promise<void> {
    await this.store.deleteAgent(this.runId, agentId);
    this.working.delete(agentId);
    for (const key of [...this.relationships.keys()]) if (key.startsWith(`${agentId}|`)) this.relationships.delete(key);
  }
}
