import { describe, expect, it } from 'vitest';
import {
  animationFor,
  bodyMotion,
  cameraBounds,
  directionFor,
  easeOutBack,
  easeOutCubic,
  followEase,
  idleVariation,
  isMoving,
  nextZoomStep,
  planSmoothView,
  truncate,
  variantAt,
} from '../src/phaser/logic';

describe('planSmoothView', () => {
  it('matches device pixels and converts CSS zoom to camera zoom', () => {
    const p = planSmoothView(1000, 600, 1.25, 500, 300, 2);
    expect(p).toMatchObject({ backingW: 1250, backingH: 750, cssPerUnit: 2 });
    expect(p.cameraZoom).toBeCloseTo(2.5);
    expect(p.cssScale).toBeCloseTo(0.8);
  });

  it('caps the drawing buffer density for performance', () => {
    const p = planSmoothView(1000, 600, 3, 500, 300, 2);
    expect(p.backingW).toBe(2000);
    expect(p.cameraZoom).toBeCloseTo(4);
  });

  it('fit fills the view along the tighter axis', () => {
    const p = planSmoothView(1200, 700, 1, 896, 576, 0);
    expect(p.cssPerUnit).toBeCloseTo(700 / 576, 5);
    expect(p.backingH / p.cameraZoom).toBeCloseTo(576, 3);
  });

  it('clamps extreme zoom values', () => {
    expect(planSmoothView(100, 100, 1, 10000, 10000, 0).cssPerUnit).toBe(0.35);
    expect(planSmoothView(100, 100, 1, 10, 10, 50).cssPerUnit).toBe(8);
  });
});

describe('motion and easing helpers', () => {
  it('steps the wheel zoom through fixed levels', () => {
    expect(nextZoomStep(2, true)).toBe(2.5);
    expect(nextZoomStep(2, false)).toBe(1.5);
    expect(nextZoomStep(5, true)).toBe(5);
    expect(nextZoomStep(1, false)).toBe(1);
    expect(nextZoomStep(1.3, true)).toBe(1.5);
  });

  it('eases independently of frame rate', () => {
    const twoSmall = 1 - (1 - followEase(8)) * (1 - followEase(8));
    expect(twoSmall).toBeCloseTo(followEase(16), 10);
    expect(followEase(0)).toBe(0);
  });

  it('has well-formed easing curves', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutBack(0)).toBeCloseTo(0, 10);
    expect(easeOutBack(1)).toBeCloseTo(1, 10);
    expect(Math.max(...[0.5, 0.6, 0.7, 0.8].map(easeOutBack))).toBeGreaterThan(1); // overshoot
  });

  it('varies idle animation per agent, deterministically', () => {
    const a = idleVariation('agent_a');
    expect(idleVariation('agent_a')).toEqual(a);
    expect(a.tempo).toBeGreaterThanOrEqual(0.9);
    expect(a.tempo).toBeLessThanOrEqual(1.1);
    const starts = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => idleVariation(x).startFrame));
    expect(starts.size).toBeGreaterThan(1);
  });

  it('bounces while walking and breathes while standing', () => {
    const lifted = bodyMotion({ moving: true, running: false, walkPhase: 0.25, t: 0, phase: 0 });
    expect(lifted.dy).toBeLessThan(-0.5);
    const planted = bodyMotion({ moving: true, running: false, walkPhase: 0, t: 0, phase: 0 });
    expect(planted.dy).toBeCloseTo(0, 10);
    const idle = bodyMotion({ moving: false, running: false, walkPhase: 0, t: 2000, phase: 1 });
    expect(idle.dy).toBe(0);
    expect(Math.abs(idle.sy - 1)).toBeLessThan(0.02);
  });

  it('picks animations from activity and movement', () => {
    const base = { status: 'active' as const, facing: 'down' as const };
    expect(animationFor({ ...base, activity: { kind: 'idle', since: 0 } }, true, 'left')).toEqual({ anim: 'walk', dir: 'left' });
    expect(animationFor({ ...base, activity: { kind: 'running', since: 0 } }, true, 'up')).toEqual({ anim: 'run', dir: 'up' });
    expect(animationFor({ ...base, activity: { kind: 'thinking', since: 0 } }, false, 'up')).toEqual({ anim: 'think', dir: 'front' });
    expect(animationFor({ ...base, activity: { kind: 'thinking', since: 0 } }, false, 'up', new Set(['think'])).dir).toBe('up');
    expect(animationFor({ ...base, status: 'winner', activity: { kind: 'idle', since: 0 } }, false, 'down').anim).toBe('celebrate');
  });

  it('derives facing and movement state', () => {
    expect(directionFor(1, 0.2, 'down')).toBe('right');
    expect(directionFor(0, -1, 'down')).toBe('up');
    expect(directionFor(0, 0, 'left')).toBe('left');
    const movement = { path: [[0, 0], [1, 0]] as Array<[number, number]>, startedAt: 100, durationMs: 300, destinationLabel: 'x' };
    expect(isMoving({ movement }, 200)).toBe(true);
    expect(isMoving({ movement }, 500)).toBe(false);
  });

  it('keeps the small helpers stable', () => {
    expect(truncate('a  b   c', 10)).toBe('a b c');
    expect(truncate('abcdefghijkl', 5)).toBe('abcd…');
    expect(variantAt(3, 4, 1)).toBe(0);
    expect(cameraBounds(1000, 600, 2, 400, 400)).toEqual({ x: -50, y: 0, w: 500, h: 400 });
  });
});
