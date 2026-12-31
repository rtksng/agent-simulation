import type { Vec2 } from '@pixel/shared';

/**
 * Declarative environment geometry shared by the simulation (pathing, proximity) and the renderer (tiles, props).
 * Challenge logic lives in challenge-engine; this is purely spatial + visual description.
 */

export type TileKind =
  | 'void'
  | 'wall'
  | 'floor_wood'
  | 'floor_tile'
  | 'floor_stone'
  | 'floor_metal'
  | 'carpet'
  | 'rug'
  | 'grass'
  | 'path'
  | 'dirt'
  | 'sand'
  | 'water'
  | 'hedge'
  | 'flowers'
  | 'stage'
  | 'bridge'
  | 'gravel';

export interface TileLegendEntry {
  kind: TileKind;
  walkable: boolean;
  /** Optional palette variant key (e.g. 'warm', 'dark'). */
  variant?: string;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ZoneDefinition {
  id: string;
  label: string;
  rect: Rect;
  /** Locations are named destinations agents can move to (e.g. 'library', 'interview_corner'). */
  kind: 'location' | 'area';
}

export type PropAnimation = 'sway' | 'flicker' | 'glow' | 'screen' | 'water' | 'bob' | 'spin' | 'none';

export interface PropPlacement {
  id: string;
  /** Visual kind understood by the renderer's prop painter (e.g. 'sofa', 'bookshelf', 'crystal'). */
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Blocking props make their footprint unwalkable. */
  blocking: boolean;
  /** Functional object id when this prop is an interactive object. */
  objectId?: string;
  label?: string;
  animation?: PropAnimation;
  /** Optional color hint (#rrggbb) for the painter. */
  tint?: string;
  /** Render layer: below characters (default) or above (e.g. tree canopies, arches). */
  layer?: 'below' | 'above';
}

export interface EnvironmentDefinition {
  id: string;
  name: string;
  /** Palette/theme key understood by the renderer. */
  theme: string;
  width: number;
  height: number;
  /** Rows of single-character tile codes; every row has `width` characters. */
  tiles: string[];
  legend: Record<string, TileLegendEntry>;
  zones: ZoneDefinition[];
  props: PropPlacement[];
  spawnPoints: Vec2[];
  /** Short atmosphere notes rendered as ambient effects (no model calls). */
  ambience?: { particles?: 'dust' | 'leaves' | 'sparkles' | 'fireflies' | 'snow' | 'none'; lighting?: 'day' | 'warm' | 'dim' | 'neon' };
}

export function validateEnvironment(env: EnvironmentDefinition): string[] {
  const problems: string[] = [];
  if (env.tiles.length !== env.height) problems.push(`${env.id}: expected ${env.height} rows, got ${env.tiles.length}`);
  env.tiles.forEach((row, y) => {
    if (row.length !== env.width) problems.push(`${env.id}: row ${y} has ${row.length} chars, expected ${env.width}`);
    for (const ch of row) if (!env.legend[ch]) problems.push(`${env.id}: unknown tile '${ch}' in row ${y}`);
  });
  const ids = new Set<string>();
  for (const p of env.props) {
    if (ids.has(p.id)) problems.push(`${env.id}: duplicate prop id ${p.id}`);
    ids.add(p.id);
    if (p.x < 0 || p.y < 0 || p.x + p.w > env.width || p.y + p.h > env.height) problems.push(`${env.id}: prop ${p.id} out of bounds`);
  }
  for (const z of env.zones) {
    if (z.rect.x < 0 || z.rect.y < 0 || z.rect.x + z.rect.w > env.width || z.rect.y + z.rect.h > env.height)
      problems.push(`${env.id}: zone ${z.id} out of bounds`);
  }
  return problems;
}

export function zoneAt(env: EnvironmentDefinition, pos: Vec2): ZoneDefinition | undefined {
  // Prefer the smallest containing zone (most specific).
  let best: ZoneDefinition | undefined;
  for (const z of env.zones) {
    const r = z.rect;
    if (pos.x >= r.x && pos.x < r.x + r.w && pos.y >= r.y && pos.y < r.y + r.h) {
      if (!best || r.w * r.h < best.rect.w * best.rect.h) best = z;
    }
  }
  return best;
}

export function findProp(env: EnvironmentDefinition, idOrObjectId: string): PropPlacement | undefined {
  return env.props.find((p) => p.id === idOrObjectId || p.objectId === idOrObjectId);
}

/** Parse a compact multi-line map literal into rows, trimming the common indentation and blank edges. */
export function mapRows(literal: string): string[] {
  const lines = literal.split('\n');
  while (lines.length && lines[0]!.trim() === '') lines.shift();
  while (lines.length && lines[lines.length - 1]!.trim() === '') lines.pop();
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)![0].length));
  return lines.map((l) => l.slice(indent).replace(/\s+$/, ''));
}
