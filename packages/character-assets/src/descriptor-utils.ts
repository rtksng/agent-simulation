/**
 * Appearance descriptor utilities: stable hashing, normalisation, and deterministic generation of pleasant,
 * varied looks from a seed or an NPC name. Generated looks are purely visual — nothing about behaviour is encoded
 * or inferred.
 */
import {
  ACCESSORIES,
  type AppearanceDescriptor,
  BOTTOM_STYLES,
  DEFAULT_APPEARANCE,
  EYE_COLORS,
  FACIAL_HAIR,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  TOP_STYLES,
} from '@pixel/shared';
import { luma, normalizeHex, rgbToHsl } from './color';
import { COMPOSER_VERSION } from './version';

/** Canonical field order used for hashing (never reorder: it would change every hash). */
export const DESCRIPTOR_FIELDS = [
  'skinTone',
  'hairStyle',
  'hairColor',
  'facialHair',
  'glasses',
  'eyeColor',
  'topStyle',
  'topColor',
  'bottomStyle',
  'bottomColor',
  'shoeColor',
  'accessory',
  'accessoryColor',
] as const satisfies readonly (keyof AppearanceDescriptor)[];

const ENUMS = {
  skinTone: SKIN_TONES,
  hairStyle: HAIR_STYLES,
  hairColor: HAIR_COLORS,
  facialHair: FACIAL_HAIR,
  glasses: GLASSES,
  eyeColor: EYE_COLORS,
  topStyle: TOP_STYLES,
  bottomStyle: BOTTOM_STYLES,
  accessory: ACCESSORIES,
} as const;

const HEX_FIELDS = ['topColor', 'bottomColor', 'shoeColor', 'accessoryColor'] as const;
const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Return a fully valid descriptor: unknown enum values fall back to DEFAULT_APPEARANCE, colours are normalised to
 * lowercase `#rrggbb` (invalid colours fall back to the default). Never throws.
 */
export function normalizeDescriptor(d: Partial<AppearanceDescriptor> | null | undefined): AppearanceDescriptor {
  const src = (d ?? {}) as Record<string, unknown>;
  const out = { ...DEFAULT_APPEARANCE } as Record<string, string>;
  for (const [key, values] of Object.entries(ENUMS)) {
    const v = src[key];
    if (typeof v === 'string' && (values as readonly string[]).includes(v)) out[key] = v;
  }
  for (const key of HEX_FIELDS) {
    const v = src[key];
    if (typeof v === 'string' && HEX_RE.test(v.trim())) out[key] = normalizeHex(v.trim().startsWith('#') ? v.trim() : `#${v.trim()}`);
    else out[key] = normalizeHex(DEFAULT_APPEARANCE[key]);
  }
  return out as unknown as AppearanceDescriptor;
}

