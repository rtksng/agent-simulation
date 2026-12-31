'use client';

import { appearanceFromSeed, seedFromString } from '@pixel/character-assets';
import type { AppearanceDescriptor } from '@pixel/shared';
import { API_URL } from './api';

const cache = new Map<string, Promise<AppearanceDescriptor | null>>();

export function isCharacterAsset(spriteKey: string | null | undefined): spriteKey is string {
  return !!spriteKey && /^chr_[a-z0-9]+$/.test(spriteKey);
}

/** Seed text used when an agent has no uploaded character (matches the world renderer). */
export function portraitSeed(spriteKey: string, displayName: string, agentId: string): string {
  return spriteKey && !spriteKey.startsWith('participant:') ? spriteKey : `${displayName}:${agentId}`;
}

/** The stored appearance of an uploaded character (fetched once per page), or null. */
export function storedDescriptor(assetId: string): Promise<AppearanceDescriptor | null> {
  let p = cache.get(assetId);
  if (!p) {
    p = fetch(`${API_URL}/api/characters/${assetId}/meta`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m: { descriptor?: AppearanceDescriptor } | null) => m?.descriptor ?? null)
      .catch(() => null);
    cache.set(assetId, p);
  }
  return p;
}

/** Appearance for a sprite key: the uploaded character when there is one, otherwise a stable seeded look. */
export async function descriptorFor(spriteKey: string | null | undefined, seedText: string): Promise<AppearanceDescriptor> {
  const stored = isCharacterAsset(spriteKey) ? await storedDescriptor(spriteKey) : null;
  return stored ?? appearanceFromSeed(seedFromString(seedText));
}
