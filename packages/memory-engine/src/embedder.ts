import { contentHash } from '@pixel/shared';
import type { EmbeddingCacheStore } from './types';

/**
 * Embeddings for semantic memory retrieval. The default embedder is local and deterministic (feature hashing of
 * words and word bigrams into 384 dimensions, L2-normalized): no external service, no cost, no network.
 * A neural local model can be plugged in through the same interface.
 */
export interface Embedder {
  readonly id: string;
  readonly dimensions: number;
  embed(text: string): Promise<Float32Array>;
}

const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'with', 'you', 'your', 'is', 'was', 'it', 'that', 'this', 'at', 'as', 'be', 'by']);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => (t.length > 5 ? t.slice(0, 5 + Math.floor((t.length - 5) / 2)) : t)); // light stemming
}

function hash(s: string, seed: number): number {
  let h = seed ^ 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

export class HashingEmbedder implements Embedder {
  readonly id = 'hashing-384-v1';
  readonly dimensions = 384;

  async embed(text: string): Promise<Float32Array> {
    const v = new Float32Array(this.dimensions);
    const t = tokens(text);
    const feats = [...t, ...t.slice(1).map((w, i) => `${t[i]}_${w}`)];
    for (const f of feats) {
      const h = hash(f, 17);
      const idx = h % this.dimensions;
      const sign = (hash(f, 91) & 1) === 0 ? 1 : -1;
      v[idx]! += sign * (f.includes('_') ? 0.5 : 1);
    }
    let norm = 0;
    for (let i = 0; i < v.length; i++) norm += v[i]! * v[i]!;
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < v.length; i++) v[i]! /= norm;
    return v;
  }
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export class InMemoryEmbeddingCache implements EmbeddingCacheStore {
  private map = new Map<string, Float32Array>();
  async get(h: string, id: string) {
    return this.map.get(`${id}:${h}`);
  }
  async set(h: string, id: string, v: Float32Array) {
    this.map.set(`${id}:${h}`, v);
  }
  get size(): number {
    return this.map.size;
  }
}

/** Embed with a content-hash cache so unchanged content is never embedded twice. */
export class CachedEmbedder {
  hits = 0;
  misses = 0;

  constructor(
    readonly embedder: Embedder,
    private readonly cache: EmbeddingCacheStore = new InMemoryEmbeddingCache(),
  ) {}

  async embed(text: string): Promise<Float32Array> {
    const h = contentHash(text);
    const cached = await this.cache.get(h, this.embedder.id);
    if (cached) {
      this.hits++;
      return cached;
    }
    this.misses++;
    const v = await this.embedder.embed(text);
    await this.cache.set(h, this.embedder.id, v);
    return v;
  }
}
