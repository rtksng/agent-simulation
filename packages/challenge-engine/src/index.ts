import { CHECKPOINT_CHALLENGES, roundForChallenge, type ChallengeSummaryDto } from '@pixel/shared';
import { CHALLENGES } from './challenges';
import type { ChallengeModule } from './types';

export * from './types';
export * from './helpers';
export * from './instance';
export * from './tiles';
export * from './society';
export { CHALLENGES } from './challenges';
export * from './challenges';
export { genericChallenge, placeholderChallenge, type GenericChallengeDefinition } from './challenges/generic';

const custom = new Map<number, ChallengeModule<unknown>>();

/** Register an administrator-defined custom challenge (numbers ≥ 100). */
export function registerCustomChallenge(module: ChallengeModule<unknown>): void {
  if (module.meta.number < 100) throw new Error('Custom challenges use numbers ≥ 100');
  custom.set(module.meta.number, module);
}

export function getChallenge(number: number): ChallengeModule<unknown> {
  const c = CHALLENGES.find((m) => m.meta.number === number) ?? custom.get(number);
  if (!c) throw new Error(`Unknown challenge ${number}`);
  return c as ChallengeModule<unknown>;
}

export function listChallenges(): ChallengeSummaryDto[] {
  const all = [...CHALLENGES, ...custom.values()] as ChallengeModule<unknown>[];
  return all.map((c) => {
    let roundName = 'Custom';
    try {
      roundName = roundForChallenge(c.meta.number).name;
    } catch {
      /* custom challenge */
    }
    return {
      number: c.meta.number,
      id: c.meta.id,
      title: c.meta.title,
      tagline: c.meta.tagline,
      task: c.meta.task,
      checkpoint: CHECKPOINT_CHALLENGES.includes(c.meta.number),
      roundName,
      theme: c.meta.theme,
      custom: c.meta.number >= 100,
    };
  });
}
