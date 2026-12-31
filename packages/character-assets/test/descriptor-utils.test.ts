import { describe, expect, it } from 'vitest';
import { AppearanceDescriptorSchema, DEFAULT_APPEARANCE, HAIR_STYLES, TOP_STYLES } from '@pixel/shared';
import {
  COMPOSER_VERSION,
  appearanceFromSeed,
  canonicalDescriptor,
  descriptorHash,
  normalizeDescriptor,
  npcAppearance,
  seedFromString,
} from '../src/index';

describe('descriptorHash', () => {
  it('is stable, versioned and well-formed', () => {
    const h = descriptorHash(DEFAULT_APPEARANCE);
    expect(h).toMatch(new RegExp(`^c${COMPOSER_VERSION}-[0-9a-f]{16}$`));
    expect(descriptorHash({ ...DEFAULT_APPEARANCE })).toBe(h);
    // Independent of key order and hex case.
    const reordered = Object.fromEntries(Object.entries(DEFAULT_APPEARANCE).reverse()) as typeof DEFAULT_APPEARANCE;
    expect(descriptorHash(reordered)).toBe(h);
    expect(descriptorHash({ ...DEFAULT_APPEARANCE, topColor: DEFAULT_APPEARANCE.topColor.toUpperCase() })).toBe(h);
  });

  it('pins the hash of the default look (changing it invalidates every cached sheet)', () => {
    expect(canonicalDescriptor(DEFAULT_APPEARANCE)).toBe(
      'skinTone=light;hairStyle=short;hairColor=brown;facialHair=none;glasses=none;eyeColor=brown;topStyle=tshirt;' +
        'topColor=#4a7bd0;bottomStyle=pants;bottomColor=#3b3f58;shoeColor=#5a3a2a;accessory=none;accessoryColor=#e05a5a',
    );
    expect(descriptorHash(DEFAULT_APPEARANCE)).toBe('c1-3f42ba49816a1105');
    expect(descriptorHash(structuredClone(DEFAULT_APPEARANCE))).toBe('c1-3f42ba49816a1105');
  });

  it('differs when any visible field changes', () => {
    const h = descriptorHash(DEFAULT_APPEARANCE);
    const hashes = new Set([h]);
    for (const style of HAIR_STYLES) hashes.add(descriptorHash({ ...DEFAULT_APPEARANCE, hairStyle: style }));
    for (const style of TOP_STYLES) hashes.add(descriptorHash({ ...DEFAULT_APPEARANCE, topStyle: style }));
    hashes.add(descriptorHash({ ...DEFAULT_APPEARANCE, shoeColor: '#000000' }));
    hashes.add(descriptorHash({ ...DEFAULT_APPEARANCE, accessoryColor: '#00ff00' }));
    // short + tshirt appear in both loops; everything else is unique.
    expect(hashes.size).toBe(1 + (HAIR_STYLES.length - 1) + (TOP_STYLES.length - 1) + 2);
  });
});

describe('appearanceFromSeed', () => {
  it('produces schema-valid descriptors', () => {
    for (let seed = 0; seed < 300; seed++) {
      const d = appearanceFromSeed(seed);
      const parsed = AppearanceDescriptorSchema.safeParse(d);
      expect(parsed.success, `seed ${seed}: ${JSON.stringify(d)}`).toBe(true);
    }
    expect(AppearanceDescriptorSchema.safeParse(appearanceFromSeed(-7)).success).toBe(true);
    expect(AppearanceDescriptorSchema.safeParse(appearanceFromSeed(2 ** 40 + 0.5)).success).toBe(true);
  });

  it('is deterministic and varied', () => {
    expect(appearanceFromSeed(12)).toEqual(appearanceFromSeed(12));
    const looks = Array.from({ length: 60 }, (_, i) => appearanceFromSeed(i));
    expect(new Set(looks.map(descriptorHash)).size).toBe(60);
    expect(new Set(looks.map((d) => d.hairStyle)).size).toBeGreaterThanOrEqual(9);
    expect(new Set(looks.map((d) => d.topStyle)).size).toBeGreaterThanOrEqual(6);
    expect(new Set(looks.map((d) => d.skinTone)).size).toBe(6);
  });

  it('keeps tops and bottoms readable (enough contrast)', () => {
    const luma = (hex: string): number => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    for (let seed = 0; seed < 200; seed++) {
      const d = appearanceFromSeed(seed);
      if (d.bottomStyle === 'jeans') continue; // denim blues are always allowed
      expect(Math.abs(luma(d.topColor) - luma(d.bottomColor)), `seed ${seed}`).toBeGreaterThanOrEqual(0.12);
    }
  });
});

describe('npcAppearance', () => {
  it('is deterministic per name and valid', () => {
    const a = npcAppearance('Barista Bo');
    expect(npcAppearance('Barista Bo')).toEqual(a);
    expect(npcAppearance('  barista bo ')).toEqual(a);
    expect(AppearanceDescriptorSchema.safeParse(a).success).toBe(true);
    expect(descriptorHash(npcAppearance('Librarian Lu'))).not.toBe(descriptorHash(a));
  });

  it('applies a tint as the top colour (normalised) and stays valid', () => {
    const d = npcAppearance('Guard', '#3A7');
    expect(d.topColor).toBe('#33aa77');
    expect(AppearanceDescriptorSchema.safeParse(d).success).toBe(true);
    expect(npcAppearance('Guard', 'not-a-colour')).toEqual(npcAppearance('Guard'));
  });

  it('seedFromString is stable and case/space-insensitive', () => {
    expect(seedFromString('Ada')).toBe(seedFromString(' ada '));
    expect(seedFromString('Ada')).not.toBe(seedFromString('Bea'));
    expect(Number.isInteger(seedFromString('x'))).toBe(true);
  });
});

describe('normalizeDescriptor', () => {
  it('fills defaults and lower-cases colours without throwing', () => {
    expect(normalizeDescriptor(undefined)).toEqual(DEFAULT_APPEARANCE);
    const n = normalizeDescriptor({ hairStyle: 'bun', topColor: '#ABCDEF', bottomColor: 'ff0000', shoeColor: 'nope' });
    expect(n.hairStyle).toBe('bun');
    expect(n.topColor).toBe('#abcdef');
    expect(n.bottomColor).toBe('#ff0000');
    expect(n.shoeColor).toBe(DEFAULT_APPEARANCE.shoeColor);
    expect(AppearanceDescriptorSchema.safeParse(n).success).toBe(true);
  });
});
