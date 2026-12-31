import type * as PhaserNs from 'phaser';

/**
 * Phaser's prebuilt browser bundle. The package's `src` entry relies on build-time defines that other bundlers do
 * not provide, so the renderer always loads the distributed build. Browser-only: import this module lazily.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const P: typeof PhaserNs = require('phaser/dist/phaser.min.js');
export type { PhaserNs };
