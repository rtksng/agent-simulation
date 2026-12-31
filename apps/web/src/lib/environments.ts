import { getChallenge, SOCIETY_ENVIRONMENT } from '@pixel/challenge-engine';
import type { EnvironmentDefinition, WorldState } from '@pixel/sim-core';

/** Resolve an environment id (society or a challenge instance id) to its geometry. */
export function environmentFor(state: WorldState | null, envId: string): EnvironmentDefinition | null {
  if (envId === SOCIETY_ENVIRONMENT.id) return SOCIETY_ENVIRONMENT;
  const inst = state?.instances[envId];
  if (!inst) return null;
  try {
    return { ...getChallenge(inst.challengeNumber).environment, id: envId };
  } catch {
    return null;
  }
}

/** Flat colors for lightweight previews (the full painter lives in the game engine). */
export const TILE_PREVIEW_COLORS: Record<string, string> = {
  void: '#0e0c16',
  wall: '#3a3358',
  floor_wood: '#b98a5e',
  floor_tile: '#d9cbb0',
  floor_stone: '#a9a39a',
  floor_metal: '#7d8594',
  carpet: '#8a5a7a',
  rug: '#b3555a',
  grass: '#6fa85b',
  path: '#d8c28f',
  dirt: '#94704f',
  sand: '#e2cf96',
  water: '#4f8fc9',
  hedge: '#3f7a46',
  flowers: '#d77aa0',
  stage: '#8c5b3e',
  bridge: '#9b7b52',
  gravel: '#bcb1a1',
};

export const AGENT_COLORS = ['#e8735a', '#f2b544', '#4ea6a0', '#9b6fb0', '#77b5d9', '#e28aa6', '#7fb069', '#d9a066', '#c9d36f', '#6fc9b8', '#b38cd9', '#f08f5f', '#8fb3ff', '#ffcf6b'];

export function colorForAgent(agentId: string): string {
  let h = 0;
  for (let i = 0; i < agentId.length; i++) h = (h * 31 + agentId.charCodeAt(i)) >>> 0;
  return AGENT_COLORS[h % AGENT_COLORS.length]!;
}
