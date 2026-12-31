import { describe, expect, it } from 'vitest';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ACTION_PROFILES, decisionSchemaForProfile, DecisionSchema, normalizeDecision, GeneratedPersonaSchema, type ActionProfile } from '@pixel/shared';

describe('structured-output schemas', () => {
  for (const profile of Object.keys(ACTION_PROFILES).filter((p) => p !== 'spectator') as ActionProfile[]) {
    it(`converts the ${profile} decision schema for the Messages API`, () => {
      const format = zodOutputFormat(decisionSchemaForProfile(profile) as never) as unknown as { type: string; schema: Record<string, unknown> };
      expect(format.type).toBe('json_schema');
      const json = JSON.stringify(format.schema);
      expect(json).toContain('anyOf');
      expect(json).toContain('"additionalProperties":false');
      // A schema of reasonable size keeps prompts compact.
      expect(json.length).toBeLessThan(20_000);
    });
  }

  it('round-trips every action variant through validation and normalization', () => {
    const samples = [
      { action: { type: 'propose_partnership', to: 'agt_b', contribution: 'x'.repeat(400), strengths: 's', rationale: 'r' }, rationale: 'because' },
      { action: { type: 'send_message', channel: 'team', to: [], text: 'hello' }, rationale: 'sync' },
      { action: { type: 'interact', objectId: 'lock', action: 'try', args: [{ name: 'north', value: 'ruby' }] }, rationale: 'test' },
      { action: { type: 'wait', until: 'message' }, rationale: 'waiting' },
    ];
    for (const s of samples) {
      const parsed = DecisionSchema.safeParse(s);
      expect(parsed.success).toBe(true);
      if (parsed.success) {
        const n = normalizeDecision(parsed.data);
        if (n.action.type === 'propose_partnership') expect(n.action.contribution.length).toBeLessThanOrEqual(240);
      }
    }
    expect(DecisionSchema.safeParse({ action: { type: 'teleport' }, rationale: 'x' }).success).toBe(false);
  });

  it('converts the persona schema', () => {
    const format = zodOutputFormat(GeneratedPersonaSchema as never) as unknown as { schema: Record<string, unknown> };
    expect(JSON.stringify(format.schema)).toContain('compactSummary');
  });
});
