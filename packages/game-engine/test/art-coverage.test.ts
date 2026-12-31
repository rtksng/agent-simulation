import { describe, expect, it } from 'vitest';
import type { PixelBuffer } from '@pixel/character-assets';
import type { EnvironmentDefinition, TileKind } from '@pixel/sim-core';
import { SOCIETY_ENVIRONMENT, getChallenge } from '@pixel/challenge-engine';
import { THEMES, TILE_SIZE, hasPropPainter, paintProp, paintTile, tileVariantAt, type TileNeighbors } from '../src/art';

const ENVS: EnvironmentDefinition[] = [SOCIETY_ENVIRONMENT, ...Array.from({ length: 15 }, (_, i) => getChallenge(i + 1).environment)];

const coverage = (b: PixelBuffer) => {
  let any = 0;
  let solid = 0;
  for (let i = 3; i < b.data.length; i += 4) {
    if (b.data[i]! > 0) any++;
    if (b.data[i]! === 255) solid++;
  }
  return { any, solid, total: b.width * b.height };
};

describe('world art coverage of the society map and all 15 challenge environments', () => {
  it('loads 16 environments whose themes all have palettes', () => {
    expect(ENVS).toHaveLength(16);
    for (const env of ENVS) expect(THEMES[env.theme], `${env.id} theme ${env.theme}`).toBeDefined();
  });

  it('paints every prop placement with a dedicated painter, frames sized to the footprint', () => {
    const fallbacks: string[] = [];
    for (const env of ENVS)
      for (const p of env.props) {
        if (!hasPropPainter(p.kind)) fallbacks.push(`${env.id}: ${p.kind}`);
        const art = paintProp(p, env.theme);
        const where = `${env.id} ${p.id} (${p.kind} ${p.w}x${p.h})`;
        expect(art.frames.length, where).toBeGreaterThanOrEqual(1);
        for (const f of art.frames) {
          expect(f.width, where).toBe(art.frames[0]!.width);
          expect(f.height, where).toBe(art.frames[0]!.height);
        }
        expect(art.frames[0]!.width + art.offsetX, where).toBeGreaterThanOrEqual(p.w * TILE_SIZE);
        expect(art.frames[0]!.height + art.offsetY, where).toBeGreaterThanOrEqual(p.h * TILE_SIZE);
        if (p.animation && p.animation !== 'none') expect(art.frames.length, where).toBeGreaterThan(1);
      }
    expect(fallbacks).toEqual([]);
  });

  it('paints every tile of every environment (with neighbours) as an opaque 16×16 tile', () => {
    for (const env of ENVS) {
      const kindAt = (x: number, y: number): TileKind | undefined => {
        const ch = env.tiles[y]?.[x];
        return ch === undefined ? undefined : env.legend[ch]?.kind;
      };
      const seen = new Set<string>();
      for (let y = 0; y < env.height; y++)
        for (let x = 0; x < env.width; x++) {
          const kind = kindAt(x, y)!;
          expect(kind, `${env.id} @${x},${y}`).toBeDefined();
          const nb: TileNeighbors = { n: kindAt(x, y - 1), s: kindAt(x, y + 1), e: kindAt(x + 1, y), w: kindAt(x - 1, y) };
          const key = `${kind}|${nb.n}|${nb.s}|${nb.e}|${nb.w}|${tileVariantAt(kind, x, y)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const t = paintTile(kind, env.theme, tileVariantAt(kind, x, y), nb);
          expect(t.width).toBe(16);
          const { any, solid, total } = coverage(t);
          if (kind === 'void') expect(any).toBe(0);
          else expect(solid, `${env.id} ${kind}`).toBe(total);
        }
    }
  });

  it('keeps field_lines used as a whole-area object footprint (C14 maze navigator) fully transparent', () => {
    const c14 = getChallenge(14).environment;
    const nav = c14.props.filter((p) => p.kind === 'field_lines');
    for (const p of nav) for (const f of paintProp(p, c14.theme).frames) expect(coverage(f).any, p.id).toBe(0);
  });

  it('draws sports chalk lines faintly — never as a solid object', () => {
    const c8 = getChallenge(8).environment;
    for (const p of c8.props.filter((q) => q.kind === 'field_lines')) {
      const { any, solid, total } = coverage(paintProp(p, c8.theme).frames[0]!);
      expect(any).toBeGreaterThan(0);
      expect(solid).toBe(0);
      expect(any / total).toBeLessThan(0.15);
    }
  });
});
