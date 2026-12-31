/**
 * Animation → per-frame pose table. Poses are semantic (arm kinds, leg strides, offsets); the painters translate
 * them into pixels for each view. Everything is deterministic.
 */
import type { SpriteDirection } from '@pixel/shared';
import type { ArmPose, LegPose, Pose, View } from './types';

const rest = (swing = 0): ArmPose => ({ kind: 'rest', swing });
const run = (swing: number): ArmPose => ({ kind: 'run', swing });
const up = (amount: number): ArmPose => ({ kind: 'up', amount });
const reach = (amount: number, dy = 0): ArmPose => ({ kind: 'reach', amount, dy });
const type = (dy: number): ArmPose => ({ kind: 'type', dy });
const hold = (dy = 0): ArmPose => ({ kind: 'hold', dy });
const gesture = (amount: number): ArmPose => ({ kind: 'gesture', amount });
const pen = (dx: number, dy: number): ArmPose => ({ kind: 'pen', dx, dy });
const CHIN: ArmPose = { kind: 'chin' };
const leg = (dx = 0, lift = 0): LegPose => ({ dx, lift });

export function viewFor(dir: SpriteDirection | 'front'): { view: View; mirrored: boolean } {
  if (dir === 'up') return { view: 'back', mirrored: false };
  if (dir === 'left') return { view: 'side', mirrored: false };
  if (dir === 'right') return { view: 'side', mirrored: true };
  return { view: 'front', mirrored: false };
}

function basePose(view: View, mirrored: boolean): Pose {
  return {
    view,
    mirrored,
    lift: 0,
    bodyDy: 0,
    headDy: 0,
    headDx: 0,
    sit: false,
    legs: [leg(), leg()],
    arms: [rest(), rest()],
    eyes: 'open',
    mouth: 'closed',
    prop: null,
    thought: 0,
    sparkle: -1,
  };
}

type Overrides = { -readonly [K in keyof Pose]?: Pose[K] };

function idle(f: number): Overrides {
  // Breathing: the head settles first, then the shoulders follow; blink on the last frame.
  const frames: Overrides[] = [{}, { headDy: 1 }, { bodyDy: 1 }, { eyes: 'closed' }];
  return frames[f] ?? {};
}

function walk(view: View, f: number): Overrides {
  if (view === 'side') {
    // [near, far] legs; negative dx = forward. Arms swing opposite to the legs.
    return (
      [
        { legs: [leg(-2), leg(2)], arms: [rest(-1), rest(1)] },
        { legs: [leg(0), leg(0, 1)], arms: [rest(0), rest(0)], bodyDy: -1 },
        { legs: [leg(2), leg(-2)], arms: [rest(1), rest(-1)] },
        { legs: [leg(0, 1), leg(0)], arms: [rest(0), rest(0)], bodyDy: -1 },
      ] as Overrides[]
    )[f]!;
  }
  // Front/back: the swinging foot is raised; the body rises on the passing frames.
  return (
    [
      { legs: [leg(0), leg(0, 1)], arms: [rest(-1), rest(1)] },
      { legs: [leg(0), leg(0, 2)], arms: [rest(0), rest(0)], bodyDy: -1 },
      { legs: [leg(0, 1), leg(0)], arms: [rest(1), rest(-1)] },
      { legs: [leg(0, 2), leg(0)], arms: [rest(0), rest(0)], bodyDy: -1 },
    ] as Overrides[]
  )[f]!;
}

function runAnim(view: View, f: number): Overrides {
  if (view === 'side') {
    return (
      [
        { legs: [leg(-3), leg(3, 1)], arms: [run(-1), run(1)] },
        { legs: [leg(-1), leg(1, 2)], arms: [run(0), run(0)], bodyDy: -1 },
        { legs: [leg(3, 1), leg(-3)], arms: [run(1), run(-1)] },
        { legs: [leg(1, 2), leg(-1)], arms: [run(0), run(0)], bodyDy: -1 },
      ] as Overrides[]
    ).map((o) => ({ ...o, headDx: -1 }))[f]!;
  }
  return (
    [
      { legs: [leg(0), leg(0, 2)], arms: [run(-1), run(1)], headDy: 1 },
      { legs: [leg(0), leg(0, 3)], arms: [run(0), run(0)], bodyDy: -1 },
      { legs: [leg(0, 2), leg(0)], arms: [run(1), run(-1)], headDy: 1 },
      { legs: [leg(0, 3), leg(0)], arms: [run(0), run(0)], bodyDy: -1 },
    ] as Overrides[]
  )[f]!;
}

