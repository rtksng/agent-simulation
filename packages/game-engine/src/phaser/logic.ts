/**
 * Pure rendering decisions for the world scene (no Phaser, no DOM) so they can be unit-tested in Node.
 */
import { SPRITE_ANIMATIONS, type Facing } from '@pixel/shared';
import type { AgentView, EnvironmentDefinition, TileKind } from '@pixel/sim-core';

export const TILE = 16;

const ACTIVITY_ANIMATION: Record<string, string> = {
  idle: 'idle',
  walking: 'walk',
  running: 'run',
  sitting: 'sit',
  talking: 'talk',
  thinking: 'think',
  reading: 'read',
  writing: 'write',
  working: 'work',
  handshake: 'handshake',
  celebrating: 'celebrate',
  interacting: 'interact',
};

const DEFAULT_DIRECTIONAL: ReadonlySet<string> = new Set(SPRITE_ANIMATIONS.filter((a) => a.directional).map((a) => a.key));

/** Which character animation and facing an agent should show right now. */
export function animationFor(
  agent: Pick<AgentView, 'activity' | 'status' | 'facing'>,
  moving: boolean,
  facing: Facing,
  directional: ReadonlySet<string> = DEFAULT_DIRECTIONAL,
): { anim: string; dir: Facing | 'front' } {
  let anim: string;
  if (moving) anim = agent.activity.kind === 'running' ? 'run' : 'walk';
  else if (agent.status === 'winner') anim = 'celebrate';
  else anim = ACTIVITY_ANIMATION[agent.activity.kind] ?? 'idle';
  return { anim, dir: directional.has(anim) ? facing : 'front' };
}

/** Facing from a movement delta; keeps the fallback for tiny or zero deltas. */
export function directionFor(dx: number, dy: number, fallback: Facing): Facing {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return fallback;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

/** True while an agent is still travelling along its path at `simNow`. */
export function isMoving(agent: Pick<AgentView, 'movement'>, simNow: number): boolean {
  const m = agent.movement;
  if (!m || m.path.length < 2) return false;
  return simNow < m.startedAt + m.durationMs;
}

/** How long a speech bubble stays up (wall-clock ms). */
export function bubbleDurationMs(text: string): number {
  return Math.max(3000, Math.min(7000, 2200 + text.length * 45));
}

export function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

export function tileKindAt(env: EnvironmentDefinition, x: number, y: number): TileKind | undefined {
  if (x < 0 || y < 0 || x >= env.width || y >= env.height) return undefined;
  const ch = env.tiles[y]?.[x];
  return ch === undefined ? undefined : env.legend[ch]?.kind;
}

export function tileNeighbors(env: EnvironmentDefinition, x: number, y: number): { n?: TileKind; s?: TileKind; e?: TileKind; w?: TileKind } {
  return { n: tileKindAt(env, x, y - 1), s: tileKindAt(env, x, y + 1), e: tileKindAt(env, x + 1, y), w: tileKindAt(env, x - 1, y) };
}

/** Deterministic per-position variant so floors do not look tiled. */
export function variantAt(x: number, y: number, count: number): number {
  if (count <= 1) return 0;
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  // Most tiles use the base variant; details are sprinkled in.
  const r = (h >>> 8) % 100;
  return r < 62 ? 0 : 1 + (h % (count - 1));
}

export interface ViewPlan {
  /** Size of the canvas drawing buffer (game pixels). */
  backingW: number;
  backingH: number;
  /** Camera zoom: game pixels per world unit (any value; textures are filtered smoothly). */
  cameraZoom: number;
  /** CSS pixels per game pixel (the canvas is shown at the parent's CSS size). */
  cssScale: number;
  /** On-screen CSS pixels per world unit. */
  cssPerUnit: number;
}

/** Zoom steps (CSS pixels per world unit) used by the mouse wheel. */
export const ZOOM_STEPS = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5] as const;

/**
 * Smooth view: the drawing buffer matches the screen's device pixels (capped for performance), and the camera zoom
 * can be any value because the art is filtered smoothly. `setting` is 0 for fit, otherwise CSS pixels per world unit.
 */
