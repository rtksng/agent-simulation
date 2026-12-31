/**
 * One place that draws characters for the game and the pages. It uses the smooth "cute" renderer from
 * `@pixel/character-assets` when that package provides it, and otherwise draws the classic composed frames scaled
 * smoothly, so the app keeps working whichever character art is installed. Browser-only (uses a canvas).
 */
import * as Assets from '@pixel/character-assets';
import { SPRITE_ANIMATIONS, type AppearanceDescriptor } from '@pixel/shared';

export interface CharacterFrameSpec {
  /** Cell size in world units (map tiles are 16 units). */
  width: number;
  height: number;
  /** Feet position inside the cell (world units). */
  footX: number;
  footY: number;
}

export interface CharacterAnimationSpec {
  key: string;
  frames: number;
  frameRate: number;
  repeat: boolean;
  directional: boolean;
}

export type CharacterDirection = 'down' | 'left' | 'right' | 'up' | 'front';

/** The cute renderer's API, as agreed with `@pixel/character-assets` (present once that package ships it). */
interface CuteApi {
  CUTE_FRAME: CharacterFrameSpec;
  CUTE_ANIMATIONS: readonly CharacterAnimationSpec[];
  drawCuteCharacter(ctx: unknown, d: AppearanceDescriptor, anim: string, dir: CharacterDirection, frame: number, x: number, y: number, scale: number, opts?: { shadow?: boolean }): void;
  drawCutePortrait(ctx: unknown, d: AppearanceDescriptor, size: number): void;
}

const cute = Assets as unknown as Partial<CuteApi>;

/** True when the smooth cute characters are available. */
export const HAS_CUTE_CHARACTERS = typeof cute.drawCuteCharacter === 'function' && typeof cute.drawCutePortrait === 'function' && !!cute.CUTE_FRAME && !!cute.CUTE_ANIMATIONS;

/** Classic frames are 32×32 with the feet resting on row 29 (outline on row 30). */
const CLASSIC_FRAME: CharacterFrameSpec = { width: 32, height: 32, footX: 16, footY: 30 };

export const CHARACTER_FRAME: CharacterFrameSpec = HAS_CUTE_CHARACTERS ? cute.CUTE_FRAME! : CLASSIC_FRAME;
export const CHARACTER_ANIMATIONS: readonly CharacterAnimationSpec[] = HAS_CUTE_CHARACTERS ? cute.CUTE_ANIMATIONS! : SPRITE_ANIMATIONS;

function frameCanvas(buf: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = buf.width;
  c.height = buf.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height), 0, 0);
  return c;
}

/** Draw one animation frame with the feet at (x, y); `scale` is canvas pixels per world unit. */
export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  d: AppearanceDescriptor,
  anim: string,
  dir: CharacterDirection,
  frame: number,
  x: number,
  y: number,
  scale: number,
  opts: { shadow?: boolean } = {},
): void {
  if (HAS_CUTE_CHARACTERS) {
    cute.drawCuteCharacter!(ctx, d, anim, dir, frame, x, y, scale, opts);
    return;
  }
  const spec = SPRITE_ANIMATIONS.find((a) => a.key === anim) ?? SPRITE_ANIMATIONS[0]!;
  const buf = Assets.composeFrame(d, spec.key, spec.directional ? (dir === 'front' ? 'down' : dir) : 'front', frame % spec.frames);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frameCanvas(buf), x - CLASSIC_FRAME.footX * scale, y - CLASSIC_FRAME.footY * scale, CLASSIC_FRAME.width * scale, CLASSIC_FRAME.height * scale);
  ctx.restore();
}

/** Head-and-shoulders portrait filling size×size (transparent background). */
export function drawPortrait(ctx: CanvasRenderingContext2D, d: AppearanceDescriptor, size: number): void {
  if (HAS_CUTE_CHARACTERS) {
    cute.drawCutePortrait!(ctx, d, size);
    return;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frameCanvas(Assets.composePortrait(d)), 0, 0, size, size);
  ctx.restore();
}
