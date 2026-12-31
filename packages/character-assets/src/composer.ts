/**
 * Procedural chibi sprite-sheet composer. Pure TypeScript: the same code produces identical pixels in Node (for
 * cached PNG sheets) and in the browser (for Phaser textures).
 *
 * The composer only draws what the appearance descriptor says; it never infers anything else from appearance.
 */
import { type AppearanceDescriptor, SPRITE_FRAME_SIZE, type SpriteDirection, spriteSheetLayout } from '@pixel/shared';
import { PixelBuffer } from './pixel';
import { characterPalette } from './palettes';
import { pasteBuffer } from './image-ops';
import { normalizeDescriptor } from './descriptor-utils';
import { renderFrame } from './sprites/figure';

/** Bumped whenever the art changes so cached sheets keyed by `descriptorHash` are regenerated. */
export { COMPOSER_VERSION } from './version';

export type SpriteSheetLayout = ReturnType<typeof spriteSheetLayout>;

export interface ComposedCharacter {
  /** Transparent RGBA sheet, `layout.width` × `layout.height`. */
  sheet: PixelBuffer;
  layout: SpriteSheetLayout;
}

/**
 * Render every animation frame of a character into a sheet laid out exactly as `spriteSheetLayout()`
 * (rows = animation × direction, columns = frames, 32×32 cells). Unused cells stay transparent.
 */
export function composeCharacter(d: AppearanceDescriptor): ComposedCharacter {
  const desc = normalizeDescriptor(d);
  const layout = spriteSheetLayout();
  const sheet = new PixelBuffer(layout.width, layout.height);
  const pal = characterPalette(desc);
  for (const row of layout.rows) {
    for (let f = 0; f < row.frames; f++) {
      const frame = renderFrame(desc, pal, row.animation, row.direction, f);
      pasteBuffer(sheet, frame, f * SPRITE_FRAME_SIZE, row.row * SPRITE_FRAME_SIZE);
    }
  }
  return { sheet, layout };
}

/** Render a single 32×32 frame (handy for editor previews without composing the whole sheet). */
export function composeFrame(
  d: AppearanceDescriptor,
  animation: string,
  direction: SpriteDirection | 'front',
  frame: number,
): PixelBuffer {
  const desc = normalizeDescriptor(d);
  return renderFrame(desc, characterPalette(desc), animation, direction, frame);
}