/** 32-bit FNV-1a over UTF-16 code units, as unsigned hex. */
function fnv1a(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Canonical string form of a descriptor (field order fixed, colours normalised). */
export function canonicalDescriptor(d: AppearanceDescriptor): string {
  const n = normalizeDescriptor(d);
  return DESCRIPTOR_FIELDS.map((k) => `${k}=${n[k]}`).join(';');
}

/**
 * Stable hash of a descriptor, e.g. `c1-3f2a9b0c7d1e4f56`. Equal descriptors (ignoring hex case) always hash the
 * same; the `cN-` prefix is the composer art version, so cached sprite sheets are regenerated after art changes.
 */
export function descriptorHash(d: AppearanceDescriptor): string {
  const canon = canonicalDescriptor(d);
  return `c${COMPOSER_VERSION}-${fnv1a(canon)}${fnv1a(canon, 0x9e3779b9)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Seeded generation
// ---------------------------------------------------------------------------------------------------------------

/** mulberry32 — tiny deterministic PRNG. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(rand: () => number, entries: readonly (readonly [T, number])[]): T {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of entries) {
    r -= w;
    if (r < 0) return v;
  }
  return entries[entries.length - 1]![0];
}

function pick<T>(rand: () => number, values: readonly T[]): T {
  return values[Math.floor(rand() * values.length) % values.length]!;
}

/** Curated, friendly garment colours (tops) — saturated enough to read at 32 px, never neon. */
const TOP_COLORS = [
  '#e06c5a', '#f0a04b', '#e9c46a', '#7bc47f', '#4fb0a5', '#4a90d9', '#6c7fe0', '#9a6ad6', '#d672b0', '#ece6da',
  '#3d4a6b', '#c9584c', '#5f8f5a', '#d4a373', '#8ecae6', '#f4a99a', '#b5838d', '#457b9d', '#2a9d8f', '#f4a261',
  '#e76f51', '#8a5cc2', '#e5739f', '#58a4b0', '#a3b86c', '#f2cc8f',
] as const;

/** Neutral / denim bottoms that pair with anything. */
const BOTTOM_COLORS = [
  '#3b4a6b', '#4a6fa5', '#2f3640', '#c2b280', '#6b4f3a', '#e8e0cf', '#55613a', '#262838', '#8a8f99', '#7a3e48',
  '#5c6f8f', '#a68a64',
] as const;

const SHOE_COLORS = ['#5a3a2a', '#3a2a22', '#24222c', '#ece8e0', '#8a4a3a', '#2f3e5c', '#c8a070', '#b04a4a'] as const;

const ACCENT_COLORS = [
  '#e05a5a', '#f2c14e', '#5ab0e0', '#e07ab8', '#7ac77a', '#9a7ae0', '#f08a4b', '#f7f3ea', '#3a3a4a', '#ff8fa3',
  '#4fc3b0', '#ffd166',
] as const;

function hueDistance(a: string, b: string): number {
  const ha = rgbToHsl(a);
  const hb = rgbToHsl(b);
  if (ha.s < 0.12 || hb.s < 0.12) return 180;
  const d = Math.abs(ha.h - hb.h) % 360;
  return d > 180 ? 360 - d : d;
}

/** Pick a bottom colour with enough contrast against the top so the silhouette reads. */
function pickBottom(rand: () => number, top: string): string {
  for (let i = 0; i < 8; i++) {
    const c = pick(rand, BOTTOM_COLORS);
    if (Math.abs(luma(c) - luma(top)) >= 0.14) return c;
  }
  return luma(top) > 0.5 ? '#2f3640' : '#e8e0cf';
}

/** Accent that is clearly different from the top (complement or contrasting neutral). */
function pickAccent(rand: () => number, top: string): string {
  for (let i = 0; i < 10; i++) {
    const c = pick(rand, ACCENT_COLORS);
    if (hueDistance(c, top) >= 50 || Math.abs(luma(c) - luma(top)) > 0.3) return c;
  }
  return '#f2c14e';
}

/**
 * Deterministic, pleasant and varied appearance for a seed (same seed → same look, in Node and the browser).
 * Colours come from curated palettes with contrast checks so outfits stay harmonious.
 */
export function appearanceFromSeed(seed: number): AppearanceDescriptor {
  const rand = rng((Math.floor(seed) ^ 0x5bd1e995) >>> 0);
  rand();
  const hairColor = pickWeighted(rand, [
    ['black', 3],
    ['dark_brown', 3],
    ['brown', 3],
    ['auburn', 1.4],
    ['blonde', 2],
    ['platinum', 0.7],
    ['red', 1],
    ['gray', 0.7],
    ['white', 0.4],
    ['blue', 0.5],
    ['pink', 0.5],
    ['green', 0.35],
  ] as const);
  const hairStyle = pickWeighted(rand, [
    ['short', 1.4],
    ['long', 1.3],
    ['bob', 1],
    ['curly', 1],
    ['spiky', 0.8],
    ['ponytail', 1],
    ['bun', 0.9],
    ['buzz', 0.6],
    ['bald', 0.35],
    ['wavy', 1],
    ['afro', 0.7],
    ['braids', 0.8],
  ] as const);
  const topColor = pick(rand, TOP_COLORS);
  const topStyle = pick(rand, TOP_STYLES);
  const bottomStyle = pickWeighted(rand, [
    ['pants', 3],
    ['jeans', 3],
    ['shorts', 1.2],
    ['skirt', 1.4],
  ] as const);
  const bottomColor = bottomStyle === 'jeans' && rand() < 0.7 ? pick(rand, ['#4a6fa5', '#3b5a8a', '#5c7fb0'] as const) : pickBottom(rand, topColor);
  return {
    skinTone: pick(rand, SKIN_TONES),
    hairStyle,
    hairColor,
    facialHair: pickWeighted(rand, [
      ['none', 6],
      ['stubble', 1],
      ['mustache', 0.6],
      ['beard', 1],
      ['goatee', 0.6],
    ] as const),
    glasses: pickWeighted(rand, [
      ['none', 6],
      ['round', 1.2],
      ['square', 1.2],
      ['sunglasses', 0.5],
    ] as const),
    eyeColor: pickWeighted(rand, [
      ['dark', 3],
      ['brown', 3],
      ['blue', 1.5],
      ['green', 1],
      ['gray', 0.8],
    ] as const),
    topStyle,
    topColor,
    bottomStyle,
    bottomColor,
    shoeColor: pick(rand, SHOE_COLORS),
    accessory: pickWeighted(rand, [
      ['none', 4],
      ...ACCESSORIES.filter((a) => a !== 'none').map((a) => [a, 1] as const),
    ]),
    accessoryColor: pickAccent(rand, topColor),
  };
}

/** Deterministic seed from text (FNV-1a). */
export function seedFromString(text: string): number {
  return parseInt(fnv1a(text.trim().replace(/\s+/g, ' ').toLowerCase()), 16) >>> 0;
}

/**
 * Deterministic NPC look from a name. An optional tint (any `#rgb`/`#rrggbb`) becomes the top colour, e.g. to
 * colour-code staff of a location; the bottom is re-picked if it would clash with the tint.
 */
export function npcAppearance(name: string, tint?: string): AppearanceDescriptor {
  const seed = seedFromString(`npc:${name.trim()}`);
  const base = appearanceFromSeed(seed);
  if (!tint || !HEX_RE.test(tint.trim())) return base;
  const top = normalizeHex(tint.trim().startsWith('#') ? tint.trim() : `#${tint.trim()}`);
  const rand = rng(seed ^ 0x2545f491);
  const bottomColor = Math.abs(luma(base.bottomColor) - luma(top)) >= 0.14 ? base.bottomColor : pickBottom(rand, top);
  return { ...base, topColor: top, bottomColor, accessoryColor: hueDistance(base.accessoryColor, top) < 50 ? pickAccent(rand, top) : base.accessoryColor };
}
