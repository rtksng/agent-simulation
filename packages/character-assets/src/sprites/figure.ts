/**
 * Figure assembly: paints every part in the right order for the view, applies the tinted 1-px outline, and
 * composites the ground shadow and frame effects into one 32×32 frame.
 */
import type { AppearanceDescriptor, SpriteDirection } from '@pixel/shared';
import { PixelBuffer, type RGBA, mix } from '../pixel';
import type { CharacterPalette, Ramp } from '../palettes';
import { flipBufferX } from '../image-ops';
import { Layer, MAT } from './layer';
import { type ArmLayer, armLayerOf, drawArm, drawGroundShadow, drawLegs, drawSeatedSkirt, drawTorso } from './body';
import { castHairShadow, drawFace, drawHead } from './head';
import { drawHair } from './hair';
import { drawAccessoryUnderHair, drawFacialHair, drawGlasses, drawHeadAccessory, drawScarf } from './details';
import { drawPen, drawProp, drawSparkles, drawThoughtDots } from './props';
import { poseFor } from './poses';
import { type Ctx, FRAME, type Pose, anchorsFor } from './types';

function drawArms(ctx: Ctx, layer: ArmLayer): void {
  // Paint the far / screen-right arm first so overlaps resolve consistently.
  for (const i of [1, 0] as const) if (armLayerOf(ctx, i) === layer) drawArm(ctx, i);
}

/** Paint the (un-outlined) figure for a pose. */
export function paintFigure(d: AppearanceDescriptor, pal: CharacterPalette, pose: Pose, size = FRAME): Layer {
  const layer = new Layer(size, size);
  const ctx: Ctx = { d, pal, pose, a: anchorsFor(pose), layer };
  const headDetails = (): void => {
    drawHead(ctx);
    drawFace(ctx);
    drawFacialHair(ctx);
    drawAccessoryUnderHair(ctx);
    drawHair(ctx, 'over');
    castHairShadow(ctx);
    drawGlasses(ctx);
    drawHeadAccessory(ctx);
  };
  switch (pose.view) {
    case 'front':
      drawHair(ctx, 'under');
      drawArms(ctx, 'back');
      drawLegs(ctx);
      drawTorso(ctx);
      drawSeatedSkirt(ctx);
      drawScarf(ctx);
      drawProp(ctx);
      drawArms(ctx, 'body');
      headDetails();
      drawArms(ctx, 'front');
      drawPen(ctx);
      break;
    case 'back':
      drawArms(ctx, 'back');
      drawLegs(ctx);
      drawTorso(ctx);
      drawSeatedSkirt(ctx);
      drawScarf(ctx);
      drawHead(ctx);
      drawHair(ctx, 'under');
      drawHair(ctx, 'over');
      drawHeadAccessory(ctx);
      drawArms(ctx, 'body');
      drawArms(ctx, 'front');
      break;
    case 'side':
      if (armLayerOf(ctx, 1) === 'back') drawArm(ctx, 1);
      drawLegs(ctx);
      drawTorso(ctx);
      drawSeatedSkirt(ctx);
      drawScarf(ctx);
      drawHair(ctx, 'under');
      headDetails();
      drawArm(ctx, 0);
      break;
  }
  return layer;
}

function rampForMat(pal: CharacterPalette, m: number): Ramp | null {
  switch (m) {
    case MAT.skin:
    case MAT.mouth:
      return pal.skin;
    case MAT.hair:
      return pal.hair;
    case MAT.top:
      return pal.top;
    case MAT.inner:
      return pal.inner;
    case MAT.bottom:
      return pal.bottom;
    case MAT.shoe:
      return pal.shoe;
    case MAT.accessory:
      return pal.accessory;
    default:
      return null;
  }
}

/**
 * Selective outline: every transparent pixel touching the figure (4-neighbourhood, so corners stay round) becomes
 * a dark ink tinted by the material it borders — warm brown next to skin, deep hue next to clothing.
 */
export function outlineFigure(layer: Layer, pal: CharacterPalette): PixelBuffer {
  const out = layer.buf.clone();
  const { width, height } = layer;
  const cache = new Map<number, RGBA>();
  const inkFor = (m: number): RGBA => {
    let c = cache.get(m);
    if (!c) {
      const r = rampForMat(pal, m);
      c = r ? mix(r.outline, pal.ink, 0.55) : pal.ink;
      c[3] = 255;
      cache.set(m, c);
    }
    return c;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (layer.alphaAt(x, y) > 0) continue;
      // Prefer the neighbour below / beside (reads as the object's own rim), then above.
      const order = [
        [x, y + 1],
        [x + 1, y],
        [x - 1, y],
        [x, y - 1],
      ] as const;
      for (const [nx, ny] of order) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (layer.alphaAt(nx, ny) > 128) {
          out.px(x, y, inkFor(layer.matAt(nx, ny)));
          break;
        }
      }
    }
  return out;
}

/** Render one complete 32×32 frame (shadow + outlined figure + effects), facing the given direction. */
export function renderPoseFrame(d: AppearanceDescriptor, pal: CharacterPalette, pose: Pose): PixelBuffer {
  const fig = paintFigure(d, pal, pose);
  const frame = new PixelBuffer(FRAME, FRAME);
  drawGroundShadow(frame, pose.lift, pose.view);
  frame.blit(outlineFigure(fig, pal), 0, 0);
  if (pose.thought > 0) drawThoughtDots(frame, pose.thought, anchorsFor(pose).headY, pal.ink);
  if (pose.sparkle >= 0) drawSparkles(frame, pose.sparkle, pal.sparkle);
  return pose.mirrored ? flipBufferX(frame) : frame;
}

export function renderFrame(
  d: AppearanceDescriptor,
  pal: CharacterPalette,
  animation: string,
  direction: SpriteDirection | 'front',
  frame: number,
): PixelBuffer {
  return renderPoseFrame(d, pal, poseFor(animation, direction, frame));
}