function sit(f: number): Overrides {
  return [{ sit: true }, { sit: true, headDy: 1 }][f] ?? { sit: true };
}

function talk(view: View, f: number): Overrides {
  // The gesturing arm is the near arm in profile, the screen-right arm otherwise.
  const g = (a: ArmPose): readonly [ArmPose, ArmPose] => (view === 'side' ? [a, rest()] : [rest(), a]);
  return (
    [
      { mouth: 'open', arms: g(rest()) },
      { mouth: 'closed', arms: g(gesture(0.5)) },
      { mouth: 'wide', arms: g(gesture(1)) },
      { mouth: 'closed', arms: g(gesture(0.5)), headDy: 1 },
    ] as Overrides[]
  )[f]!;
}

function work(f: number): Overrides {
  return (
    [
      { arms: [type(-1), type(0)], eyes: 'down' },
      { arms: [type(0), type(0)], eyes: 'down', headDy: 1 },
      { arms: [type(0), type(-1)], eyes: 'down' },
      { arms: [type(0), type(0)], eyes: 'down' },
    ] as Overrides[]
  )[f]!;
}

function interact(view: View, f: number): Overrides {
  const r = [rest(), reach(0.5), reach(1, 0), reach(1, 1)][f]!;
  return { arms: view === 'back' ? [rest(), r] : [r, rest()] };
}

function handshake(view: View, mirrored: boolean, f: number): Overrides {
  // The character offers their RIGHT hand: screen-left in front view, screen-right from behind; in profile it is
  // the far arm when facing left (we see the left side) and the near arm when facing right.
  const r = [reach(0.6, 0), reach(1, -1), reach(1, 1), reach(1, 0)][f]!;
  let arms: readonly [ArmPose, ArmPose];
  if (view === 'front') arms = [r, rest()];
  else if (view === 'back') arms = [rest(), r];
  else arms = mirrored ? [r, rest()] : [rest(), r];
  return { arms, mouth: 'smile' };
}

function think(f: number): Overrides {
  return { arms: [CHIN, rest()], eyes: 'up', thought: f, headDy: f === 2 ? 1 : 0 };
}

function read(f: number): Overrides {
  return (
    [
      { prop: { kind: 'book', frame: 0 }, headDy: 0 },
      { prop: { kind: 'book', frame: 0 }, headDy: 1 },
      { prop: { kind: 'book', frame: 1 }, headDy: 1 },
      { prop: { kind: 'book', frame: 2 }, headDy: 0 },
    ] as Overrides[]
  ).map((o) => ({ ...o, arms: [hold(), hold()], eyes: 'down' }) as Overrides)[f]!;
}

function write(f: number): Overrides {
  const p = [pen(0, 0), pen(1, 0), pen(2, 1), pen(1, 1)][f]!;
  return { arms: [p, hold()], prop: { kind: 'clipboard', frame: f }, eyes: 'down', headDy: f === 2 ? 1 : 0 };
}

function celebrate(f: number): Overrides {
  return (
    [
      { bodyDy: 1, arms: [up(0.5), up(0.5)], mouth: 'open', sparkle: 0 },
      { lift: -2, arms: [up(1), up(1)], mouth: 'wide', sparkle: 1 },
      { lift: -1, arms: [up(1), up(1)], mouth: 'wide', sparkle: 2 },
      { lift: 0, arms: [up(0.5), up(0.5)], mouth: 'open', sparkle: 3 },
    ] as Overrides[]
  ).map((o) => ({ ...o, eyes: 'happy' }) as Overrides)[f]!;
}

/** Resolve the pose for one frame of one animation row. Unknown animations fall back to idle. */
export function poseFor(animation: string, direction: SpriteDirection | 'front', frame: number): Pose {
  const { view, mirrored } = viewFor(direction);
  const f = Math.max(0, Math.min(3, Math.floor(frame)));
  let o: Overrides;
  switch (animation) {
    case 'walk':
      o = walk(view, f);
      break;
    case 'run':
      o = runAnim(view, f);
      break;
    case 'sit':
      o = sit(Math.min(f, 1));
      break;
    case 'talk':
      o = talk(view, f);
      break;
    case 'work':
      o = work(f);
      break;
    case 'interact':
      o = interact(view, f);
      break;
    case 'handshake':
      o = handshake(view, mirrored, f);
      break;
    case 'think':
      o = think(f);
      break;
    case 'read':
      o = read(f);
      break;
    case 'write':
      o = write(f);
      break;
    case 'celebrate':
      o = celebrate(f);
      break;
    default:
      o = idle(f);
  }
  return { ...basePose(view, mirrored), ...o };
}
