'use client';

import { useEffect, useRef, useState } from 'react';
import { CHARACTER_ANIMATIONS, CHARACTER_FRAME, drawCharacter, drawPortrait, type CharacterDirection } from '@pixel/game-engine';
import type { AppearanceDescriptor } from '@pixel/shared';

const ANIMS = ['idle', 'walk', 'talk', 'think', 'celebrate'] as const;
const DIRS: CharacterDirection[] = ['down', 'left', 'right', 'up'];

/** Live, smooth preview of a descriptor: the chosen animation in four directions, plus the portrait. */
export function CharacterPreview({ descriptor, scale = 2.4 }: { descriptor: AppearanceDescriptor; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const portraitRef = useRef<HTMLCanvasElement>(null);
  const [anim, setAnim] = useState<(typeof ANIMS)[number]>('walk');
  const key = JSON.stringify(descriptor);

  useEffect(() => {
    const p = portraitRef.current;
    if (!p) return;
    const px = Math.round(96 * Math.min(2, window.devicePixelRatio || 1));
    p.width = px;
    p.height = px;
    const ctx = p.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, px, px);
    try {
      drawPortrait(ctx, descriptor, px);
    } catch {
      /* invalid descriptor: keep the previous portrait */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const s = scale * Math.min(2, window.devicePixelRatio || 1);
    const cellW = CHARACTER_FRAME.width * s;
    const cellH = CHARACTER_FRAME.height * s;
    c.width = Math.round(cellW * 4);
    c.height = Math.round(cellH);
    c.style.width = `${CHARACTER_FRAME.width * scale * 4}px`;
    c.style.height = `${CHARACTER_FRAME.height * scale}px`;
    const spec = CHARACTER_ANIMATIONS.find((a) => a.key === anim) ?? CHARACTER_ANIMATIONS[0]!;
    const start = performance.now();
    let raf = 0;
    let lastFrame = -1;
    const draw = (t: number) => {
      const frame = Math.floor(((t - start) / 1000) * spec.frameRate) % spec.frames;
      if (frame !== lastFrame) {
        lastFrame = frame;
        const g = ctx.createLinearGradient(0, 0, 0, c.height);
        g.addColorStop(0, '#cfe7c0');
        g.addColorStop(1, '#a9cf95');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, c.width, c.height);
        DIRS.forEach((dir, i) => {
          drawCharacter(ctx, descriptor, anim, spec.directional ? dir : 'front', frame, i * cellW + CHARACTER_FRAME.footX * s, CHARACTER_FRAME.footY * s, s, { shadow: true });
        });
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, anim, scale]);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <canvas ref={ref} className="rounded-lg border-2 border-[#0e0c16]" aria-label="Character preview" />
      <canvas ref={portraitRef} className="rounded-full border-2 border-[#0e0c16] bg-ink-3" style={{ width: 96, height: 96 }} aria-label="Portrait preview" />
      <div className="flex flex-col gap-1">
        {ANIMS.map((a) => (
          <button key={a} onClick={() => setAnim(a)} className={`rounded px-2 py-0.5 text-xs ${anim === a ? 'bg-amber text-ink' : 'bg-ink-3 text-cream'}`}>
            {a}
          </button>
        ))}
      </div>
    </div>
  );
}
