import { describe, expect, it } from 'vitest';
import { NavGrid, pathDurationMs, isAdjacentToRect, mapRows, validateEnvironment, type EnvironmentDefinition } from '@pixel/sim-core';

const env: EnvironmentDefinition = {
  id: 'test',
  name: 'Test',
  theme: 'lounge',
  width: 7,
  height: 5,
  tiles: mapRows(`
    #######
    #.....#
    #.###.#
    #.....#
    #######
  `),
  legend: { '#': { kind: 'wall', walkable: false }, '.': { kind: 'floor_wood', walkable: true } },
  zones: [{ id: 'room', label: 'Room', rect: { x: 1, y: 1, w: 5, h: 3 }, kind: 'location' }],
  props: [{ id: 'desk', kind: 'desk', x: 5, y: 3, w: 1, h: 1, blocking: true, objectId: 'desk' }],
  spawnPoints: [{ x: 1, y: 1 }],
};

describe('NavGrid', () => {
  it('validates the environment', () => {
    expect(validateEnvironment(env)).toEqual([]);
  });

  it('finds the shortest 4-connected path around obstacles', () => {
    const grid = NavGrid.fromEnvironment(env);
    const path = grid.findPath({ x: 1, y: 1 }, { x: 4, y: 3 })!;
    expect(path[0]).toEqual({ x: 1, y: 1 });
    expect(path[path.length - 1]).toEqual({ x: 4, y: 3 });
    expect(path.length - 1).toBe(5); // manhattan distance is achievable via the left column
    for (let i = 1; i < path.length; i++) {
      const d = Math.abs(path[i]!.x - path[i - 1]!.x) + Math.abs(path[i]!.y - path[i - 1]!.y);
      expect(d).toBe(1);
      expect(grid.isWalkable(path[i]!.x, path[i]!.y)).toBe(true);
    }
  });

  it('is deterministic', () => {
    const grid = NavGrid.fromEnvironment(env);
    const a = grid.findPath({ x: 1, y: 1 }, { x: 5, y: 1 });
    const b = grid.findPath({ x: 1, y: 1 }, { x: 5, y: 1 });
    expect(a).toEqual(b);
  });

  it('treats blocking props as obstacles and reports unreachable goals', () => {
    const grid = NavGrid.fromEnvironment(env);
    expect(grid.isWalkable(5, 3)).toBe(false);
    expect(grid.findPath({ x: 1, y: 1 }, { x: 5, y: 3 })).toBeNull();
    expect(grid.findPath({ x: 1, y: 1 }, { x: 0, y: 0 })).toBeNull();
  });

  it('lists interaction tiles adjacent to an object', () => {
    const grid = NavGrid.fromEnvironment(env);
    const tiles = grid.interactionTiles({ x: 5, y: 3, w: 1, h: 1 });
    expect(tiles).toContainEqual({ x: 5, y: 2 });
    expect(tiles).toContainEqual({ x: 4, y: 3 });
    for (const t of tiles) expect(isAdjacentToRect(t, { x: 5, y: 3, w: 1, h: 1 })).toBe(true);
  });

  it('derives movement duration from path length', () => {
    expect(pathDurationMs([{ x: 0, y: 0 }], 2)).toBe(0);
    expect(pathDurationMs([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], 2)).toBe(1000);
  });
});
