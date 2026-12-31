'use client';

import { useEffect, useRef } from 'react';
import { drawPortrait } from '@pixel/game-engine';
import { descriptorFor, isCharacterAsset, portraitSeed } from '@/lib/characters';

export { isCharacterAsset, portraitSeed };

/** Cute character portrait, drawn smoothly at the screen's resolution. */
export function Portrait({ spriteKey, seedText, size = 64, className = '', label }: { spriteKey?: string | null; seedText: string; size?: number; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let cancelled = false;
    void descriptorFor(spriteKey, seedText).then((d) => {
      const c = ref.current;
      if (cancelled || !c) return;
      const px = Math.max(1, Math.round(size * Math.min(2, window.devicePixelRatio || 1)));
      c.width = px;
      c.height = px;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, px, px);
      drawPortrait(ctx, d, px);
    });
    return () => {
      cancelled = true;
    };
  }, [spriteKey, seedText, size]);
  return (
    <canvas
      ref={ref}
      style={{ width: size, height: size, imageRendering: 'auto' }}
      className={`shrink-0 rounded-full border-2 border-[#0e0c16] bg-gradient-to-b from-ink-3 to-ink-2 ${className}`}
      aria-label={label}
      role="img"
    />
  );
}
