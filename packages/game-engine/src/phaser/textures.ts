import type { EnvironmentDefinition, PropPlacement } from '@pixel/sim-core';
import { paintProp, type PropArt } from '../art';
import { hdUpscaler, type HdImage } from './hd-client';
import { P, type PhaserNs } from './phaser-lib';
export { paintMapImage } from './map-image';

type Scene = PhaserNs.Scene;

/** Environment art is smoothed (xBR-style) to this many texels per world unit. */
export const HD_FACTOR = 3;

export type PropLabel = NonNullable<PropArt['labels']>[number];

/** Upload RGBA data as a canvas texture (no-op when the key exists). `smooth` picks linear vs nearest filtering. */
export function rgbaTexture(scene: Scene, key: string, img: HdImage, smooth: boolean): string {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, img.width, img.height);
  if (!tex) return key;
  tex.context.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  tex.refresh();
  tex.setFilter(smooth ? P.Textures.FilterMode.LINEAR : P.Textures.FilterMode.NEAREST);
  return key;
}

export function mapKey(env: EnvironmentDefinition): string {
  return `map:${env.id}:${env.theme}:${env.width}x${env.height}`;
}

export function hdKey(key: string): string {
  return `${key}@hd${HD_FACTOR}`;
}

/** Ask the background upscaler for a smooth HD copy; resolves with the HD texture key (cached for the page). */
export function requestHd(scene: Scene, key: string, img: HdImage): Promise<string> {
  const hk = hdKey(key);
  if (scene.textures.exists(hk)) return Promise.resolve(hk);
  return hdUpscaler.upscale(key, img, HD_FACTOR).then((out) => rgbaTexture(scene, hk, out, true));
}

export interface PropArtTextures {
  id: string;
  keys: string[];
  images: HdImage[];
  offsetX: number;
  offsetY: number;
  frameDurationMs: number;
  labels: PropLabel[];
}

/** Paint (once) every frame of a prop without baked pixel text; labels come back separately for real text. */
export function propArt(scene: Scene, prop: PropPlacement, theme: string): PropArtTextures {
  const id = `prop:${theme}:${prop.kind}:${prop.w}x${prop.h}:${prop.tint ?? ''}:${prop.animation ?? ''}:${prop.label ?? ''}`;
  const art = paintProp(prop, theme, { bakedText: false });
  const images = art.frames.map((f) => ({ width: f.width, height: f.height, data: f.data as Uint8ClampedArray }));
  const keys = images.map((img, i) => rgbaTexture(scene, `${id}#${i}`, img, false));
  return { id, keys, images, offsetX: art.offsetX, offsetY: art.offsetY, frameDurationMs: art.frameDurationMs, labels: art.labels ?? [] };
}

/** Soft radial light used for lamps, screens, particles and fireflies. */
export function lightTexture(scene: Scene): string {
  const key = 'fx:light';
  if (scene.textures.exists(key)) return key;
  const size = 64;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return key;
  const g = tex.context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,244,214,0.95)');
  g.addColorStop(0.4, 'rgba(255,226,170,0.4)');
  g.addColorStop(1, 'rgba(255,220,160,0)');
  tex.context.fillStyle = g;
  tex.context.fillRect(0, 0, size, size);
  tex.refresh();
  tex.setFilter(P.Textures.FilterMode.LINEAR);
  return key;
}

/** Small soft round dot for dust, snow and sparkles. */
export function dotTexture(scene: Scene): string {
  const key = 'fx:dot';
  if (scene.textures.exists(key)) return key;
  const size = 16;
  const tex = scene.textures.createCanvas(key, size, size);
  if (!tex) return key;
  const g = tex.context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  tex.context.fillStyle = g;
  tex.context.fillRect(0, 0, size, size);
  tex.refresh();
  tex.setFilter(P.Textures.FilterMode.LINEAR);
  return key;
}
