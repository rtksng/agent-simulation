import { CHARACTER_ANIMATIONS, CHARACTER_FRAME, drawCharacter, type CharacterDirection } from '../character-drawing';
import type { AppearanceDescriptor } from '@pixel/shared';
import type { PhaserNs } from './phaser-lib';

/** Canvas pixels per world unit for character art: sharp at typical zooms, filtered smoothly beyond. */
export const CHAR_SCALE = 2.5;
export const CHAR_FRAME = CHARACTER_FRAME;
export const CUTE_DIRECTIONAL: ReadonlySet<string> = new Set(CHARACTER_ANIMATIONS.filter((a) => a.directional).map((a) => a.key));
const SPECS = new Map(CHARACTER_ANIMATIONS.map((a) => [a.key, a]));
/** Upper bound on cached animation rows (each ≈ 8 frames of one direction); least recently used rows are dropped. */
const MAX_ROWS = 96;
const CELL_W = Math.ceil(CHARACTER_FRAME.width * CHAR_SCALE);
const CELL_H = Math.ceil(CHARACTER_FRAME.height * CHAR_SCALE);

interface Job {
  id: string;
  charKey: string;
  anim: string;
  dir: CharacterDirection | 'front';
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  frames: number;
  next: number;
}

/**
 * Cute character textures, drawn lazily per (character, animation, direction) and cached with a size limit. Drawing
 * is spread over game frames with a small time budget, so characters appear without stutter.
 */
export class CharacterArt {
  private descriptors = new Map<string, AppearanceDescriptor>();
  private queue: Job[] = [];
  private queued = new Set<string>();
  private lastUsed = new Map<string, number>();

  constructor(private readonly scene: PhaserNs.Scene) {}

  hasDescriptor(charKey: string): boolean {
    return this.descriptors.has(charKey);
  }

  setDescriptor(charKey: string, d: AppearanceDescriptor): void {
    this.descriptors.set(charKey, d);
  }

  /** Normalised animation name and direction (non-directional animations use the front view). */
  resolve(anim: string, dir: string): { anim: string; dir: CharacterDirection | 'front' } {
    const a = SPECS.has(anim) ? anim : 'idle';
    return { anim: a, dir: SPECS.get(a)?.directional === false ? 'front' : (dir as CharacterDirection) };
  }

  animKey(charKey: string, anim: string, dir: string): string {
    const r = this.resolve(anim, dir);
    return `${charKey}|${r.anim}|${r.dir}`;
  }

  private textureKey(charKey: string, anim: string, dir: string): string {
    return `cute:${charKey}:${anim}:${dir}`;
  }

  frameCount(anim: string): number {
    return SPECS.get(anim)?.frames ?? 8;
  }

  /** Duration of one cycle in ms (used to pace the walking bounce). */
  cycleMs(anim: string): number {
    const s = SPECS.get(anim);
    return s ? (s.frames / Math.max(1, s.frameRate)) * 1000 : 600;
  }

  /** True when the animation row is ready to play; otherwise schedules drawing it (needs a descriptor). */
  ready(charKey: string, anim: string, dir: string): boolean {
    const r = this.resolve(anim, dir);
    const id = this.animKey(charKey, r.anim, r.dir);
    if (this.scene.anims.exists(id)) {
      this.lastUsed.set(id, performance.now());
      return true;
    }
    const d = this.descriptors.get(charKey);
    if (d && !this.queued.has(id)) {
      this.queued.add(id);
      const frames = this.frameCount(r.anim);
      const canvas = document.createElement('canvas');
      canvas.width = CELL_W * frames;
      canvas.height = CELL_H;
      const ctx = canvas.getContext('2d');
      if (ctx) this.queue.push({ id, charKey, anim: r.anim, dir: r.dir, canvas, ctx, frames, next: 0 });
    }
    return false;
  }

  /** Draw queued frames within a time budget (ms) per game frame, then trim the cache. */
  process(budgetMs = 4): void {
    const start = performance.now();
    while (this.queue.length && performance.now() - start < budgetMs) {
      const job = this.queue[0]!;
      const d = this.descriptors.get(job.charKey)!;
      while (job.next < job.frames && performance.now() - start < budgetMs) {
        const f = job.next++;
        drawCharacter(job.ctx, d, job.anim, job.dir, f, f * CELL_W + CHARACTER_FRAME.footX * CHAR_SCALE, CHARACTER_FRAME.footY * CHAR_SCALE, CHAR_SCALE, { shadow: false });
      }
      if (job.next >= job.frames) {
        this.queue.shift();
        this.finish(job);
      }
    }
    if (this.lastUsed.size > MAX_ROWS) this.evict();
  }

  private finish(job: Job): void {
    this.queued.delete(job.id);
    const key = this.textureKey(job.charKey, job.anim, job.dir);
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    const tex = this.scene.textures.addCanvas(key, job.canvas);
    if (!tex) return;
    for (let f = 0; f < job.frames; f++) tex.add(f, 0, f * CELL_W, 0, CELL_W, CELL_H);
    const spec = SPECS.get(job.anim);
    if (!this.scene.anims.exists(job.id)) {
      this.scene.anims.create({
        key: job.id,
        frames: Array.from({ length: job.frames }, (_, f) => ({ key, frame: f })),
        frameRate: spec?.frameRate ?? 10,
        repeat: spec?.repeat === false ? 0 : -1,
      });
    }
    this.lastUsed.set(job.id, performance.now());
  }

  /** Drop the least recently used rows that have not been shown for a while. */
  private evict(): void {
    const now = performance.now();
    const old = [...this.lastUsed.entries()].filter(([, t]) => now - t > 15_000).sort((a, b) => a[1] - b[1]);
    for (const [id] of old.slice(0, this.lastUsed.size - MAX_ROWS)) {
      const [charKey, anim, dir] = id.split('|') as [string, string, string];
      this.scene.anims.remove(id);
      const key = this.textureKey(charKey, anim, dir);
      if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
      this.lastUsed.delete(id);
    }
  }
}
