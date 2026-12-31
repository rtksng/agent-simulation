/**
 * Types for the smooth "cute" vector character renderer. Everything is drawn with Canvas 2D paths in WORLD units
 * (map tiles are 16 units); callers pick the pixels-per-unit scale.
 */

/** Gradient object as returned by a Canvas 2D context. */
export interface CuteGradient {
  addColorStop(offset: number, color: string): void;
}

/**
 * The minimal subset of CanvasRenderingContext2D the renderer uses. Browser contexts, OffscreenCanvas contexts and
 * `@napi-rs/canvas` contexts all satisfy it structurally.
 */
export interface CuteCtx {
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  scale(x: number, y: number): void;
  rotate(angle: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean,
  ): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CuteGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): CuteGradient;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  globalAlpha: number;
}

/** One animation cell in world units: width × height with the feet at (footX, footY). */
export interface CuteFrameSpec {
  width: number;
  height: number;
  footX: number;
  footY: number;
}

export interface CuteAnimationSpec {
  key: string;
  frames: number;
  frameRate: number;
  repeat: boolean;
  directional: boolean;
}

export type CuteDirection = 'down' | 'left' | 'right' | 'up';

export type CuteView = 'front' | 'back' | 'side';
export type CuteEyes = 'open' | 'half' | 'closed' | 'happy' | 'down' | 'up';
export type CuteMouth = 'closed' | 'smile' | 'open' | 'wide' | 'small';

/** A limb target relative to its root joint (shoulder / hip), world units. */
export interface CuteArm {
  /** Hand position relative to the shoulder. */
  hx: number;
  hy: number;
  /** Elbow bend side: +1 / -1 (screen space after the arm is placed). */
  bend: number;
  /** Paint pass: behind the torso, over the torso, or over the head. */
  layer: 'back' | 'body' | 'front';
}

export interface CuteLeg {
  /** Foot offset from its rest position (side view: negative = forward). */
  fx: number;
  /** Foot raised by this much (world units). */
  lift: number;
}

export type CuteProp =
  | { kind: 'book'; page: number }
  | { kind: 'clipboard'; penX: number; penY: number }
  | null;

/** Fully resolved pose for one frame. */
export interface CutePose {
  view: CuteView;
  mirrored: boolean;
  /** Whole figure raised (hop), world units, positive = up. */
  lift: number;
  /** Torso + head offset, positive = down (breathing / bob). */
  bob: number;
  /** Vertical squash/stretch of the body around the feet (1 = none). */
  squash: number;
  /** Upper-body tilt in radians (positive leans toward the facing side / screen-left). */
  lean: number;
  headTilt: number;
  headDx: number;
  headDy: number;
  hairSway: number;
  hairBounce: number;
  sit: boolean;
  /** front/back: [screen-left, screen-right]; side: [near, far]. */
  legs: [CuteLeg, CuteLeg];
  arms: [CuteArm, CuteArm];
  eyes: CuteEyes;
  mouth: CuteMouth;
  brow: number;
  lookX: number;
  lookY: number;
  prop: CuteProp;
}
