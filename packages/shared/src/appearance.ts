import { z } from 'zod';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'expected #rrggbb');

export const SKIN_TONES = ['porcelain', 'light', 'tan', 'olive', 'brown', 'deep'] as const;
export const HAIR_STYLES = [
  'short',
  'long',
  'bob',
  'curly',
  'spiky',
  'ponytail',
  'bun',
  'buzz',
  'bald',
  'wavy',
  'afro',
  'braids',
] as const;
export const HAIR_COLORS = [
  'black',
  'dark_brown',
  'brown',
  'auburn',
  'blonde',
  'platinum',
  'red',
  'gray',
  'white',
  'blue',
  'pink',
  'green',
] as const;
export const FACIAL_HAIR = ['none', 'stubble', 'mustache', 'beard', 'goatee'] as const;
export const GLASSES = ['none', 'round', 'square', 'sunglasses'] as const;
export const EYE_COLORS = ['dark', 'brown', 'blue', 'green', 'gray'] as const;
export const TOP_STYLES = ['tshirt', 'hoodie', 'shirt', 'sweater', 'jacket', 'dress', 'blouse', 'vest'] as const;
export const BOTTOM_STYLES = ['pants', 'shorts', 'skirt', 'jeans'] as const;
export const ACCESSORIES = ['none', 'headphones', 'cap', 'beanie', 'earrings', 'scarf', 'bow', 'headband', 'flower'] as const;

/**
 * Editable description of a character's visible appearance. Admins set it while looking at the participant's photo
 * (or accept suggestions from an external image provider). It never encodes behavioural traits.
 */
export const AppearanceDescriptorSchema = z.object({
  skinTone: z.enum(SKIN_TONES),
  hairStyle: z.enum(HAIR_STYLES),
  hairColor: z.enum(HAIR_COLORS),
  facialHair: z.enum(FACIAL_HAIR),
  glasses: z.enum(GLASSES),
  eyeColor: z.enum(EYE_COLORS),
  topStyle: z.enum(TOP_STYLES),
  topColor: hex,
  bottomStyle: z.enum(BOTTOM_STYLES),
  bottomColor: hex,
  shoeColor: hex,
  accessory: z.enum(ACCESSORIES),
  accessoryColor: hex,
});
export type AppearanceDescriptor = z.infer<typeof AppearanceDescriptorSchema>;

export const DEFAULT_APPEARANCE: AppearanceDescriptor = {
  skinTone: 'light',
  hairStyle: 'short',
  hairColor: 'brown',
  facialHair: 'none',
  glasses: 'none',
  eyeColor: 'brown',
  topStyle: 'tshirt',
  topColor: '#4a7bd0',
  bottomStyle: 'pants',
  bottomColor: '#3b3f58',
  shoeColor: '#5a3a2a',
  accessory: 'none',
  accessoryColor: '#e05a5a',
};

/** Sprite sheet layout shared by the composer (character-assets) and the renderer (game-engine). */
export const SPRITE_FRAME_SIZE = 32;
export const SPRITE_DIRECTIONS = ['down', 'left', 'right', 'up'] as const;
export type SpriteDirection = (typeof SPRITE_DIRECTIONS)[number];

export interface SpriteAnimationSpec {
  key: string;
  frames: number;
  frameRate: number;
  repeat: boolean;
  /** Directional animations have one row per direction; others a single front-facing row. */
  directional: boolean;
}

export const SPRITE_ANIMATIONS: readonly SpriteAnimationSpec[] = [
  { key: 'idle', frames: 4, frameRate: 4, repeat: true, directional: true },
  { key: 'walk', frames: 4, frameRate: 8, repeat: true, directional: true },
  { key: 'run', frames: 4, frameRate: 12, repeat: true, directional: true },
  { key: 'sit', frames: 2, frameRate: 2, repeat: true, directional: true },
  { key: 'talk', frames: 4, frameRate: 6, repeat: true, directional: true },
  { key: 'work', frames: 4, frameRate: 6, repeat: true, directional: true },
  { key: 'interact', frames: 4, frameRate: 6, repeat: true, directional: true },
  { key: 'handshake', frames: 4, frameRate: 6, repeat: true, directional: true },
  { key: 'think', frames: 4, frameRate: 3, repeat: true, directional: false },
  { key: 'read', frames: 4, frameRate: 3, repeat: true, directional: false },
  { key: 'write', frames: 4, frameRate: 5, repeat: true, directional: false },
  { key: 'celebrate', frames: 4, frameRate: 8, repeat: true, directional: false },
] as const;

export interface SpriteSheetRow {
  animation: string;
  direction: SpriteDirection | 'front';
  row: number;
  frames: number;
}

/** Compute the row layout of a sprite sheet (deterministic; identical in Node and the browser). */
export function spriteSheetLayout(): { columns: number; rows: SpriteSheetRow[]; width: number; height: number } {
  const rows: SpriteSheetRow[] = [];
  let row = 0;
  for (const anim of SPRITE_ANIMATIONS) {
    if (anim.directional) {
      for (const dir of SPRITE_DIRECTIONS) rows.push({ animation: anim.key, direction: dir, row: row++, frames: anim.frames });
    } else {
      rows.push({ animation: anim.key, direction: 'front', row: row++, frames: anim.frames });
    }
  }
  const columns = Math.max(...SPRITE_ANIMATIONS.map((a) => a.frames));
  return { columns, rows, width: columns * SPRITE_FRAME_SIZE, height: rows.length * SPRITE_FRAME_SIZE };
}
