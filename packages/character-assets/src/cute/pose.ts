/**
 * Rig constants and the animation table. Every cycle is sampled from continuous functions of the phase, so frames
 * interpolate smoothly (breathing, bobbing, arm swing, lagging hair, blinks, hops with squash & stretch).
 *
 * World units, origin at the feet centre, y down. Front view unless noted.
 */
import type { CuteAnimationSpec, CuteArm, CuteDirection, CuteLeg, CutePose, CuteView } from './types';
import { TAU } from './geom';

export const RIG = {
  headY: -26.0,
  headRX: 10.4,
  headTop: 9.6,
  headBottom: 9.0,
  shoulderY: -15.9,
  shoulderX: 4.75,
  sideShoulderX: 0.5,
  hipY: -8.3,
  hipX: 2.45,
  sideHipX: 0.4,
  ankleY: -2.3,
  thigh: 3.05,
  shin: 3.05,
  upper: 3.4,
  fore: 3.3,
  armW: 3.0,
  legW: 3.7,
  handR: 1.85,
  lw: 0.72,
} as const;

/** Cute animation table: same keys as SPRITE_ANIMATIONS, 8 frames per cycle (sit 4). */
export const CUTE_ANIMATIONS: readonly CuteAnimationSpec[] = [
  { key: 'idle', frames: 8, frameRate: 6, repeat: true, directional: true },
  { key: 'walk', frames: 8, frameRate: 10, repeat: true, directional: true },
  { key: 'run', frames: 8, frameRate: 14, repeat: true, directional: true },
  { key: 'sit', frames: 4, frameRate: 3, repeat: true, directional: true },
  { key: 'talk', frames: 8, frameRate: 8, repeat: true, directional: true },
  { key: 'work', frames: 8, frameRate: 8, repeat: true, directional: true },
  { key: 'interact', frames: 8, frameRate: 7, repeat: true, directional: true },
  { key: 'handshake', frames: 8, frameRate: 8, repeat: true, directional: true },
  { key: 'think', frames: 8, frameRate: 5, repeat: true, directional: false },
  { key: 'read', frames: 8, frameRate: 5, repeat: true, directional: false },
  { key: 'write', frames: 8, frameRate: 8, repeat: true, directional: false },
  { key: 'celebrate', frames: 8, frameRate: 12, repeat: true, directional: false },
];

const SPECS = new Map(CUTE_ANIMATIONS.map((a) => [a.key, a]));

export function cuteSpec(anim: string): CuteAnimationSpec {
  return SPECS.get(anim) ?? SPECS.get('idle')!;
}

const arm = (hx: number, hy: number, bend = 1, layer: CuteArm['layer'] = 'body'): CuteArm => ({ hx, hy, bend, layer });
const leg = (fx = 0, lift = 0): CuteLeg => ({ fx, lift });

/** Rest hand offsets from the shoulder (front: screen-left arm; side: near arm). */
const FRONT_REST = { hx: -1.9, hy: 6.05 };
const SIDE_REST = { hx: 0.2, hy: 6.4 };

function basePose(view: CuteView, mirrored: boolean): CutePose {
  const rest =
    view === 'side' ? arm(SIDE_REST.hx, SIDE_REST.hy, -1) : view === 'back' ? arm(FRONT_REST.hx - 0.7, FRONT_REST.hy - 0.2, 1) : arm(FRONT_REST.hx, FRONT_REST.hy, 1);
  return {
    view,
    mirrored,
    lift: 0,
    bob: 0,
    squash: 1,
    lean: 0,
    headTilt: 0,
    headDx: 0,
    headDy: 0,
    hairSway: 0,
    hairBounce: 0,
    sit: false,
    legs: [leg(), leg()],
    arms: [rest, { ...rest }],
    eyes: 'open',
    mouth: 'closed',
    brow: 0,
    lookX: 0,
    lookY: 0,
    prop: null,
  };
}

