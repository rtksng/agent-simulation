import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import type { CustomChallengeRequest } from '@pixel/shared';
import { defineChallenge, type ChallengeModule } from '../types';
import { check, efficiencyScore, mock, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';

/**
 * Generic text-deliverable challenge in a workshop room. Used for administrator-defined custom challenges.
 */

export interface GenericState {
  notes: Array<{ by: string; text: string }>;
  briefReads: Record<string, number>;
}

export interface GenericChallengeDefinition extends CustomChallengeRequest {
  number: number;
  id: string;
  tagline?: string;
}

function workshopTiles(): string[] {
  const b = new MapBuilder(24, 16, '#');
  b.room(0, 0, 24, 16, '_', '#');
  b.rect(6, 5, 12, 6, 'r');
  return b.rows();
}

export function genericChallenge(def: GenericChallengeDefinition): ChallengeModule<GenericState> {
  const sectionNames = def.sections.map((s) => s.name.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase());
  const shape: Record<string, z.ZodType> = {};
  def.sections.forEach((s, i) => (shape[sectionNames[i]!] = z.string().min(1)));
  const schema = z.object(shape) as unknown as z.ZodType<Record<string, unknown>>;
  return defineChallenge<GenericState>({
    meta: {
      number: def.number,
      id: def.id,
      title: def.title,
      tagline: def.tagline ?? def.brief.slice(0, 80),
      task: def.brief,
      theme: def.theme || 'workshop',
    },
    environment: {
      id: def.id,
      name: def.title,
      theme: def.theme || 'workshop',
      width: 24,
      height: 16,
      tiles: workshopTiles(),
      legend: LEGEND,
      zones: [{ id: 'workshop', label: 'Workshop', rect: { x: 1, y: 1, w: 22, h: 14 }, kind: 'location' }],
      props: [
        { id: 'brief_board', kind: 'notice_board', x: 9, y: 1, w: 6, h: 1, blocking: true, objectId: 'brief_board', label: 'Brief' },
        { id: 'whiteboard', kind: 'whiteboard', x: 2, y: 1, w: 4, h: 1, blocking: true, objectId: 'whiteboard', label: 'Shared notes' },
        { id: 'deliverable_desk', kind: 'desk', x: 11, y: 12, w: 2, h: 1, blocking: true, objectId: 'deliverable_desk', label: 'Deliverable' },
        { id: 'table', kind: 'table', x: 10, y: 7, w: 4, h: 2, blocking: true },
        { id: 'plant_a', kind: 'tall_plant', x: 1, y: 14, w: 1, h: 1, blocking: true, animation: 'sway' },
        { id: 'plant_b', kind: 'tall_plant', x: 22, y: 14, w: 1, h: 1, blocking: true, animation: 'sway' },
        { id: 'lamp', kind: 'floor_lamp', x: 20, y: 2, w: 1, h: 1, blocking: true, animation: 'flicker' },
      ],
      spawnPoints: [
        { x: 11, y: 10 },
        { x: 12, y: 10 },
      ],
      ambience: { particles: 'dust', lighting: 'warm' },
    },
    limits: { actionsPerAgent: 12, teamMessagesPerAgent: 10, simMinutes: 20 },
    brief: [
      `CHALLENGE ${def.number} — ${def.title.toUpperCase()}`,
      def.brief,
      '',
      'Deliverable sections (fields of deliverable_desk):',
      ...def.sections.map((s, i) => `- ${sectionNames[i]}: ${s.description} (≤ ${s.maxWords} words)`),
      '',
      'Objects: brief_board.read(), whiteboard.write(text) / whiteboard.read(), deliverable_desk.set_field(field, value) / view().',
      'Finish with submit_artifact; your teammate confirms it.',
    ].join('\n'),
    createInitialState: () => ({ notes: [], briefReads: {} }),
    objects: [
      {
        id: 'brief_board',
        name: 'Brief board',
        description: 'The full challenge brief and evaluation criteria.',
        publicState: () => ({}),
        actions: [
          {
            name: 'read',
            description: 'Read the brief and the evaluation criteria',
            args: [],
            execute: (ctx) => {
              ctx.state.briefReads[ctx.agentId] = (ctx.state.briefReads[ctx.agentId] ?? 0) + 1;
              return { ok: true, result: `${def.brief}\n\nCriteria:\n${def.rubric.map((r) => `- ${r}`).join('\n')}`, activity: 'reading', durationMs: 3000 };
            },
          },
        ],
      },
      {
        id: 'whiteboard',
        name: 'Shared whiteboard',
        description: 'Team notes visible to both members.',
        publicState: (s) => ({ notes: s.notes.map((n) => n.text) }),
        actions: [
          {
            name: 'write',
            description: 'Add a note (≤ 200 chars)',
            args: [{ name: 'text', type: 'string', description: 'Note', required: true }],
            execute: (ctx, args) => {
              ctx.state.notes.push({ by: ctx.agentId, text: args.text!.slice(0, 200) });
              return { ok: true, result: 'Note added.', summary: 'added a whiteboard note', activity: 'writing', durationMs: 3000 };
            },
          },
          {
            name: 'read',
            description: 'Read the whiteboard',
            args: [],
            execute: (ctx) => ({ ok: true, result: ctx.state.notes.map((n) => `- ${n.text}`).join('\n') || '(empty)', activity: 'reading', durationMs: 1500 }),
          },
        ],
      },
      {
        id: 'deliverable_desk',
        name: 'Deliverable desk',
        description: 'Holds the shared deliverable draft.',
        publicState: () => ({}),
        actions: [],
      },
    ],
    artifact: {
      draftObjectId: 'deliverable_desk',
      fields: def.sections.map((s, i) => ({ name: sectionNames[i]!, type: 'string' as const, required: true, description: `${s.description} (≤ ${s.maxWords} words)` })),
      schema,
    },
    progress: (s, draft) => {
      const filled = sectionNames.filter((n) => typeof draft[n] === 'string' && (draft[n] as string).length > 0).length;
      return { progress: filled / sectionNames.length, milestones: filled === sectionNames.length ? ['All sections drafted'] : [] };
    },
    validate: (s, artifact, ctx) => {
      const a = (artifact ?? {}) as Record<string, string>;
      const checks = def.sections.flatMap((sec, i) => {
        const v = a[sectionNames[i]!] ?? '';
        const wc = wordCount(v);
        return [
          check(`section_${sectionNames[i]}`, `Section "${sec.name}" completed`, 'taskCompletion', wc >= Math.min(10, sec.maxWords), 2),
          check(`limit_${sectionNames[i]}`, `Section "${sec.name}" within ${sec.maxWords} words`, 'solutionQuality', wc > 0 && wc <= sec.maxWords, 1),
        ];
      });
      checks.push(check('notes_shared', 'Team used the shared whiteboard', 'collaboration', s.notes.length > 0, 1));
      const scores = scoresFromChecks(checks);
      const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
      scores.resourceEfficiency = efficiencyScore(used, ctx.actionLimit * 2);
      return { checks, scores, metrics: { sections: sectionNames.length }, summary: `${checks.filter((c) => c.passed).length}/${checks.length} checks passed.` };
    },
    rubric: rubric(`${def.id}-v1`, {
      solutionQuality: { deterministicWeight: 0.3, subjective: def.rubric },
    }),
    mockPolicy: (ctx) => {
      if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
      if (ctx.step === 0) return mock.interact('brief_board', 'read', {}, 'Understand the brief first.');
      if (ctx.step === 1) return mock.interact('whiteboard', 'write', { text: ctx.isLeader ? 'I will draft the sections.' : 'I will review and confirm.' }, 'Agree who does what.');
      if (!ctx.isLeader) return mock.wait('Waiting for the draft.');
      const fields: Record<string, string> = {};
      def.sections.forEach((sec, i) => (fields[sectionNames[i]!] = `Mock draft for ${sec.name}: a short placeholder response written by the rule-based mock policy for development runs.`));
      return mock.submit(fields, 'All sections drafted.');
    },
  });
}

/** Temporary module for a challenge whose bespoke environment is not built yet (keeps the tournament playable). */
export function placeholderChallenge(number: number, id: string, title: string, tagline: string, task: string, theme: string): ChallengeModule<GenericState> {
  return genericChallenge({
    number,
    id,
    title,
    tagline,
    brief: task,
    theme,
    sections: [
      { name: 'approach', description: 'How the team approached the task', maxWords: 150 },
      { name: 'solution', description: 'The proposed solution', maxWords: 250 },
    ],
    rubric: ['The solution addresses the task directly', 'The reasoning is clear and specific'],
  });
}
