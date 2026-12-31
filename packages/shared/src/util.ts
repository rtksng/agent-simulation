/** Small, dependency-free helpers shared by server and browser code. */

/** 32-bit FNV-1a hash of a string (deterministic, fast, non-cryptographic). */
export function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Hex digest of a 64-bit-ish hash built from two FNV passes; good enough for content keys and dedup. */
export function contentHash(input: string): string {
  const a = fnv1a(input);
  const b = fnv1a(`${input.length}:${input}:${a}`);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** JSON.stringify with sorted object keys, so equal values always serialize identically (cache-safe). */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Random id with a readable prefix, e.g. `prop_3f9a…`. Uses Web Crypto (available in Node ≥ 19 and browsers). */
export function newId(prefix: string): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const uuid = c?.randomUUID ? c.randomUUID() : fallbackUuid();
  return `${prefix}_${uuid.replace(/-/g, '').slice(0, 16)}`;
}

function fallbackUuid(): string {
  let s = '';
  for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s;
}

/** Deterministic id from parts (used where reproducibility matters, e.g. team ids from a seed). */
export function deterministicId(prefix: string, ...parts: Array<string | number>): string {
  return `${prefix}_${contentHash(parts.join('|'))}`;
}

/** Truncate to a maximum number of characters, appending an ellipsis when cut. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

/** Neutralize markup so untrusted text can never open or close prompt tags. */
export function neutralizeMarkup(text: string): string {
  return text.replace(/</g, '‹').replace(/>/g, '›');
}

export function sum(values: number[]): number {
  let s = 0;
  for (const v of values) s += v;
  return s;
}

export function mean(values: number[]): number {
  return values.length ? sum(values) / values.length : 0;
}

export function assertNever(x: never, message = 'Unexpected value'): never {
  throw new Error(`${message}: ${JSON.stringify(x)}`);
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
