import type { Decision, Dimension } from '@pixel/shared';
import { clamp } from '@pixel/shared';
import type { Rubric, RubricDimension, ValidationCheck } from './types';

// ───────────────────────── Scoring helpers ─────────────────────────

/** Weighted percentage of passed checks for one dimension (null if the dimension has no checks). */
export function dimensionScore(checks: ValidationCheck[], dimension: Dimension): number | null {
  const relevant = checks.filter((c) => c.dimension === dimension);
  if (relevant.length === 0) return null;
  const total = relevant.reduce((a, c) => a + c.weight, 0);
  if (total <= 0) return null;
  return Math.round((relevant.filter((c) => c.passed).reduce((a, c) => a + c.weight, 0) / total) * 100);
}

export function scoresFromChecks(checks: ValidationCheck[]): Partial<Record<Dimension, number>> {
  const out: Partial<Record<Dimension, number>> = {};
  for (const d of ['taskCompletion', 'solutionQuality', 'collaboration', 'resourceEfficiency', 'adaptability'] as Dimension[]) {
    const s = dimensionScore(checks, d);
    if (s !== null) out[d] = s;
  }
  return out;
}

/** 100 when nothing was used, falling linearly to `floor` when the full allowance was used. */
export function efficiencyScore(used: number, allowance: number, floor = 20): number {
  if (allowance <= 0) return 100;
  return Math.round(clamp(100 - (used / allowance) * (100 - floor), floor, 100));
}

export function pct(n: number): number {
  return Math.round(clamp(n, 0, 100));
}

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9%.\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fraction (0–1) of keyword groups found in the text; each group is satisfied by any of its synonyms. */
export function keywordCoverage(text: string, groups: ReadonlyArray<readonly string[]>): number {
  if (groups.length === 0) return 1;
  const t = normalizeText(text);
  const hits = groups.filter((g) => g.some((k) => t.includes(normalizeText(k)))).length;
  return hits / groups.length;
}

export function wordCount(s: string): number {
  const t = s.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function parseJsonArray<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const v = JSON.parse(value);
      return Array.isArray(v) ? (v as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function check(id: string, label: string, dimension: Dimension, passed: boolean, weight = 1, detail?: string): ValidationCheck {
  return { id, label, dimension, passed, weight, detail };
}

/**
 * Standard rubric. `deterministicWeight` is the share of a dimension that comes from the challenge's own deterministic
 * score; the remainder comes from generic metrics (collaboration, efficiency, adaptability) or Claude subjective
 * evaluation when `subjective` criteria are listed.
 */
export function rubric(version: string, dims: Partial<Record<Dimension, RubricDimension>>): Rubric {
  const base: Record<Dimension, RubricDimension> = {
    taskCompletion: { deterministicWeight: 1 },
    solutionQuality: { deterministicWeight: 0.5, subjective: ['Overall quality of the final deliverable against the challenge requirements'] },
    collaboration: { deterministicWeight: 0.4, subjective: ['Both teammates contributed and built on each other\'s information'] },
    resourceEfficiency: { deterministicWeight: 1 },
    adaptability: { deterministicWeight: 0.6, subjective: ['The team adjusted its approach after setbacks or new information'] },
  };
  return { version, dimensions: { ...base, ...dims } };
}

// ───────────────────────── Mock-policy helpers (zero-token mode only) ─────────────────────────

export const mock = {
  interact(objectId: string, action: string, args: Record<string, string | number>, rationale: string, message?: string): Decision {
    return {
      action: { type: 'interact', objectId, action, args: Object.entries(args).map(([name, value]) => ({ name, value: String(value) })) },
      rationale,
      ...(message ? { message } : {}),
    };
  },
  team(text: string, rationale: string): Decision {
    return { action: { type: 'send_message', channel: 'team', to: [], text }, rationale };
  },
  move(target: string, rationale: string): Decision {
    return { action: { type: 'move_to', target }, rationale };
  },
  setField(draftObjectId: string, field: string, value: string, rationale: string): Decision {
    return mock.interact(draftObjectId, 'set_field', { field, value }, rationale);
  },
  submit(fields: Record<string, string>, rationale: string): Decision {
    return {
      action: { type: 'submit_artifact', fields: Object.entries(fields).map(([name, value]) => ({ name, value })) },
      rationale,
    };
  },
  confirm(artifactId: string, rationale = 'The deliverable covers what we agreed.'): Decision {
    return { action: { type: 'confirm_submission', artifactId }, rationale };
  },
  responsibilities(a: string, itemsA: string[], b: string, itemsB: string[], rationale: string): Decision {
    return {
      action: {
        type: 'negotiate_responsibilities',
        responsibilities: [
          { agentId: a, items: itemsA },
          { agentId: b, items: itemsB },
        ],
      },
      rationale,
    };
  },
  claimRole(role: string, rationale: string): Decision {
    return { action: { type: 'claim_role', role }, rationale };
  },
  wait(rationale = 'Waiting for my teammate.'): Decision {
    return { action: { type: 'wait', until: 'teammate' }, rationale };
  },
  observe(rationale = 'Taking a closer look around.'): Decision {
    return { action: { type: 'observe' }, rationale };
  },
};
