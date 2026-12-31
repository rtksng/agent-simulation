import type { EnvironmentDefinition } from '@pixel/sim-core';
import { TILE_SIZE, paintTile, tileVariantCount } from '../art';
import type { HdImage } from './hd-client';
import { tileNeighbors, variantAt } from './logic';

/** Paint a whole environment's floor and walls into one RGBA image (deterministic; no DOM needed). */
export function paintMapImage(env: EnvironmentDefinition): HdImage {
  const w = env.width * TILE_SIZE;
  const h = env.height * TILE_SIZE;
  const data = new Uint8ClampedArray(w * h * 4);
  const cache = new Map<string, Uint8ClampedArray>();
  for (let ty = 0; ty < env.height; ty++) {
    const row = env.tiles[ty] ?? '';
    for (let tx = 0; tx < env.width; tx++) {
      const kind = env.legend[row[tx] ?? '']?.kind ?? 'void';
      const nb = tileNeighbors(env, tx, ty);
      const variant = variantAt(tx, ty, tileVariantCount(kind));
      const ck = `${kind}|${variant}|${nb.n}|${nb.e}|${nb.s}|${nb.w}`;
      let tile = cache.get(ck);
      if (!tile) {
        tile = paintTile(kind, env.theme, variant, nb).data as Uint8ClampedArray;
        cache.set(ck, tile);
      }
      for (let y = 0; y < TILE_SIZE; y++) {
        const src = y * TILE_SIZE * 4;
        data.set(tile.subarray(src, src + TILE_SIZE * 4), ((ty * TILE_SIZE + y) * w + tx * TILE_SIZE) * 4);
      }
    }
  }
  return { width: w, height: h, data };
}
