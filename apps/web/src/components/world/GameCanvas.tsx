'use client';

import { useEffect, useRef, useState } from 'react';
import type { AgentView } from '@pixel/sim-core';
import type { WorldStoreLike } from '@/lib/world-store';
import { environmentFor } from '@/lib/environments';
import { isCharacterAsset, storedDescriptor } from '@/lib/characters';

export interface HoverInfo {
  kind: 'agent' | 'object' | 'npc';
  id: string;
  label: string;
  x: number;
  y: number;
}

type GameHandle = { setEnvironment(id: string): void; follow(id: string | null): void; select(id: string | null): void; setZoom(z: number): void; destroy(): void };
type GameModule = { createPixelGame: (o: unknown) => GameHandle };

/**
 * Hosts the Phaser world. Phaser touches `window`, so it is imported only in the browser. The renderer reads the
 * store every frame and never triggers model requests: movement, animation and bubbles are pure rendering.
 */
export function GameCanvas({
  store,
  envId,
  follow,
  selected,
  zoom,
  onSelectAgent,
  onHover,
}: {
  store: WorldStoreLike;
  envId: string;
  follow: string | null;
  selected: string | null;
  zoom: number;
  onSelectAgent: (id: string | null) => void;
  onHover?: (h: HoverInfo | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const game = useRef<GameHandle | null>(null);
  const select = useRef(onSelectAgent);
  const hover = useRef(onHover);
  select.current = onSelectAgent;
  hover.current = onHover;
  const latest = useRef({ envId, follow, selected, zoom });
  latest.current = { envId, follow, selected, zoom };
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    (async () => {
      try {
        const raw = (await import('@pixel/game-engine/dist/phaser/index.js')) as GameModule & { default?: GameModule };
        const mod: GameModule = typeof raw.createPixelGame === 'function' ? raw : raw.default!;
        if (disposed || !host.current) return;
        const g = mod.createPixelGame({
          parent: host.current,
          store,
          environmentFor: (id: string) => environmentFor(store.getState(), id),
          // Uploaded characters: use their stored appearance; others get a stable seeded look inside the renderer.
          descriptorFor: (a: AgentView) => (isCharacterAsset(a.spriteKey) ? storedDescriptor(a.spriteKey) : null),
          onSelectAgent: (id: string | null) => select.current(id),
          onHover: (h: HoverInfo | null) => hover.current?.(h),
        });
        game.current = g;
        const l = latest.current;
        g.setEnvironment(l.envId);
        g.setZoom(l.zoom);
        g.select(l.selected);
        g.follow(l.follow);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      disposed = true;
      game.current?.destroy();
      game.current = null;
    };
  }, [store]);

  useEffect(() => game.current?.setEnvironment(envId), [envId]);
  useEffect(() => game.current?.follow(follow), [follow]);
  useEffect(() => game.current?.select(selected), [selected]);
  useEffect(() => game.current?.setZoom(zoom), [zoom]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0e0c16]">
      <div ref={host} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-sand">
          The world renderer could not start: {error}
        </div>
      )}
    </div>
  );
}
