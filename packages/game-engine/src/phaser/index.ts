/**
 * Browser-only world renderer. Import lazily (`@pixel/game-engine/dist/phaser/index.js`) from client code: Phaser
 * needs `window`. The scene only reads projected state; it never calls the API or any model.
 */
import { P } from './phaser-lib';
import { WorldScene, type HoverInfo, type PixelGameOptions, type WorldSource } from './world-scene';

export type { HoverInfo, PixelGameOptions, WorldSource };

export interface PixelGameHandle {
  setEnvironment(id: string): void;
  follow(agentId: string | null): void;
  select(agentId: string | null): void;
  /** 0 fits the map to the view; any other value is CSS pixels per world unit (zooms smoothly). */
  setZoom(zoom: number): void;
  destroy(): void;
}

export function createPixelGame(opts: PixelGameOptions): PixelGameHandle {
  const scene = new WorldScene(opts);
  const game = new P.Game({
    type: P.AUTO,
    parent: opts.parent,
    backgroundColor: '#0e0c16',
    // Smooth rendering: filtered textures, sub-pixel motion and anti-aliased shapes (no pixelated look).
    pixelArt: false,
    antialias: true,
    antialiasGL: true,
    roundPixels: false,
    banner: false,
    audio: { noAudio: true },
    // Keep the frame rate steady and let the browser throttle hidden tabs.
    fps: { target: 60, smoothStep: true },
    // The scene sizes the drawing buffer itself (high-DPI aware, density capped); see WorldScene.applyView.
    scale: { mode: P.Scale.NONE, width: opts.parent.clientWidth || 800, height: opts.parent.clientHeight || 600 },
    input: { mouse: { preventDefaultWheel: true } },
    scene: [scene],
  });
  return {
    setEnvironment: (id) => scene.setEnvironment(id),
    follow: (id) => scene.setFollow(id),
    select: (id) => scene.select(id),
    setZoom: (z) => scene.setZoomSetting(z),
    destroy: () => game.destroy(true),
  };
}
