import { describe, expect, it } from 'vitest';
import { SOCIETY_ENVIRONMENT, getChallenge } from '@pixel/challenge-engine';
import { TILE_SIZE, paintTile, tileVariantCount } from '../src/art';
import { paintMapImage } from '../src/phaser/map-image';
import { tileNeighbors, variantAt } from '../src/phaser/logic';

describe('paintMapImage', () => {
  it('paints every tile of the society map at its place', () => {
    const env = SOCIETY_ENVIRONMENT;
    const img = paintMapImage(env);
    expect(img.width).toBe(env.width * TILE_SIZE);
    expect(img.height).toBe(env.height * TILE_SIZE);
    expect(img.data.length).toBe(img.width * img.height * 4);
    // Spot-check a few tiles against the painter.
    for (const [tx, ty] of [
      [0, 0],
      [10, 7],
      [env.width - 1, env.height - 1],
      [Math.floor(env.width / 2), Math.floor(env.height / 2)],
    ] as Array<[number, number]>) {
      const kind = env.legend[env.tiles[ty]![tx]!]!.kind;
      const tile = paintTile(kind, env.theme, variantAt(tx, ty, tileVariantCount(kind)), tileNeighbors(env, tx, ty));
      for (const y of [0, 7, 15]) {
        const row = tile.data.subarray(y * TILE_SIZE * 4, (y + 1) * TILE_SIZE * 4);
        const at = ((ty * TILE_SIZE + y) * img.width + tx * TILE_SIZE) * 4;
        expect(Array.from(img.data.subarray(at, at + TILE_SIZE * 4))).toEqual(Array.from(row));
      }
    }
  });

  it('is deterministic and fully opaque for a challenge room', () => {
    const env = getChallenge(1).environment;
    const a = paintMapImage(env);
    const b = paintMapImage(env);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
    let transparent = 0;
    for (let i = 3; i < a.data.length; i += 4) if (a.data[i] === 0) transparent++;
    expect(transparent).toBe(0);
  });
});
