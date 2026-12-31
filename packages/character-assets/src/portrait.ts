/**
 * 48×48 bust portrait (head + shoulders, front view) for UI cards.
 *
 * The front idle figure is painted without an outline, cropped around the head and shoulders and doubled with
 * Scale2x (rounded curves instead of blocky staircases). The face is then re-drawn at the doubled resolution for
 * extra detail (4×4 eyes with shine, soft blush, small mouth) and a crisp 1-px tinted outline is applied at the
 * final size.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import { PixelBuffer, type RGBA, mix } from './pixel';
import { type CharacterPalette, characterPalette } from './palettes';
import { withAlpha } from './color';
import { cropBuffer, scale2x } from './image-ops';
import { normalizeDescriptor } from './descriptor-utils';
import { paintFigure } from './sprites/figure';
import { poseFor } from './sprites/poses';
import { anchorsFor } from './sprites/types';
import { BLUSH_Y, EYE_L, EYE_R, EYE_Y, MOUTH_Y } from './sprites/head';

export const PORTRAIT_SIZE = 48;

/** Crop window in 32×32 frame pixels; Scale2x turns it into the 48×48 portrait. */
const CROP = { x: 4, y: 1, size: 24 } as const;

export function composePortrait(d: AppearanceDescriptor): PixelBuffer {
  const desc = normalizeDescriptor(d);
  const pal = characterPalette(desc);
  const pose = poseFor('idle', 'down', 0);
  const fig = paintFigure(desc, pal, pose);
  const a = anchorsFor(pose);
  const big = scale2x(cropBuffer(fig.buf, CROP.x, CROP.y, CROP.size, CROP.size));
  const hx = (x: number): number => (a.headX + x - CROP.x) * 2;
  const hy = (y: number): number => (a.headY + y - CROP.y) * 2;
  detailFace(big, desc, pal, hx, hy);
  return outline(big, pal.ink);
}

function detailFace(
  buf: PixelBuffer,
  d: AppearanceDescriptor,
  pal: CharacterPalette,
  hx: (x: number) => number,
  hy: (y: number) => number,
): void {
  if (d.glasses !== 'sunglasses') {
    const { iris, pupil, shine } = pal.eye;
    const lash = mix(pupil, pal.skin.outline, 0.3);
    const rim = mix(iris, [255, 255, 255, 255], 0.32);
    for (const ex of [EYE_L, EYE_R]) {
      const x = hx(ex);
      const y = hy(EYE_Y);
      // 4×6 anime eye: rounded lash line, pupil, 2-px shine at the upper-left, iris with a lighter lower rim.
      buf.rect(x, y, 4, 6, pal.skin.base);
      buf.rect(x + 1, y, 2, 1, lash);
      buf.rect(x, y + 1, 4, 1, lash);
      buf.rect(x, y + 2, 4, 2, pupil);
      buf.rect(x, y + 4, 4, 1, iris);
      buf.px(x + 1, y + 5, rim).px(x + 2, y + 5, rim);
      buf.px(x, y + 2, shine).px(x + 1, y + 2, shine).px(x, y + 3, shine);
      buf.px(x + 3, y + 4, rim);
    }
  }
  // Soft blush ovals under the eyes.
  const blush = withAlpha(pal.skin.blush, 120);
  for (const bx of [2, 10]) {
    const x = hx(bx);
    const y = hy(BLUSH_Y);
    buf.rect(x + 1, y, 2, 1, blush).rect(x, y + 1, 4, 1, blush);
  }
  // Small neat mouth (unless facial hair frames it).
  if (d.facialHair === 'none' || d.facialHair === 'stubble') {
    const mx = hx(6);
    const my = hy(MOUTH_Y);
    buf.rect(mx, my, 4, 2, pal.skin.base);
    buf.px(mx, my, pal.mouth.line).px(mx + 1, my + 1, pal.mouth.line).px(mx + 2, my + 1, pal.mouth.line).px(mx + 3, my, pal.mouth.line);
  }
}

function outline(buf: PixelBuffer, ink: RGBA): PixelBuffer {
  const out = buf.clone();
  for (let y = 0; y < buf.height; y++)
    for (let x = 0; x < buf.width; x++) {
      if (buf.get(x, y)[3] > 0) continue;
      for (const [nx, ny] of [
        [x, y + 1],
        [x + 1, y],
        [x - 1, y],
        [x, y - 1],
      ] as const) {
        if (!buf.inBounds(nx, ny)) continue;
        const c = buf.get(nx, ny);
        if (c[3] > 128) {
          const o = mix(c, ink, 0.78);
          o[3] = 255;
          out.px(x, y, o);
          break;
        }
      }
    }
  return out;
}