export function planSmoothView(cssW: number, cssH: number, dpr: number, mapW: number, mapH: number, setting: number, maxDpr = 2): ViewPlan {
  const w = Math.max(1, cssW);
  const h = Math.max(1, cssH);
  const ratio = Math.max(1, Math.min(maxDpr, dpr > 0 ? dpr : 1));
  const backingW = Math.max(1, Math.round(w * ratio));
  const backingH = Math.max(1, Math.round(h * ratio));
  const cssPerUnit = setting > 0 ? setting : Math.min(w / Math.max(1, mapW), h / Math.max(1, mapH));
  const clamped = Math.max(0.35, Math.min(8, cssPerUnit));
  return { backingW, backingH, cameraZoom: clamped * (backingW / w), cssScale: w / backingW, cssPerUnit: clamped };
}

/** Next wheel zoom step from the current on-screen scale. */
export function nextZoomStep(current: number, zoomIn: boolean): number {
  if (zoomIn) return ZOOM_STEPS.find((s) => s > current + 0.05) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
  return [...ZOOM_STEPS].reverse().find((s) => s < current - 0.05) ?? ZOOM_STEPS[0]!;
}

/** Frame-rate independent easing factor (rate = how fast, per second). */
export function followEase(dtMs: number, rate = 7): number {
  return 1 - Math.exp(-(Math.max(0, dtMs) / 1000) * rate);
}

/** Ease-out cubic for short UI motions (0..1 → 0..1). */
export function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

/** Overshooting ease-out for "pop" effects (bubbles appearing). */
export function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const s = 1.70158;
  return 1 + (s + 1) * Math.pow(c - 1, 3) + s * Math.pow(c - 1, 2);
}

/** Small per-agent variation so idle characters do not animate in lockstep. */
export function idleVariation(agentId: string): { startFrame: number; tempo: number; phase: number } {
  let h = 2166136261;
  for (let i = 0; i < agentId.length; i++) h = Math.imul(h ^ agentId.charCodeAt(i), 16777619) >>> 0;
  return { startFrame: h % 8, tempo: 0.9 + ((h >>> 8) % 21) / 100, phase: ((h >>> 16) % 628) / 100 };
}

/**
 * Procedural "life" layered on top of the drawn frames: a soft bounce and squash while walking, slow breathing
 * while standing. Returns an offset (world units, negative = up) and scale factors around the feet.
 */
export function bodyMotion(opts: { moving: boolean; running: boolean; walkPhase: number; t: number; phase: number }): { dy: number; sx: number; sy: number } {
  if (opts.moving) {
    const step = Math.sin(opts.walkPhase * Math.PI * 2);
    const lift = Math.abs(step);
    const amp = opts.running ? 1.6 : 1.0;
    const squash = Math.cos(opts.walkPhase * Math.PI * 4) * (opts.running ? 0.035 : 0.025);
    return { dy: -lift * amp, sx: 1 + squash, sy: 1 - squash };
  }
  const b = Math.sin(opts.t / 1300 + opts.phase);
  return { dy: 0, sx: 1 - b * 0.008, sy: 1 + b * 0.016 };
}

/** Camera bounds that centre a map smaller than the view and clamp a larger one. */
export function cameraBounds(viewW: number, viewH: number, zoom: number, mapW: number, mapH: number): { x: number; y: number; w: number; h: number } {
  const vw = viewW / zoom;
  const vh = viewH / zoom;
  const x = mapW < vw ? -(vw - mapW) / 2 : 0;
  const y = mapH < vh ? -(vh - mapH) / 2 : 0;
  return { x, y, w: Math.max(mapW, vw), h: Math.max(mapH, vh) };
}

/** Feet position in world units for a (possibly fractional) tile position. */
export function feetPosition(pos: { x: number; y: number }): { x: number; y: number } {
  return { x: pos.x * TILE + TILE / 2, y: pos.y * TILE + TILE - 2 };
}

/** Stable seed text for agents without an uploaded character. */
export function fallbackSeedText(agent: Pick<AgentView, 'agentId' | 'spriteKey' | 'displayName'>): string {
  return agent.spriteKey && !agent.spriteKey.startsWith('participant:') ? agent.spriteKey : `${agent.displayName}:${agent.agentId}`;
}

export const LIGHTING: Record<string, { color: number; alpha: number } | undefined> = {
  day: undefined,
  // Gentle tints: atmosphere without hiding the props and characters.
  warm: { color: 0xffe2b8, alpha: 0.18 },
  dim: { color: 0x9c94c4, alpha: 0.26 },
  neon: { color: 0xb59cff, alpha: 0.16 },
};
