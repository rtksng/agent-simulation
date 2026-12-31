/**
 * Shared types and frame geometry for the sprite painters.
 *
 * Frame geometry (32×32, symmetric around the vertical line between columns 15 and 16, so x mirrors to 31 - x):
 *   head   14×13 at x 9..22, y 6..18 (ears at x 8 and 23)       → big chibi head
 *   torso  8 wide at x 12..19, y 19..23 (arms at x 10..11 / 20..21)
 *   hips   y 24, legs y 25..27, shoes y 28..29 (baseline), outline at y 30, ground shadow centred under the feet
 * Profile ('side') views are always painted facing LEFT and mirrored afterwards for 'right'.
 */
import type { AppearanceDescriptor } from '@pixel/shared';
import type { CharacterPalette } from '../palettes';
import type { Layer } from './layer';

export const FRAME = 32;
/** x' = MIRROR - x mirrors a column across the frame's centre line. */
export const MIRROR = FRAME - 1;
export const HEAD_X = 9;
export const HEAD_Y = 6;
export const HEAD_W = 14;
export const HEAD_H = 13;
export const SHOULDER_Y = 19;
export const HIP_Y = 24;
export const GROUND_Y = 29;

export type View = 'front' | 'back' | 'side';
export type EyeState = 'open' | 'closed' | 'happy' | 'down' | 'up';
export type MouthState = 'closed' | 'smile' | 'open' | 'wide';

/** Semantic arm poses; each painter turns them into a polyline for its view. */
export type ArmPose =
  | { readonly kind: 'rest'; readonly swing: number }
  | { readonly kind: 'run'; readonly swing: number }
  | { readonly kind: 'up'; readonly amount: number }
  | { readonly kind: 'chin' }
  | { readonly kind: 'reach'; readonly amount: number; readonly dy: number }
  | { readonly kind: 'type'; readonly dy: number }
  | { readonly kind: 'hold'; readonly dy: number }
  | { readonly kind: 'gesture'; readonly amount: number }
  | { readonly kind: 'pen'; readonly dx: number; readonly dy: number };

export interface LegPose {
  /** Horizontal foot offset (side view: negative = forward stride). */
  readonly dx: number;
  /** Foot raised by this many pixels. */
  readonly lift: number;
}

export type PropKind = 'book' | 'clipboard';

export interface Pose {
  readonly view: View;
  /** True when the painted (left-facing) frame will be mirrored to face right. */
  readonly mirrored: boolean;
  /** Whole-figure vertical offset (negative = in the air). */
  readonly lift: number;
  /** Torso + head vertical offset (positive = down). */
  readonly bodyDy: number;
  /** Extra head offset relative to the torso (positive = down, sinks into the collar). */
  readonly headDy: number;
  /** Horizontal head offset (lean). */
  readonly headDx: number;
  readonly sit: boolean;
  /** front/back: [screen-left, screen-right]; side: [near, far]. */
  readonly legs: readonly [LegPose, LegPose];
  /** front/back: [screen-left, screen-right]; side: [near, far]. */
  readonly arms: readonly [ArmPose, ArmPose];
  readonly eyes: EyeState;
  readonly mouth: MouthState;
  readonly prop: { readonly kind: PropKind; readonly frame: number } | null;
  /** Number of thought dots shown above the head (0..3). */
  readonly thought: number;
  /** Sparkle phase for celebrate (-1 = none). */
  readonly sparkle: number;
}

/** Frame-space anchor positions resolved from a pose. */
export interface Anchors {
  readonly headX: number;
  readonly headY: number;
  readonly shoulderY: number;
  readonly hipY: number;
  readonly groundY: number;
}

export interface Ctx {
  readonly d: AppearanceDescriptor;
  readonly pal: CharacterPalette;
  readonly pose: Pose;
  readonly a: Anchors;
  readonly layer: Layer;
}

export function anchorsFor(pose: Pose): Anchors {
  const sitDrop = pose.sit ? 3 : 0;
  const bodyY = pose.lift + pose.bodyDy + sitDrop;
  return {
    headX: HEAD_X + pose.headDx,
    headY: HEAD_Y + bodyY + pose.headDy,
    shoulderY: SHOULDER_Y + bodyY,
    hipY: HIP_Y + bodyY,
    groundY: GROUND_Y + pose.lift,
  };
}
