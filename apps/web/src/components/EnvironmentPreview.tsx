'use client';

import { useEffect, useRef } from 'react';
import { npcAppearance, type PixelBuffer } from '@pixel/character-assets';
import { TILE_SIZE, drawCharacter, paintProp, paintTile, tileVariantCount } from '@pixel/game-engine';
import { hdUpscaler } from '@pixel/game-engine/dist/phaser/hd-client.js';
import { tileNeighbors, variantAt } from '@pixel/game-engine/dist/phaser/logic.js';
import type { EnvironmentDefinition } from '@pixel/sim-core';

const HD = 3;
const FONT = '"Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif';

function toCanvas(buf: PixelBuffer): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = buf.width;
  c.height = buf.height;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height), 0, 0);
  return c;
}

interface Overlay {
  npcs: Array<{ name: string; tint?: string; x: number; y: number }>;
  labels: Array<{ text: string; x: number; y: number; width: number; height: number; color: string; align: 'left' | 'center' | 'right' }>;
}

/** Paint the floor, walls and objects at native size (no baked text) and collect what is drawn on top. */
function paint(env: EnvironmentDefinition): { canvas: HTMLCanvasElement; overlay: Overlay } {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  canvas.width = env.width * TILE_SIZE;
  canvas.height = env.height * TILE_SIZE;
  const cache = new Map<string, ImageData>();
  for (let y = 0; y < env.height; y++) {
    const row = env.tiles[y] ?? '';
    for (let x = 0; x < env.width; x++) {
      const kind = env.legend[row[x] ?? '']?.kind ?? 'void';
      const nb = tileNeighbors(env, x, y);
      const variant = variantAt(x, y, tileVariantCount(kind));
      const key = `${kind}|${variant}|${nb.n}|${nb.e}|${nb.s}|${nb.w}`;
      let img = cache.get(key);
      if (!img) {
        const buf = paintTile(kind, env.theme, variant, nb);
        img = new ImageData(new Uint8ClampedArray(buf.data), buf.width, buf.height);
        cache.set(key, img);
      }
      ctx.putImageData(img, x * TILE_SIZE, y * TILE_SIZE);
    }
  }
  const overlay: Overlay = { npcs: [], labels: [] };
  const props = [...env.props].sort((a, b) => (a.layer === 'above' ? 1 : 0) - (b.layer === 'above' ? 1 : 0) || a.y + a.h - (b.y + b.h));
  for (const p of props) {
    try {
      if (p.kind === 'npc') {
        overlay.npcs.push({ name: p.label ?? p.id, tint: p.tint, x: p.x * TILE_SIZE + TILE_SIZE / 2, y: (p.y + 1) * TILE_SIZE - 2 });
        continue;
      }
      const art = paintProp(p, env.theme, { bakedText: false });
      const ox = p.x * TILE_SIZE + art.offsetX;
      const oy = p.y * TILE_SIZE + art.offsetY;
      if (art.frames[0]) ctx.drawImage(toCanvas(art.frames[0]), ox, oy);
      for (const l of art.labels ?? []) overlay.labels.push({ ...l, x: ox + l.x, y: oy + l.y });
    } catch {
      /* a missing painter should not break the preview */
    }
  }
  return { canvas, overlay };
}

/** NPCs and sign text drawn smoothly on top of the (upscaled) map. */
function drawOverlay(ctx: CanvasRenderingContext2D, overlay: Overlay, s: number): void {
  for (const l of overlay.labels) {
    if (!l.text.trim()) continue;
    const size = Math.max(3, Math.min(12, l.height * 0.92)) * s;
    ctx.font = `bold ${size}px ${FONT}`;
    ctx.fillStyle = l.color;
    ctx.textBaseline = 'middle';
    ctx.textAlign = l.align;
    const x = (l.align === 'left' ? l.x : l.align === 'right' ? l.x + l.width : l.x + l.width / 2) * s;
    const w = ctx.measureText(l.text).width;
    const fit = w > l.width * s && w > 0 ? (l.width * s) / w : 1;
    ctx.save();
    ctx.translate(x, (l.y + l.height / 2) * s);
    ctx.scale(fit, fit);
    ctx.fillText(l.text, 0, 0);
    ctx.restore();
  }
  for (const n of overlay.npcs) drawCharacter(ctx, npcAppearance(n.name, n.tint), 'idle', 'down', 0, n.x * s, n.y * s, s, { shadow: true });
}

/** Static painting of an environment with the same smooth art as the live world. */
export function EnvironmentPreview({ env, maxWidth = 720 }: { env: EnvironmentDefinition; maxWidth?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = ref.current;
    if (!target) return;
    let cancelled = false;
    const { canvas, overlay } = paint(env);
    target.width = canvas.width * HD;
    target.height = canvas.height * HD;
    const ctx = target.getContext('2d')!;
    // Quick smooth placeholder while the HD version is prepared in the background.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, target.width, target.height);
    drawOverlay(ctx, overlay, HD);
    const src = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    void hdUpscaler.upscale(`preview:${env.id}:${env.theme}`, { width: src.width, height: src.height, data: src.data }, HD).then((hd) => {
      if (cancelled) return;
      ctx.putImageData(new ImageData(new Uint8ClampedArray(hd.data), hd.width, hd.height), 0, 0);
      drawOverlay(ctx, overlay, HD);
    });
    return () => {
      cancelled = true;
    };
  }, [env]);
  return (
    <canvas
      ref={ref}
      className="h-auto w-full rounded-lg border-2 border-[#0e0c16]"
      style={{ maxWidth, imageRendering: 'auto' }}
      aria-label={`Map of ${env.name}`}
      role="img"
    />
  );
}
