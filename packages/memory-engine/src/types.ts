/** Memory model (docs/02-data-model.md §6). */

export type MemoryKind = 'episodic' | 'semantic' | 'reflection' | 'commitment';

export interface MemoryRecord {
  id: string;
  runId: string;
  agentId: string;
  kind: MemoryKind;
  /** ≤ 400 characters, written in the second person ("You proposed to Kai…"). */
  content: string;
  importance: number;
  simTime: number;
  challengeNumber?: number;
  relatedAgentIds: string[];
  sourceEventIds: string[];
  contentHash: string;
  embedding?: Float32Array;
  /** Set when a summary replaced this record in retrieval. */
  summarizedBy?: string;
  createdAt: number;
}

export interface MemoryStore {
  add(record: MemoryRecord): Promise<boolean>; // false when a duplicate (same agent + content hash) exists
  list(runId: string, agentId: string): Promise<MemoryRecord[]>;
  update(record: MemoryRecord): Promise<void>;
  /** Vector search; implementations without vector support return [] and the engine falls back to in-process cosine. */
  nearest?(runId: string, agentId: string, vector: Float32Array, k: number): Promise<MemoryRecord[]>;
  deleteAgent(runId: string, agentId: string): Promise<void>;
}

export interface EmbeddingCacheStore {
  get(contentHash: string, embedderId: string): Promise<Float32Array | undefined>;
  set(contentHash: string, embedderId: string, vector: Float32Array): Promise<void>;
}

export interface Relationship {
  agentId: string;
  otherAgentId: string;
  /** -1 (strained) … +1 (strong), derived only from recorded interactions. */
  sentiment: number;
  interactions: number;
  messagesExchanged: number;
  proposalsSent: number;
  proposalsReceived: number;
  acceptedByOther: number;
  rejectedByOther: number;
  acceptedFromOther: number;
  rejectedFromOther: number;
  collaborations: Array<{ challengeNumber: number; total: number | null }>;
  notes: Array<{ text: string; evidenceEventIds: string[]; simTime: number }>;
  evidenceEventIds: string[];
  lastInteractionSimTime: number;
}

export interface WorkingMemory {
  agentId: string;
  goals: string[];
  commitments: Array<{ text: string; withAgentId?: string; challengeNumber?: number }>;
  /** Recent own actions and their results (ring buffer). */
  recentActions: Array<{ simTime: number; action: string; result: string; ok: boolean }>;
  notes: string[];
}
