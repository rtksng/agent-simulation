import { describe, expect, it } from 'vitest';
import { MemoryEngine, InMemoryMemoryStore, HashingEmbedder, cosine } from '@pixel/memory-engine';

describe('MemoryEngine', () => {
  it('deduplicates identical memories by content hash', async () => {
    const m = new MemoryEngine('run1', new InMemoryMemoryStore());
    const a = await m.record({ agentId: 'a', kind: 'episodic', content: 'You proposed to Kai.', importance: 5, simTime: 1 });
    const b = await m.record({ agentId: 'a', kind: 'episodic', content: 'You proposed to Kai.', importance: 5, simTime: 2 });
    expect(a).not.toBeNull();
    expect(b).toBeNull();
    expect(await m.all('a')).toHaveLength(1);
  });

  it('caches embeddings so unchanged content is not embedded twice', async () => {
    const m = new MemoryEngine('run1', new InMemoryMemoryStore());
    await m.record({ agentId: 'a', kind: 'episodic', content: 'The puzzle lock needs ruby north.', importance: 5, simTime: 1 });
    await m.retrieve('a', { query: 'The puzzle lock needs ruby north.', simTime: 2, tokenBudget: 200 });
    expect(m.embeddingStats.hits).toBeGreaterThanOrEqual(1);
  });

  it('retrieves relevant memories within the token budget and isolates agents', async () => {
    const m = new MemoryEngine('run1', new InMemoryMemoryStore());
    await m.record({ agentId: 'a', kind: 'episodic', content: 'You and Kai solved the temple puzzle together and scored 82.', importance: 8, simTime: 10, relatedAgentIds: ['kai'] });
    await m.record({ agentId: 'a', kind: 'episodic', content: 'You had lunch in the cafeteria.', importance: 2, simTime: 11 });
    await m.record({ agentId: 'a', kind: 'episodic', content: 'Mira declined your partnership proposal for the workshop.', importance: 6, simTime: 12, relatedAgentIds: ['mira'] });
    await m.record({ agentId: 'b', kind: 'episodic', content: 'SECRET canary for agent b only.', importance: 10, simTime: 12 });
    const res = await m.retrieve('a', { query: 'Should I partner with Kai for a puzzle?', simTime: 20, tokenBudget: 60, focusAgentIds: ['kai'] });
    expect(res[0]!.record.content).toContain('Kai');
    expect(res.every((r) => r.record.agentId === 'a')).toBe(true);
    expect(res.map((r) => r.record.content).join(' ')).not.toContain('SECRET');
    const tokens = res.reduce((s, r) => s + Math.ceil((r.record.content.length + 12) / 3.2), 0);
    expect(tokens).toBeLessThanOrEqual(60);
  });

  it('derives relationships only from recorded interactions and validates reflection evidence', async () => {
    const m = new MemoryEngine('run1', new InMemoryMemoryStore());
    expect(m.hasRelationship('a', 'kai')).toBe(false);
    m.observeInteraction('a', 'kai', 'accepted_by_other', 'ev1', 100);
    m.observeInteraction('a', 'kai', 'collaborated', 'ev2', 200, { challengeNumber: 1, total: 80 });
    const r = m.relationship('a', 'kai');
    expect(r.sentiment).toBeGreaterThan(0);
    const result = await m.applyReflection(
      'a',
      {
        summary: 'Working with Kai went well.',
        lessons: ['Split interviews early'],
        relationshipNotes: [
          { agentId: 'kai', note: 'Kai shares findings quickly.', evidenceEventIds: ['ev2'] },
          { agentId: 'zed', note: 'Zed is unreliable.', evidenceEventIds: ['ev9'] },
          { agentId: 'kai', note: 'Invented claim.', evidenceEventIds: ['not-visible'] },
        ],
        nextGoals: ['Find a puzzle partner'],
      },
      new Set(['ev1', 'ev2']),
      300,
      1,
    );
    expect(result).toEqual({ accepted: 1, rejected: 2 });
    expect(m.hasRelationship('a', 'zed')).toBe(false);
    expect(m.workingMemory('a').goals).toEqual(['Find a puzzle partner']);
  });

  it('summarizes once and skips summarized sources in retrieval', async () => {
    const m = new MemoryEngine('run1', new InMemoryMemoryStore());
    for (let i = 0; i < 9; i++) await m.record({ agentId: 'a', kind: 'episodic', content: `Step ${i} of the workshop.`, importance: 3, simTime: i, challengeNumber: 2 });
    const cands = await m.summarizationCandidates('a', 2);
    expect(cands).toHaveLength(9);
    await m.applySummary('a', 2, 'You rebuilt the cart with a steel axle.', cands, 20);
    expect(await m.summarizationCandidates('a', 2)).toHaveLength(0);
    const res = await m.retrieve('a', { query: 'workshop', simTime: 30, tokenBudget: 500 });
    expect(res.some((r) => r.record.content.startsWith('Step'))).toBe(false);
  });

  it('hashing embedder is deterministic and similarity is meaningful', async () => {
    const e = new HashingEmbedder();
    const a = await e.embed('maze navigator guide directions');
    const b = await e.embed('the guide gave the navigator directions in the maze');
    const c = await e.embed('baking a cherry pie for the fair');
    expect(cosine(a, b)).toBeGreaterThan(cosine(a, c));
    expect(Array.from(await e.embed('x y z'))).toEqual(Array.from(await e.embed('x y z')));
  });
});