export function viewOf(dir: CuteDirection | 'front'): { view: CuteView; mirrored: boolean } {
  if (dir === 'up') return { view: 'back', mirrored: false };
  if (dir === 'left') return { view: 'side', mirrored: false };
  if (dir === 'right') return { view: 'side', mirrored: true };
  return { view: 'front', mirrored: false };
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function idle(p: CutePose, t: number, f: number): void {
  const breathe = (1 - Math.cos(TAU * t)) / 2;
  p.bob = 0.3 * breathe;
  p.headDy = 0.12 * breathe;
  p.hairSway = 0.22 * Math.sin(TAU * t - 1.1);
  p.hairBounce = 0.18 * breathe;
  for (const a of p.arms) {
    a.hy += 0.2 * breathe;
    a.hx += (p.view === 'side' ? 0.15 : -0.12) * Math.sin(TAU * t);
  }
  if (f === 6) p.eyes = 'closed';
  else if (f === 5 || f === 7) p.eyes = 'half';
}

function walk(p: CutePose, t: number, run: boolean): void {
  const s = Math.sin(TAU * t);
  const c = Math.cos(TAU * t);
  if (p.view === 'side') {
    const stride = run ? 3.3 : 2.3;
    const lift = run ? 3.0 : 1.5;
    p.legs = [leg(-stride * s, Math.max(0, c) * lift), leg(stride * s, Math.max(0, -c) * lift)];
    const swing = run ? 2.4 : 2.7;
    if (run) {
      p.arms = [arm(swing * s - 0.6, 4.3, -1), arm(-swing * s - 0.6, 4.3, -1)];
      p.lean = 0.13;
      p.headDx = -0.5;
    } else {
      p.arms = [arm(swing * s + 0.2, 6.1 - 0.4 * Math.abs(s), -1), arm(-swing * s + 0.2, 6.1 - 0.4 * Math.abs(s), -1)];
    }
    p.bob = (run ? 0.5 : 0.35) * s * s - (run ? 0.3 : 0.1);
    p.hairSway = (run ? 1.3 : 0.55) + (run ? 0.35 : 0.3) * Math.sin(TAU * t * 2 - 1.2);
    p.hairBounce = 0.3 * Math.abs(c);
    return;
  }
  // Front / back: the swinging foot lifts (toward the camera), body rises while passing, arms swing opposite.
  const lift = run ? 2.6 : 1.7;
  p.legs = [leg(0, Math.max(0, s) * lift), leg(0, Math.max(0, -s) * lift)];
  p.bob = -(run ? 0.8 : 0.5) * Math.abs(s) + (run ? 0.2 : 0);
  const sw = -s;
  if (run) {
    p.arms = [arm(-2.4 + 1.1 * sw, 4.2 - 0.7 * Math.abs(sw), 1), arm(-2.4 - 1.1 * sw, 4.2 - 0.7 * Math.abs(sw), 1)];
  } else {
    p.arms = [
      arm(FRONT_REST.hx + (sw > 0 ? 0.9 : 0.45) * sw, FRONT_REST.hy - 0.45 * Math.abs(sw), 1),
      arm(FRONT_REST.hx - (sw < 0 ? 0.9 : 0.45) * sw, FRONT_REST.hy - 0.45 * Math.abs(sw), 1),
    ];
  }
  p.hairSway = (run ? 0.45 : 0.3) * Math.sin(TAU * t - 1.0);
  p.hairBounce = (run ? 0.55 : 0.35) * Math.abs(s);
}

function sit(p: CutePose, f: number): void {
  p.sit = true;
  const breathe = [0, 0.5, 1, 0.5][f] ?? 0;
  p.bob = 2.3 + 0.25 * breathe;
  p.headDy = 0.1 * breathe;
  if (p.view === 'side') p.arms = [arm(-2.4, 5.6, -1), arm(-2.2, 5.6, -1)];
  else if (p.view === 'front') p.arms = [arm(1.2, 5.9, 1), arm(1.2, 5.9, 1)];
  if (f === 3) p.eyes = 'closed';
  p.hairBounce = 0.15 * breathe;
}

function talk(p: CutePose, t: number, f: number): void {
  const mouths: CutePose['mouth'][] = ['open', 'small', 'closed', 'wide', 'open', 'closed', 'small', 'closed'];
  p.mouth = mouths[f]!;
  const g = 0.5 - 0.5 * Math.cos(TAU * t);
  p.headTilt = 0.05 * Math.sin(TAU * t);
  p.bob = 0.15 * g;
  p.brow = 0.35 * Math.max(0, Math.sin(TAU * t));
  p.hairSway = 0.25 * Math.sin(TAU * t - 0.8);
  if (p.view === 'side') p.arms[0] = arm(lerp(0.2, -3.2, g), lerp(6.4, 2.6, g), -1);
  else if (p.view === 'front') p.arms[1] = arm(lerp(FRONT_REST.hx, -4.4, g), lerp(FRONT_REST.hy, 2.2, g), 1);
  else p.arms[1] = arm(lerp(FRONT_REST.hx, -4.0, g), lerp(FRONT_REST.hy, 2.8, g), 1);
}

function work(p: CutePose, t: number): void {
  const a = Math.max(0, Math.sin(TAU * t));
  const b = Math.max(0, -Math.sin(TAU * t));
  p.eyes = 'down';
  p.headDy = 0.35 + 0.12 * Math.abs(Math.sin(TAU * t * 2));
  if (p.view === 'side') {
    p.arms = [arm(-3.6, 4.7 - 0.9 * a, -1), arm(-3.4, 4.7 - 0.9 * b, -1)];
    p.lean = 0.05;
  } else if (p.view === 'front') {
    p.arms = [arm(3.1, 5.2 - 1.0 * a, 1), arm(3.1, 5.2 - 1.0 * b, 1)];
  } else {
    p.arms = [arm(1.6, 4.6 - 0.8 * a, 1, 'back'), arm(1.6, 4.6 - 0.8 * b, 1, 'back')];
  }
}

function interact(p: CutePose, t: number, f: number): void {
  const r = Math.sin(Math.PI * t);
  const press = f === 3 || f === 4 ? 0.45 : 0;
  if (p.view === 'side') p.arms[0] = arm(lerp(0.2, -6.0, r), lerp(6.4, 1.8, r) + press, -1);
  else if (p.view === 'front') p.arms[0] = arm(lerp(FRONT_REST.hx, 2.2, r), lerp(FRONT_REST.hy, 3.4, r) + press, 1);
  else p.arms[1] = arm(lerp(FRONT_REST.hx, 0.6, r), lerp(FRONT_REST.hy, 3.0, r) + press, 1, r > 0.6 ? 'back' : 'body');
  p.lookY = 0.3;
  p.lean = p.view === 'side' ? 0.06 * r : 0;
  // A small lean into the reach keeps the motion readable from behind (arm hidden by the body or long hair).
  p.bob = 0.3 * r;
  p.headDy = 0.25 * r + (f === 3 || f === 4 ? 0.15 : 0);
}

function handshake(p: CutePose, t: number): void {
  const shake = 0.75 * Math.sin(TAU * t * 2);
  p.mouth = 'smile';
  p.bob = 0.1 * Math.abs(Math.sin(TAU * t * 2));
  if (p.view === 'front') p.arms[0] = arm(2.4, 3.9 + shake, 1);
  else if (p.view === 'back') p.arms[1] = arm(0.8, 3.4 + shake, 1, 'back');
  else {
    // The RIGHT hand: far arm when facing left, near arm when facing right.
    const a = arm(-5.4, 3.0 + shake, -1);
    if (p.mirrored) p.arms[0] = a;
    else p.arms[1] = a;
  }
}

function think(p: CutePose, t: number, f: number): void {
  p.headTilt = 0.09 + 0.025 * Math.sin(TAU * t);
  p.headDx = 0.3;
  p.eyes = f === 5 ? 'closed' : 'up';
  p.lookX = 0.45;
  p.lookY = -0.55;
  p.brow = 0.55;
  p.mouth = 'small';
  p.hairSway = 0.4 + 0.15 * Math.sin(TAU * t);
  // Right hand to the chin (over the head layer), left arm folded under it.
  p.arms = [arm(4.6, -1.4, 1, 'front'), arm(4.4, 4.6, 1)];
  p.bob = 0.12 * Math.sin(TAU * t);
}

function read(p: CutePose, t: number, f: number): void {
  p.eyes = f === 7 ? 'closed' : 'down';
  p.headDy = 0.3 + 0.2 * (1 - Math.cos(TAU * t)) * 0.5;
  // Hands hold the lower corners of a big open book.
  p.arms = [arm(0.5, 6.4, 1), arm(0.5, 6.4, 1)];
  const page = f === 4 ? 0.35 : f === 5 ? 0.75 : 0;
  p.prop = { kind: 'book', page };
  p.hairSway = 0.15 * Math.sin(TAU * t);
}

function write(p: CutePose, t: number, f: number): void {
  p.eyes = 'down';
  p.headDy = 0.35;
  const tri = 1 - Math.abs(((t * 2) % 2) - 1);
  const penX = -1.0 + 3.0 * tri;
  const penY = -13.4 + (f % 4 < 2 ? 0 : 0.9);
  p.prop = { kind: 'clipboard', penX, penY };
  // Pen hand (screen-left arm) follows the pen tip; the other hand holds the board's lower right corner.
  p.arms = [arm(penX - 0.9 + RIG.shoulderX, penY + 2.0 - RIG.shoulderY, 1), arm(-0.4, 6.7, 1)];
}

function celebrate(p: CutePose, t: number): void {
  const air = Math.max(0, Math.sin(TAU * t));
  const crouch = t >= 0.5 ? Math.sin(TAU * (t - 0.5)) : 0;
  p.lift = 3.3 * air;
  p.squash = 1 + 0.035 * air - 0.08 * crouch;
  p.bob = 0.6 * crouch;
  p.eyes = 'happy';
  p.mouth = air > 0.3 ? 'wide' : 'open';
  // Arms thrown up in a "yay!" V beside the head (in front of the hair), waving.
  const wave = 0.7 * Math.sin(TAU * t * 2);
  p.arms = [arm(-6.0 + wave * 0.4, -4.4 - wave + 1.2 * crouch, 1, 'front'), arm(-6.0 - wave * 0.4, -4.4 + wave + 1.2 * crouch, 1, 'front')];
  p.hairBounce = 0.9 * Math.cos(TAU * t);
  p.hairSway = 0.2 * Math.sin(TAU * t);
}

/** Resolve the pose for one frame. Unknown animations fall back to idle. */
export function cutePose(anim: string, dir: CuteDirection | 'front', frame: number): CutePose {
  const spec = cuteSpec(anim);
  const n = spec.frames;
  const f = ((Math.floor(frame) % n) + n) % n;
  const t = f / n;
  const { view, mirrored } = viewOf(spec.directional ? dir : 'front');
  const p = basePose(view, mirrored);
  switch (spec.key) {
    case 'walk':
      walk(p, t, false);
      break;
    case 'run':
      walk(p, t, true);
      break;
    case 'sit':
      sit(p, f);
      break;
    case 'talk':
      talk(p, t, f);
      break;
    case 'work':
      work(p, t);
      break;
    case 'interact':
      interact(p, t, f);
      break;
    case 'handshake':
      handshake(p, t);
      break;
    case 'think':
      think(p, t, f);
      break;
    case 'read':
      read(p, t, f);
      break;
    case 'write':
      write(p, t, f);
      break;
    case 'celebrate':
      celebrate(p, t);
      break;
    default:
      idle(p, t, f);
  }
  // Side view: the hips drop just enough for a planted foot to reach the floor (keeps feet on the baseline).
  if (view === 'side' && !p.sit) {
    const L = (RIG.thigh + RIG.shin) * 0.995;
    for (const l of p.legs) {
      if (l.lift > 0.01) continue;
      const need = RIG.ankleY - Math.sqrt(Math.max(0, L * L - l.fx * l.fx)) - RIG.hipY;
      if (p.bob < need) p.bob = need;
    }
  }
  return p;
}
