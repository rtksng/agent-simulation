'use client';

import { useEffect, useRef } from 'react';
import { agentPositionAt, type EnvironmentDefinition, type WorldState } from '@pixel/sim-core';
import { colorForAgent, environmentFor, TILE_PREVIEW_COLORS } from '@/lib/environments';

/** Static layer (tiles and props) drawn once per environment and reused for every update. */
const baseCache = new Map<string, HTMLCanvasElement>();

function baseLayer(env: EnvironmentDefinition, scale: number): HTMLCanvasElement {
  const key = `${env.id}|${env.width}x${env.height}|${scale}`;
  let c = baseCache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = env.width * scale;
  c.height = env.height * scale;
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < env.height; y++) {
    const row = env.tiles[y] ?? '';
    for (let x = 0; x < env.width; x++) {
      const kind = env.legend[row[x] ?? '']?.kind ?? 'void';
      ctx.fillStyle = TILE_PREVIEW_COLORS[kind] ?? '#222';
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  for (const p of env.props) {
    ctx.fillStyle = p.objectId ? 'rgba(246,236,210,0.9)' : 'rgba(14,12,22,0.5)';
    ctx.beginPath();
    ctx.roundRect(p.x * scale + 0.5, p.y * scale + 0.5, p.w * scale - 1, p.h * scale - 1, Math.min(3, scale * 0.6));
    ctx.fill();
  }
  if (baseCache.size > 24) baseCache.delete(baseCache.keys().next().value!);
  baseCache.set(key, c);
  return c;
}

/** Lightweight preview of one environment: cached map plus round agent markers (no game engine needed). */
export function MiniMap({ state, envId, simNow, scale = 4, highlight }: { state: WorldState; envId: string; simNow: number; scale?: number; highlight?: string | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const env = environmentFor(state, envId);
  useEffect(() => {
    const c = ref.current;
    if (!c || !env) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const base = baseLayer(env, scale);
    if (c.width !== base.width || c.height !== base.height) {
      c.width = base.width;
      c.height = base.height;
    }
    ctx.drawImage(base, 0, 0);
    for (const a of Object.values(state.agents)) {
      if (a.environmentId !== envId) continue;
      const pos = agentPositionAt(a, simNow);
      const x = (pos.x + 0.5) * scale;
      const y = (pos.y + 0.5) * scale;
      ctx.beginPath();
      ctx.arc(x, y, scale * 0.75, 0, Math.PI * 2);
      ctx.fillStyle = '#0e0c16';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, scale * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = a.agentId === highlight ? '#ffffff' : colorForAgent(a.agentId);
      ctx.fill();
    }
  });
  if (!env) return <div className="h-24 w-full rounded bg-ink" />;
  return <canvas ref={ref} className="h-auto w-full rounded-md border-2 border-[#0e0c16]" style={{ imageRendering: 'auto' }} aria-label={`Preview of ${env.name}`} />;
}
