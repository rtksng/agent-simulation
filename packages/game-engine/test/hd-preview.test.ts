/**
 * Visual QA for the HD upscaler: before (nearest-neighbour 3×) | after (HD 3×) pairs. Skipped unless ART_PREVIEW=1:
 *   PowerShell: $env:ART_PREVIEW='1'; npx vitest run packages/game-engine/test/hd-preview.test.ts
 *   Bash:       ART_PREVIEW=1 npx vitest run packages/game-engine/test/hd-preview.test.ts
 * Writes packages/game-engine/preview/hd-*.png.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import { PixelBuffer } from '@pixel/character-assets';
import { PROP_KINDS, SOCIETY_ENVIRONMENT, getChallenge } from '@pixel/challenge-engine';
import { defaultPropFootprint, paintProp, paintTile } from '../src/art';
import { createHdUpscaler } from '../src/hd/upscale';
import { crop, encodePng, renderEnvironment, renderEnvironmentHd, scaleNearest, sideBySide, upscaleBuffer } from './art-helpers';

const OUT = fileURLToPath(new URL('../preview/', import.meta.url));
const enabled = process.env.ART_PREVIEW === '1';

function save(name: string, buf: PixelBuffer): void {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}${name}.png`, encodePng(buf));
}

/** before | after for a region (in 1× pixels) of an environment. */
function pair(name: string, before1x: PixelBuffer, after3x: PixelBuffer, x: number, y: number, w: number, h: number): void {
  const b = scaleNearest(crop(before1x, x, y, w, h), 3);
  const a = crop(after3x, x * 3, y * 3, w * 3, h * 3);
  save(name, sideBySide(b, a));
}

describe.skipIf(!enabled)('HD previews (before | after, factor 3)', () => {
  const hd = createHdUpscaler();

  it('society crops', () => {
    const m = 24;
    const before = renderEnvironment(SOCIETY_ENVIRONMENT, m, { bakedText: false });
    const after = renderEnvironmentHd(SOCIETY_ENVIRONMENT, hd, 3, m);
    pair('hd-society-plaza', before, after, m + 15 * 16, m + 12 * 16, 24 * 16, 13 * 16);
    pair('hd-society-north', before, after, m + 0 * 16, m + 0 * 16, 26 * 16, 12 * 16);
    pair('hd-society-south', before, after, m + 30 * 16, m + 24 * 16, 26 * 16, 12 * 16);
    pair('hd-society-garden', before, after, m + 0 * 16, m + 22 * 16, 30 * 16, 14 * 16);
  });

  it('three rooms', () => {
    for (const n of [1, 3, 14]) {
      const env = getChallenge(n).environment;
      const before = renderEnvironment(env, 8, { bakedText: false });
      const after = renderEnvironmentHd(env, hd, 3, 8);
      save(`hd-room-c${String(n).padStart(2, '0')}-${env.theme}`, sideBySide(scaleNearest(before, 3), after));
    }
  });

  it('props sheet', () => {
    const maxW = 560;
    const items: Array<{ x: number; y: number; img: PixelBuffer }> = [];
    let x = 6;
    let y = 6;
    let rowH = 0;
    for (const kind of PROP_KINDS) {
      const [w, h] = defaultPropFootprint(kind);
      const art = paintProp({ kind, w, h, label: kind.replace(/_/g, ' ') }, 'society', { bakedText: false });
      const img = art.frames[0]!;
      if (x + img.width + 6 > maxW) {
        x = 6;
        y += rowH + 6;
        rowH = 0;
      }
      items.push({ x, y, img });
      x += img.width + 6;
      rowH = Math.max(rowH, img.height);
    }
    const sheetH = y + rowH + 6;
    const floor = new PixelBuffer(maxW, sheetH);
    for (let ty = 0; ty < sheetH; ty += 16) for (let tx = 0; tx < maxW; tx += 16) floor.blit(paintTile('floor_wood', 'society', ((tx >> 4) * 7 + (ty >> 4) * 3) % 4), tx, ty);
    const before = floor.clone();
    for (const it2 of items) before.blit(it2.img, it2.x, it2.y);
    const after = upscaleBuffer(hd, floor, 3);
    for (const it2 of items) after.blit(upscaleBuffer(hd, it2.img, 3), it2.x * 3, it2.y * 3);
    const half = Math.ceil(sheetH / 2);
    save('hd-props-top', sideBySide(scaleNearest(crop(before, 0, 0, maxW, half), 3), crop(after, 0, 0, maxW * 3, half * 3)));
    save('hd-props-bottom', sideBySide(scaleNearest(crop(before, 0, half, maxW, sheetH - half), 3), crop(after, 0, half * 3, maxW * 3, (sheetH - half) * 3)));
  });
});
