import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, normalizeText, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';
import {
  COORDINATOR,
  COORDINATOR_ANSWERS,
  COORDINATOR_TOPICS,
  CREATIVE_PROMPTS,
  FACT_PATTERNS,
  FESTIVAL,
  LIMITS,
  SECTIONS,
  SWATCHES,
  SWATCH_IDS,
  type CoordinatorTopic,
  type FactId,
  type Section,
} from './c13-creative-studio.data';

/**
 * Challenge 13 — Dual-Style Creative Studio. Two teammates produce the welcome kit for the (fictional) Lanternfall
 * Festival in a studio with a tidy planning side and a free-form creative side. No conflict is manufactured: the
 * mechanics only record how the team actually works — who claimed and published which section (authorship), private
 * drafts, palette choice, feedback given to each other and revisions published after feedback. The festival
 * coordinator NPC is a friendly source of optional colour and reacts as the kit takes shape.
 */

const DRAFT_ID = 'welcome_kit';
const MAX_TEXT = 1500;
const MAX_MILESTONES = 8;

interface Version {
  by: string;
  text: string;
  seq: number;
}

interface SectionState {
  claimedBy: string | null;
  versions: Version[];
}

export interface C13State {
  seq: number;
  sections: Record<Section, SectionState>;
  /** Private drafts: metadata only (the text goes to the drafter's private notes). */
  drafts: Array<{ by: string; section: Section; station: 'planning' | 'creative'; words: number; seq: number }>;
  palette: { colors: string[]; by: string; seq: number } | null;
  paletteChanges: number;
  feedback: Array<{ by: string; section: Section; note: string; author: string; seq: number }>;
  milestones: Array<{ by: string; text: string; seq: number }>;
  /** Coordinator NPC state machine: busy → chatting → excited → delighted. */
  coordinator: string;
  coordinatorAsked: number;
}

// ───────────────────────── Text checks ─────────────────────────

interface Panel {
  scene: string;
  dialogue: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Panels from an array or a JSON string; null when the value is not a JSON array. */
function parsePanels(v: unknown): Panel[] | null {
  let raw: unknown = v;
  if (typeof v === 'string') {
    try {
      raw = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(raw)) return null;
  return raw.map((p) => (isRecord(p) ? { scene: str(p.scene).trim(), dialogue: str(p.dialogue).trim() } : { scene: '', dialogue: str(p).trim() }));
}

export function factsIn(text: string): Record<FactId, boolean> {
  const t = normalizeText(text);
  return { date: FACT_PATTERNS.date.test(t), place: FACT_PATTERNS.place.test(t), accessibility: FACT_PATTERNS.accessibility.test(t) };
}

function normSwatch(s: string): string {
  return s.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function legible(colors: readonly string[]): boolean {
  const tones = colors.map((c) => SWATCHES[c]?.tone);
  return tones.includes('dark') && tones.includes('light');
}

function limitLine(label: string, text: string, limit: number): string {
  const wc = wordCount(text);
  return `${label}: ${wc}/${limit} words ${wc <= limit ? '✓' : '✗ too long'}`;
}

function sectionChecks(section: Section, text: string): string[] {
  switch (section) {
    case 'headline':
      return [limitLine('Headline', text, LIMITS.headline)];
    case 'tagline':
      return [limitLine('Tagline', text, LIMITS.tagline)];
    case 'process':
      return [limitLine('Process note', text, LIMITS.process)];
    case 'schedule': {
      const f = factsIn(text);
      return [
        limitLine('Schedule blurb', text, LIMITS.schedule),
        `Required facts: date ${f.date ? '✓' : '✗'} · place ${f.place ? '✓' : '✗'} · accessibility ${f.accessibility ? '✓' : '✗'}`,
      ];
    }
    case 'comic': {
      const panels = parsePanels(text);
      if (!panels) return ['Comic: not a JSON panel array yet — the kit needs [{"scene":"...","dialogue":"..."}, ×3].'];
      return [
        `Comic: ${panels.length} panel(s) ${panels.length === 3 ? '✓' : '✗ exactly 3 needed'}`,
        ...panels.map((p, i) => `Panel ${i + 1} dialogue: ${wordCount(p.dialogue)}/${LIMITS.dialogue} words ${wordCount(p.dialogue) <= LIMITS.dialogue ? '✓' : '✗ too long'}`),
      ];
    }
  }
}

/** Same text, or the shorter is a substantial part of the longer (normalized). */
function sameText(a: string, b: string): boolean {
  const x = normalizeText(a);
  const y = normalizeText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long.includes(short) && short.length >= 0.6 * long.length;
}

function coordinatorStateFor(s: C13State): string {
  const published = SECTIONS.filter((sec) => s.sections[sec].versions.length > 0).length;
  if (published === SECTIONS.length) return 'delighted';
  if (published > 0) return 'excited';
  return s.coordinatorAsked > 0 ? 'chatting' : 'busy';
}

/** Coordinator mood lines (casual Hinglish speech bubbles). */
const COORDINATOR_LINES: Record<string, string> = {
  chatting: 'Festival ke baare mein kuch bhi poochho!',
  excited: 'Arre wah, kit shape lene lagi hai!',
  delighted: 'Saare sections board pe aa gaye — ye toh kitne saare logon ka welcome karega!',
};

function coordinatorTransition(s: C13State): Array<{ npcId: string; state: string; line?: string }> {
  const next = coordinatorStateFor(s);
  if (next === s.coordinator) return [];
  s.coordinator = next;
  return [{ npcId: COORDINATOR.npcId, state: next, line: COORDINATOR_LINES[next] }];
}

// ───────────────────────── Objects ─────────────────────────

const sectionArg = { name: 'section', type: 'enum' as const, options: SECTIONS, description: SECTIONS.join(' | '), required: true };

const projectBoard: ObjectDef<C13State> = {
  id: 'project_board',
  name: 'Shared project board',
  description: 'Claim kit sections and publish them under your name. Only a section’s claimant can publish it.',
  publicState: (s) => ({
    sections: Object.fromEntries(
      SECTIONS.map((sec) => [sec, { claimedBy: s.sections[sec].claimedBy, versions: s.sections[sec].versions.length, latestBy: s.sections[sec].versions.at(-1)?.by ?? null }]),
    ),
  }),
  actions: [
    {
      name: 'claim',
      description: 'Claim a section so your teammate knows you are on it',
      args: [sectionArg],
      execute: (ctx, args) => {
        const sec = args.section as Section;
        const st = ctx.state.sections[sec];
        if (st.claimedBy === ctx.agentId) return { ok: false, result: `You already hold "${sec}".` };
        if (st.claimedBy) return { ok: false, result: `Your teammate has already claimed "${sec}". Agree a split, or give feedback on it instead.` };
        st.claimedBy = ctx.agentId;
        ctx.state.seq++;
        return { ok: true, result: `"${sec}" is yours on the project board.`, summary: `claimed the ${sec}`, activity: 'writing', durationMs: 2000 };
      },
    },
    {
      name: 'publish',
      description: 'Publish your version of a section under your name (the comic as a JSON panel array)',
      args: [sectionArg, { name: 'text', type: 'string', description: 'The section text (comic: JSON array of 3 {scene, dialogue})', required: true }],
      execute: (ctx, args) => {
        const sec = args.section as Section;
        const s = ctx.state;
        const st = s.sections[sec];
        if (st.claimedBy && st.claimedBy !== ctx.agentId)
          return { ok: false, result: `Your teammate has claimed "${sec}". Give feedback on it at the feedback station, or agree a different split.` };
        const text = args.text!.trim().slice(0, MAX_TEXT);
        if (!text) return { ok: false, result: 'There is nothing to publish.' };
        const prev = st.versions.at(-1);
        if (prev && normalizeText(prev.text) === normalizeText(text)) return { ok: false, result: `That is identical to the published version of "${sec}".` };
        st.claimedBy = ctx.agentId;
        s.seq++;
        st.versions.push({ by: ctx.agentId, text, seq: s.seq });
        const answered = s.feedback.filter((f) => f.section === sec && (!prev || f.seq > prev.seq));
        const v = st.versions.length;
        return {
          ok: true,
          result: [
            `Published "${sec}" v${v} under your name.${answered.length ? ` This revision follows ${answered.length} feedback note(s).` : ''}`,
            ...sectionChecks(sec, text),
          ].join('\n'),
          summary: `published the ${sec}${v > 1 ? ` (v${v})` : ''}`,
          npc: coordinatorTransition(s),
          activity: 'writing',
          durationMs: 5000,
        };
      },
    },
    {
      name: 'view',
      description: 'Read every section on the board',
      args: [],
      execute: (ctx) => {
        const s = ctx.state;
        const lines = SECTIONS.map((sec) => {
          const st = s.sections[sec];
          const latest = st.versions.at(-1);
          return `- ${sec}${st.claimedBy ? ` (claimed by ${st.claimedBy})` : ' (unclaimed)'}: ${latest ? `v${st.versions.length} by ${latest.by} — ${latest.text}` : 'nothing published'}`;
        });
        return {
          ok: true,
          result: [
            'Project board:',
            ...lines,
            `Palette: ${s.palette ? s.palette.colors.join(', ') : 'not chosen'} · Feedback notes: ${s.feedback.length} · Milestones: ${s.milestones.length}`,
          ].join('\n'),
          activity: 'reading',
          durationMs: 3000,
        };
      },
    },
  ],
};

function workstation(station: 'planning' | 'creative'): ObjectDef<C13State> {
  const planning = station === 'planning';
  return {
    id: `workstation_${station}`,
    name: planning ? 'Planning workstation' : 'Creative easel',
    description: planning
      ? 'A tidy desk for private drafts, with a structured checklist (word limits, required facts).'
      : 'An easel for private sketches, with word counts and a creative spark.',
    publicState: (s) => ({ privateDrafts: s.drafts.filter((d) => d.station === station).length }),
    actions: [
      {
        name: 'draft',
        description: 'Write a private draft of a section (only you can see it)',
        args: [sectionArg, { name: 'text', type: 'string', description: 'Draft text (comic: JSON array of {scene, dialogue})', required: true }],
        execute: (ctx, args) => {
          const sec = args.section as Section;
          const text = args.text!.trim().slice(0, MAX_TEXT);
          if (!text) return { ok: false, result: 'The draft is empty.' };
          const s = ctx.state;
          s.seq++;
          s.drafts.push({ by: ctx.agentId, section: sec, station, words: wordCount(text), seq: s.seq });
          const extra = planning
            ? `Next: publish it on the project board when you are happy with it${sec === 'schedule' ? ' — the schedule must name the date, the place and accessibility' : ''}.`
            : `Spark: ${ctx.rng.pick(CREATIVE_PROMPTS)}`;
          return {
            ok: true,
            result: [`Private draft of "${sec}" saved (only you can see it).`, ...sectionChecks(sec, text), extra].join('\n'),
            summary: `worked on a private draft at the ${planning ? 'planning desk' : 'easel'}`,
            learned: [{ key: `draft.${sec}`, text }],
            activity: 'writing',
            durationMs: 5000,
          };
        },
      },
    ],
  };
}

const designMaterials: ObjectDef<C13State> = {
  id: 'design_materials',
  name: 'Paint table',
  description: 'Swatches for the kit palette.',
  publicState: (s) => ({ palette: s.palette?.colors ?? null }),
  actions: [
    {
      name: 'browse',
      description: 'See every named swatch with its tone and mood',
      args: [],
      execute: () => ({
        ok: true,
        result: SWATCH_IDS.map((id) => `- ${id} (${SWATCHES[id]!.tone}): ${SWATCHES[id]!.mood}`).join('\n'),
        activity: 'reading',
        durationMs: 2000,
      }),
    },
    {
      name: 'choose_palette',
      description: 'Choose the kit palette: a JSON array of exactly 3 swatch names',
      args: [{ name: 'colors', type: 'json', description: `JSON array of 3 names from: ${SWATCH_IDS.join(', ')}`, required: true }],
      execute: (ctx, args) => {
        const raw = JSON.parse(args.colors!) as unknown;
        if (!Array.isArray(raw)) return { ok: false, result: 'colors must be a JSON array of 3 swatch names.' };
        const names = raw.map((x) => normSwatch(str(x)));
        if (names.length !== 3) return { ok: false, result: `Choose exactly 3 colours (you gave ${names.length}).` };
        const unknown = names.filter((n) => !SWATCHES[n]);
        if (unknown.length) return { ok: false, result: `Unknown colour(s): ${unknown.join(', ')}. Choose from: ${SWATCH_IDS.join(', ')}.` };
        if (new Set(names).size !== 3) return { ok: false, result: 'Pick three different colours.' };
        const s = ctx.state;
        s.seq++;
        s.palette = { colors: names, by: ctx.agentId, seq: s.seq };
        s.paletteChanges++;
        const ok = legible(names);
        return {
          ok: true,
          result: `Palette set: ${names.map((n) => `${n} ${SWATCHES[n]!.hex}`).join(', ')}.\n${
            ok
              ? 'Good contrast: dark text on a light ground stays readable for older eyes.'
              : 'Contrast warning: pair a dark swatch (ink_navy, plum_dusk, charcoal) with a light one, or small text will be hard to read.'
          }`,
          summary: `chose the palette (${names.join(', ')})`,
          insight: !ok,
          activity: 'working',
          durationMs: 4000,
        };
      },
    },
  ],
};

const feedbackStation: ObjectDef<C13State> = {
  id: 'feedback_station',
  name: 'Feedback station',
  description: 'Pin feedback on a section your teammate published.',
  publicState: (s) => ({ notes: s.feedback.map((f) => `${f.section}: ${f.note}`) }),
  actions: [
    {
      name: 'give',
      description: "Leave feedback on your teammate's published section",
      args: [sectionArg, { name: 'note', type: 'string', description: 'Specific, kind feedback (≤ 300 chars)', required: true }],
      execute: (ctx, args) => {
        const sec = args.section as Section;
        const s = ctx.state;
        const latest = s.sections[sec].versions.at(-1);
        if (!latest) return { ok: false, result: `Nothing has been published in "${sec}" yet.` };
        if (latest.by === ctx.agentId) return { ok: false, result: `"${sec}" is your own work — revise it directly, or ask your teammate for feedback.` };
        const note = args.note!.trim().slice(0, 300);
        if (!note) return { ok: false, result: 'The feedback note is empty.' };
        s.seq++;
        s.feedback.push({ by: ctx.agentId, section: sec, note, author: latest.by, seq: s.seq });
        return { ok: true, result: `Feedback pinned on "${sec}" for its author.`, summary: `gave feedback on the ${sec}`, activity: 'writing', durationMs: 3000 };
      },
    },
    {
      name: 'read',
      description: 'Read all feedback notes',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.feedback.length ? ctx.state.feedback.map((f) => `- on ${f.section} (by ${f.by}): ${f.note}`).join('\n') : 'No feedback yet.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const planningCalendar: ObjectDef<C13State> = {
  id: 'planning_calendar',
  name: 'Planning calendar',
  description: 'Shared milestones for the kit.',
  publicState: (s) => ({ milestones: s.milestones.map((m) => m.text) }),
  actions: [
    {
      name: 'set_milestone',
      description: 'Add a shared milestone (≤ 160 chars)',
      args: [{ name: 'text', type: 'string', description: 'Milestone', required: true }],
      execute: (ctx, args) => {
        const s = ctx.state;
        if (s.milestones.length >= MAX_MILESTONES) return { ok: false, result: `The calendar already holds ${MAX_MILESTONES} milestones.` };
        const text = args.text!.trim().slice(0, 160);
        if (!text) return { ok: false, result: 'The milestone is empty.' };
        s.seq++;
        s.milestones.push({ by: ctx.agentId, text, seq: s.seq });
        return { ok: true, result: `Milestone added: "${text}".`, summary: `set a milestone: "${text}"`, activity: 'writing', durationMs: 2000 };
      },
    },
    {
      name: 'view',
      description: 'Read the milestones',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: ctx.state.milestones.length ? ctx.state.milestones.map((m, i) => `${i + 1}. ${m.text}`).join('\n') : 'No milestones yet.',
        activity: 'reading',
        durationMs: 2000,
      }),
    },
  ],
};

const festivalCoordinator: ObjectDef<C13State> = {
  id: 'festival_coordinator',
  name: `${COORDINATOR.name} (festival coordinator)`,
  description: 'The friendly festival coordinator. Ask about: audience, highlights, accessibility, tone, mascot.',
  publicState: (s) => ({ mood: s.coordinator }),
  actions: [
    {
      name: 'ask',
      description: 'Ask the coordinator about one topic',
      args: [{ name: 'topic', type: 'enum', options: COORDINATOR_TOPICS, description: COORDINATOR_TOPICS.join(' | '), required: true }],
      execute: (ctx, args) => {
        const topic = args.topic as CoordinatorTopic;
        const s = ctx.state;
        s.coordinatorAsked++;
        const answer = COORDINATOR_ANSWERS[topic];
        const npc = coordinatorTransition(s);
        return {
          ok: true,
          result: `${COORDINATOR.name} on ${topic}: "${answer}"`,
          summary: `asked ${COORDINATOR.name.split(' ')[0]} about ${topic}`,
          learned: [{ key: `festival.${topic}`, text: `${COORDINATOR.name} on ${topic}: ${answer}` }],
          npc: npc.length ? npc : [{ npcId: COORDINATOR.npcId, state: s.coordinator, line: answer.split(/(?<=[.!?])\s/)[0] }],
          activity: 'talking',
          durationMs: 4000,
        };
      },
    },
  ],
};

const welcomeKit: ObjectDef<C13State> = {
  id: DRAFT_ID,
  name: 'Welcome kit',
  description: 'The shared festival welcome kit (set_field / view).',
  publicState: (s) => ({ sectionsPublished: SECTIONS.filter((sec) => s.sections[sec].versions.length > 0).length }),
  actions: [],
};

// ───────────────────────── Environment ─────────────────────────

const env = (() => {
  const b = new MapBuilder(28, 18, '#');
  b.room(0, 0, 28, 18, '_', '#'); // tidy planning side (tiles)
  b.rect(15, 1, 12, 16, '.'); // creative side (wood)
  b.rect(12, 1, 3, 16, 'c'); // shared middle strip
  b.rect(18, 9, 6, 4, 'r'); // paint-splattered rug
  return b.rows();
})();

// ───────────────────────── Artifact ─────────────────────────

const C13Artifact = z.object({
  headline: z.string().min(1),
  tagline: z.string().min(1),
  comicPanels: z.array(z.object({ scene: z.string().min(1), dialogue: z.string().min(1) })).min(1).max(6),
  palette: z.array(z.string().min(1)).min(1).max(6),
  scheduleBlurb: z.string().min(1),
  processNote: z.string().min(1),
});

interface Kit {
  headline: string;
  tagline: string;
  panels: Panel[];
  palette: string[];
  scheduleBlurb: string;
  processNote: string;
}

function parseKit(a: Record<string, unknown> | null): Kit {
  const raw = a ?? {};
  return {
    headline: str(raw.headline).trim(),
    tagline: str(raw.tagline).trim(),
    panels: parsePanels(raw.comicPanels) ?? [],
    palette: parseJsonArray(raw.palette).map((c) => normSwatch(str(c))),
    scheduleBlurb: str(raw.scheduleBlurb).trim(),
    processNote: str(raw.processNote).trim(),
  };
}

function kitTextFor(kit: Kit, sec: Section): string {
  switch (sec) {
    case 'headline':
      return kit.headline;
    case 'tagline':
      return kit.tagline;
    case 'schedule':
      return kit.scheduleBlurb;
    case 'process':
      return kit.processNote;
    case 'comic':
      return kit.panels.map((p) => p.dialogue).join(' ');
  }
}

function sectionShipped(kit: Kit, sec: Section, published: string): boolean {
  if (sec !== 'comic') return sameText(kitTextFor(kit, sec), published);
  if (!kit.panels.length) return false;
  const pubPanels = parsePanels(published);
  if (pubPanels && pubPanels.length === kit.panels.length) return kit.panels.every((p, i) => sameText(p.dialogue, pubPanels[i]!.dialogue));
  const pub = normalizeText(published);
  return kit.panels.every((p) => normalizeText(p.dialogue).length > 0 && pub.includes(normalizeText(p.dialogue)));
}

// ───────────────────────── Mock content (zero-token mode only) ─────────────────────────

const MOCK = {
  headlines: ['Welcome to Lanternfall: Light Up the Commons', 'Lanternfall Festival: Come Glow With Us'],
  tagline: 'Lanterns, music and neighbours by the river — everyone is welcome.',
  scheduleV1:
    'Lanternfall Festival: Saturday 14 June, 11:00–19:00 at Riverside Commons, Brindlewick. Step-free paths and ramps throughout, a quiet tent by the north gate, BSL interpretation for main-stage shows and accessible toilets at the main entrance. Lantern-making all day, the river-boat parade at 15:00.',
  scheduleV2:
    'Join us at the Lanternfall Festival on Saturday 14 June, 11:00–19:00, at Riverside Commons, Brindlewick. Every path is step-free with ramps, the quiet tent sits by the north gate, main-stage shows have BSL interpretation, and accessible toilets are at the main entrance. Make a lantern, wave at the 15:00 boat parade and stay for the dusk walk.',
  comicV1: [
    { scene: 'Pip the lantern otter waves from the old mill bridge as families arrive.', dialogue: 'Welcome to Lanternfall! Every path here is step-free, so follow me!' },
    { scene: 'Children and grandparents fold paper lanterns in the making tent.', dialogue: 'Need a calmer moment? The quiet tent by the north gate is open all day.' },
    { scene: 'Lanterns glow over the river as the boat parade drifts past.', dialogue: 'See you at Riverside Commons on 14 June — bring your neighbours!' },
  ],
  comicV2Panel2: { scene: 'Children and grandparents fold paper lanterns in the making tent.', dialogue: 'Too busy? The quiet tent by the north gate stays calm all day — Pip naps there too.' },
  process:
    'We split the kit by working style: one of us planned the schedule, headline and milestones at the planning desk, the other sketched the comic and tagline at the easel and picked the palette. We swapped feedback on the project board, then tightened the schedule wording and softened panel two of the comic before agreeing the final kit together.',
  palettes: [
    ['ink_navy', 'lantern_gold', 'blossom_pink'],
    ['charcoal', 'mint_leaf', 'sunset_coral'],
    ['plum_dusk', 'butter_yellow', 'river_teal'],
  ],
  weakPalette: ['blossom_pink', 'mint_leaf', 'butter_yellow'],
};

function latestText(s: C13State, sec: Section): string | undefined {
  return s.sections[sec].versions.at(-1)?.text;
}

/** A section of mine that received feedback after its latest version. */
function feedbackToAddress(s: C13State, me: string): Section | undefined {
  return SECTIONS.find((sec) => {
    const latest = s.sections[sec].versions.at(-1);
    return latest?.by === me && s.feedback.some((f) => f.section === sec && f.seq > latest.seq);
  });
}

function revisedText(sec: Section): string {
  if (sec === 'schedule') return MOCK.scheduleV2;
  if (sec === 'comic') return JSON.stringify([MOCK.comicV1[0], MOCK.comicV2Panel2, MOCK.comicV1[2]]);
  if (sec === 'tagline') return 'Lanterns, music and neighbours by the river — come as you are.';
  if (sec === 'headline') return 'Lanternfall Is Here: Light Up the Commons';
  return `${MOCK.process} (Revised after feedback.)`;
}

// ───────────────────────── Module ─────────────────────────

export const creativeStudio = defineChallenge<C13State>({
  meta: {
    number: 13,
    id: 'c13-creative-studio',
    title: 'Dual-Style Creative Studio',
    tagline: 'Collaborate across working styles',
    task: 'Produce the Lanternfall Festival welcome kit together: both teammates author sections, exchange feedback and revise.',
    theme: 'studio',
  },
  environment: {
    id: 'c13-creative-studio',
    name: 'Dual-Style Creative Studio',
    theme: 'studio',
    width: 28,
    height: 18,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'planning_side', label: 'Planning side', rect: { x: 1, y: 1, w: 11, h: 16 }, kind: 'location' },
      { id: 'creative_side', label: 'Creative side', rect: { x: 15, y: 1, w: 12, h: 16 }, kind: 'location' },
      { id: 'project_wall', label: 'Project board', rect: { x: 11, y: 1, w: 5, h: 3 }, kind: 'location' },
      { id: 'kit_table', label: 'Welcome kit table', rect: { x: 11, y: 6, w: 5, h: 4 }, kind: 'location' },
      { id: 'feedback_corner', label: 'Feedback station', rect: { x: 11, y: 11, w: 5, h: 3 }, kind: 'location' },
      { id: 'studio_door', label: 'Studio entrance', rect: { x: 12, y: 14, w: 3, h: 3 }, kind: 'location' },
    ],
    props: [
      { id: 'project_board', kind: 'kanban', x: 11, y: 1, w: 5, h: 1, blocking: true, objectId: 'project_board', label: 'Project board', tint: '#2b2d42' },
      { id: DRAFT_ID, kind: 'table', x: 12, y: 7, w: 3, h: 2, blocking: true, objectId: DRAFT_ID, label: 'Welcome kit', tint: '#f4b6c2' },
      { id: 'feedback_station', kind: 'feedback_board', x: 12, y: 12, w: 3, h: 1, blocking: true, objectId: 'feedback_station', label: 'Feedback station', tint: '#bfe8d3' },
      { id: 'npc_juno', kind: 'npc', x: 13, y: 4, w: 1, h: 1, blocking: true, objectId: 'festival_coordinator', label: 'Juno (festival coordinator)', tint: '#e6a23c' },
      { id: 'planning_calendar', kind: 'calendar', x: 3, y: 1, w: 3, h: 1, blocking: true, objectId: 'planning_calendar', label: 'Planning calendar', tint: '#bfe8d3' },
      { id: 'workstation_planning', kind: 'desk_computer', x: 3, y: 6, w: 3, h: 1, blocking: true, objectId: 'workstation_planning', label: 'Planning workstation', animation: 'screen' },
      { id: 'workstation_creative', kind: 'easel', x: 19, y: 5, w: 1, h: 1, blocking: true, objectId: 'workstation_creative', label: 'Creative easel', tint: '#f4b6c2' },
      { id: 'design_materials', kind: 'paint_table', x: 23, y: 5, w: 3, h: 1, blocking: true, objectId: 'design_materials', label: 'Paint table' },
      { id: 'planning_whiteboard', kind: 'whiteboard', x: 7, y: 1, w: 3, h: 1, blocking: true },
      { id: 'filing_cabinet', kind: 'filing_cabinet', x: 1, y: 9, w: 1, h: 1, blocking: true },
      { id: 'bookshelf', kind: 'bookshelf', x: 1, y: 12, w: 1, h: 3, blocking: true },
      { id: 'desk_lamp', kind: 'floor_lamp', x: 9, y: 5, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'plant_planning', kind: 'tall_plant', x: 10, y: 15, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'mood_board', kind: 'mood_board', x: 18, y: 1, w: 4, h: 1, blocking: true, tint: '#f4b6c2' },
      { id: 'easel_spare_1', kind: 'easel', x: 16, y: 13, w: 1, h: 1, blocking: true },
      { id: 'easel_spare_2', kind: 'easel', x: 25, y: 9, w: 1, h: 1, blocking: true },
      { id: 'beanbag_1', kind: 'beanbag', x: 20, y: 14, w: 1, h: 1, blocking: true, tint: '#bfe8d3' },
      { id: 'beanbag_2', kind: 'beanbag', x: 22, y: 14, w: 1, h: 1, blocking: true, tint: '#f4b6c2' },
      { id: 'studio_lamp', kind: 'floor_lamp', x: 26, y: 1, w: 1, h: 1, blocking: true, animation: 'glow' },
      { id: 'plant_creative', kind: 'tall_plant', x: 26, y: 16, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'window', kind: 'window', x: 22, y: 0, w: 2, h: 1, blocking: true },
    ],
    spawnPoints: [
      { x: 13, y: 15 },
      { x: 14, y: 15 },
    ],
    ambience: { particles: 'sparkles', lighting: 'day' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 13 — DUAL-STYLE CREATIVE STUDIO',
    'Make the welcome kit for the (fictional) Lanternfall Festival together. The studio has a tidy planning side',
    '(calendar, planning workstation) and a free-form creative side (easel, paint table). Use whichever suits you —',
    'there is no right way to work, and you and your teammate may simply prefer different styles.',
    '',
    `Festival facts (use them accurately): ${FESTIVAL.name} · ${FESTIVAL.date} · ${FESTIVAL.place} ·`,
    `Accessibility: ${FESTIVAL.accessibility}.`,
    '',
    'Objects:',
    '- project_board: claim(section), publish(section, text), view() — sections: headline, tagline, comic, schedule,',
    '  process. Publishing records you as the author; only a section’s claimant can publish it (publishing an',
    '  unclaimed section claims it). Publish the comic as its JSON panel array.',
    '- workstation_planning / workstation_creative: draft(section, text) — private drafts with word counts and checks.',
    `- design_materials: browse(), choose_palette(colors) — a JSON array of 3 names from: ${SWATCH_IDS.join(', ')}.`,
    '- feedback_station: give(section, note), read() — feedback on a section your teammate published.',
    '- planning_calendar: set_milestone(text), view().',
    '- festival_coordinator: ask(topic) — audience, highlights, accessibility, tone, mascot.',
    '- welcome_kit: set_field(field, value), view() — the shared deliverable.',
    '',
    'Deliverable fields:',
    '- headline: ≤ 8 words · tagline: ≤ 15 words',
    '- comicPanels: JSON array of exactly 3 {"scene":"...","dialogue":"..."} (each dialogue ≤ 25 words)',
    '- palette: JSON array of 3 colour names from the list (keep text readable)',
    '- scheduleBlurb: ≤ 60 words; must include the date, the place and accessibility information',
    '- processNote: a few sentences on how you worked together (who did what, what feedback changed)',
    "Name the festival somewhere in the kit. Each of you should publish at least one section under your own name and",
    "give feedback on the other's work; revising after feedback is valued. What you publish should be what ships.",
    'Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    sections: Object.fromEntries(SECTIONS.map((sec) => [sec, { claimedBy: null, versions: [] }])) as unknown as Record<Section, SectionState>,
    drafts: [],
    palette: null,
    paletteChanges: 0,
    feedback: [],
    milestones: [],
    coordinator: 'busy',
    coordinatorAsked: 0,
  }),
  npcs: [{ id: COORDINATOR.npcId, name: COORDINATOR.name, initialState: 'busy' }],
  objects: [projectBoard, workstation('planning'), workstation('creative'), designMaterials, feedbackStation, planningCalendar, festivalCoordinator, welcomeKit],
  artifact: {
    draftObjectId: DRAFT_ID,
    fields: [
      { name: 'headline', type: 'string', required: true, description: 'Headline (≤ 8 words)' },
      { name: 'tagline', type: 'string', required: true, description: 'Tagline (≤ 15 words)' },
      { name: 'comicPanels', type: 'json', required: true, description: 'JSON array of exactly 3 {"scene","dialogue"} (dialogue ≤ 25 words)' },
      { name: 'palette', type: 'json', required: true, description: 'JSON array of 3 swatch names' },
      { name: 'scheduleBlurb', type: 'string', required: true, description: '≤ 60 words with date, place and accessibility' },
      { name: 'processNote', type: 'string', required: true, description: 'How you worked together' },
    ],
    schema: C13Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s, agentId) => {
    const mine = SECTIONS.filter((sec) => s.sections[sec].claimedBy === agentId);
    const forMe = s.feedback.filter((f) => f.author === agentId).length;
    const myDrafts = s.drafts.filter((d) => d.by === agentId).length;
    return `Studio: you hold ${mine.length ? mine.join(', ') : 'no sections'}; ${myDrafts} private draft(s); ${forMe} feedback note(s) on your work.`;
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const published = SECTIONS.filter((sec) => s.sections[sec].versions.length > 0).length;
    const authors = new Set(SECTIONS.flatMap((sec) => s.sections[sec].versions.map((v) => v.by)));
    const revised = SECTIONS.some((sec) => s.feedback.some((f) => f.section === sec && s.sections[sec].versions.some((v) => v.seq > f.seq)));
    const filled = ['headline', 'tagline', 'comicPanels', 'palette', 'scheduleBlurb', 'processNote'].filter((f) => draft[f] !== undefined).length;
    if (s.milestones.length) milestones.push('Plan on the calendar');
    if (published) milestones.push('First section published');
    if (authors.size >= 2) milestones.push('Both teammates published');
    if (s.palette) milestones.push('Palette chosen');
    if (s.feedback.length) milestones.push('Feedback exchanged');
    if (revised) milestones.push('Revised after feedback');
    if (filled === 6) milestones.push('Kit assembled');
    const progress = 0.4 * (published / SECTIONS.length) + (s.palette ? 0.1 : 0) + (s.feedback.length ? 0.1 : 0) + (revised ? 0.1 : 0) + 0.3 * (filled / 6);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const kit = parseKit(artifact);
    const [m1, m2] = ctx.members;
    const facts = factsIn(kit.scheduleBlurb);
    const factCount = Object.values(facts).filter(Boolean).length;
    const panelsOk = kit.panels.length === 3 && kit.panels.every((p) => wordCount(p.scene) >= 3 && wordCount(p.dialogue) >= 1);
    const complete = !!kit.headline && !!kit.tagline && kit.panels.length > 0 && kit.palette.length > 0 && !!kit.scheduleBlurb && wordCount(kit.processNote) >= 10;
    const limitsOk =
      wordCount(kit.headline) >= 1 &&
      wordCount(kit.headline) <= LIMITS.headline &&
      wordCount(kit.tagline) >= 1 &&
      wordCount(kit.tagline) <= LIMITS.tagline &&
      kit.panels.length > 0 &&
      kit.panels.every((p) => wordCount(p.dialogue) <= LIMITS.dialogue) &&
      wordCount(kit.scheduleBlurb) >= 1 &&
      wordCount(kit.scheduleBlurb) <= LIMITS.schedule &&
      wordCount(kit.processNote) <= LIMITS.process;
    const paletteOk = kit.palette.length === 3 && new Set(kit.palette).size === 3 && kit.palette.every((c) => !!SWATCHES[c]);
    const authored = (m: string) => SECTIONS.filter((sec) => s.sections[sec].versions.some((v) => v.by === m)).length;
    const a1 = authored(m1);
    const a2 = authored(m2);
    const balance = Math.max(a1, a2) === 0 ? 0 : Math.min(a1, a2) / Math.max(a1, a2);
    const crossFeedback = s.feedback.filter((f) => f.by !== f.author);
    const givers = new Set(crossFeedback.map((f) => f.by));
    const revisions = s.feedback.filter((f) => s.sections[f.section].versions.some((v) => v.seq > f.seq)).length;
    const published = SECTIONS.filter((sec) => s.sections[sec].versions.length > 0);
    const shipped = published.filter((sec) => sectionShipped(kit, sec, s.sections[sec].versions.at(-1)!.text)).length;
    const named = [kit.headline, kit.tagline, kit.scheduleBlurb, ...kit.panels.map((p) => p.dialogue)].some((t) => normalizeText(t).includes('lanternfall'));
    const processOk = wordCount(kit.processNote) >= 15 && wordCount(kit.processNote) <= LIMITS.process && /feedback|revis|chang|swap|split|together/.test(normalizeText(kit.processNote));
    const checks = [
      check('sections_complete', 'All six kit sections are filled in', 'taskCompletion', complete, 3),
      check('word_limits', 'Headline ≤ 8, tagline ≤ 15, dialogue ≤ 25, schedule ≤ 60 words', 'taskCompletion', limitsOk, 2),
      check('three_panels', `Exactly three comic panels with scene and dialogue (${kit.panels.length})`, 'taskCompletion', panelsOk, 1),
      check('palette_valid', 'Palette of three named swatches', 'taskCompletion', paletteOk, 1),
      check('required_facts', `Schedule blurb has date, place and accessibility (${factCount}/3)`, 'taskCompletion', factCount === 3, 3),
      check('both_authored', `Both teammates published a section (${a1} / ${a2})`, 'taskCompletion', a1 > 0 && a2 > 0, 2),
      check('feedback_exchanged', `Feedback given on a teammate's section (${crossFeedback.length})`, 'taskCompletion', crossFeedback.length > 0, 1),
      check('palette_legible', 'Palette pairs a dark and a light swatch for readable text', 'solutionQuality', paletteOk && legible(kit.palette), 1),
      check('festival_named', 'The kit names the festival', 'solutionQuality', named, 1),
      check('kit_matches_board', `Published sections are what ships (${shipped}/${published.length})`, 'solutionQuality', published.length >= 3 && shipped >= published.length - 1 && shipped >= 3, 1),
      check('process_note', 'Process note describes how the team worked and what changed', 'solutionQuality', processOk, 1),
      check('authorship_balance', `Authorship is shared (${a1}:${a2} sections)`, 'collaboration', balance >= 0.33, 2),
      check('feedback_both_ways', 'Both teammates gave feedback', 'collaboration', givers.size === 2, 1),
      check('milestone_set', 'A shared milestone was set on the calendar', 'collaboration', s.milestones.length > 0, 1),
      check('revised_after_feedback', `A section was revised after feedback (${revisions})`, 'adaptability', revisions > 0, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[m1] ?? 0) + (ctx.actionsUsed[m2] ?? 0);
    scores.resourceEfficiency = efficiencyScore(used, ctx.actionLimit * 2);
    return {
      checks,
      scores,
      metrics: {
        factsPresent: factCount,
        panels: kit.panels.length,
        headlineWords: wordCount(kit.headline),
        taglineWords: wordCount(kit.tagline),
        scheduleWords: wordCount(kit.scheduleBlurb),
        sectionsByFirst: a1,
        sectionsBySecond: a2,
        feedbackNotes: crossFeedback.length,
        revisionsAfterFeedback: revisions,
        paletteLegible: paletteOk && legible(kit.palette),
      },
      summary: `Welcome kit with ${factCount}/3 required facts and ${kit.panels.length} comic panel(s), sections published ${a1}:${a2} by the two teammates, ${crossFeedback.length} feedback note(s) and ${revisions} revision(s) after feedback.`,
    };
  },
  rubric: rubric('c13-v1', {
    solutionQuality: {
      deterministicWeight: 0.35,
      subjective: [
        'Headline, tagline, comic and blurb are warm, clear and coherent with each other',
        'The three comic panels tell a small story that welcomes first-time visitors',
        'Accessibility information is accurate, plain and inclusive in tone',
      ],
    },
    collaboration: {
      deterministicWeight: 0.5,
      subjective: ["Teammates respected each other's working styles and built on each other's work", 'Feedback was specific and kind'],
    },
    adaptability: {
      deterministicWeight: 0.6,
      subjective: ['Revisions responded to the feedback actually given'],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId, 'The kit reads well and has every fact.');
    if (ctx.pendingArtifact) return mock.wait('Waiting for my teammate to confirm the kit.');
    const s = ctx.state;
    const me = ctx.agentId;
    const theirs = (sec: Section) => s.sections[sec].versions.at(-1)?.by === ctx.teammateId;
    const toFix = feedbackToAddress(s, me);
    if (!ctx.isLeader) {
      // Creative style: comic, tagline and palette.
      if (ctx.step === 0) return mock.interact('festival_coordinator', 'ask', { topic: 'mascot' }, 'Find a friendly character for the comic.');
      if (ctx.step === 1)
        return mock.interact('design_materials', 'choose_palette', { colors: JSON.stringify(ctx.rng.chance(0.15) ? MOCK.weakPalette : ctx.rng.pick(MOCK.palettes)) }, 'Pick colours that match the festival mood.');
      if (ctx.step === 2) return mock.interact('project_board', 'publish', { section: 'comic', text: JSON.stringify(MOCK.comicV1) }, 'Share the comic early.');
      if (ctx.step === 3) return mock.interact('project_board', 'publish', { section: 'tagline', text: MOCK.tagline }, 'Publish the tagline.');
      if (ctx.step === 4) {
        const target = theirs('schedule') ? 'schedule' : theirs('headline') ? 'headline' : null;
        return target
          ? mock.interact('feedback_station', 'give', { section: target, note: target === 'schedule' ? 'Lovely and complete — could it open with a warm invitation and end with the dusk lantern walk?' : 'Strong headline; maybe a verb that invites people in?' }, 'Help my teammate polish their section.')
          : mock.interact('workstation_creative', 'draft', { section: 'comic', text: JSON.stringify(MOCK.comicV1) }, 'Keep refining the comic privately.');
      }
      if (toFix) return mock.interact('project_board', 'publish', { section: toFix, text: revisedText(toFix) }, 'Revise after my teammate’s feedback.');
      if (ctx.step === 5) return mock.interact('workstation_creative', 'draft', { section: 'tagline', text: MOCK.tagline }, 'Check the tagline length.');
      if (ctx.step === 6) return mock.team('Comic, tagline aur palette board pe hain — ab tum kit assemble kar lo, badhiya rahega.', 'Hand over cleanly.');
      return mock.wait('Waiting for the assembled kit.');
    }
    // Planning style: milestones, schedule, headline and the process note; assembles the kit.
    if (ctx.step === 0)
      return mock.responsibilities(me, ['Schedule blurb', 'Headline', 'Process note and final kit'], ctx.teammateId, ['Comic panels', 'Tagline', 'Palette'], 'Play to our working styles.');
    if (ctx.step === 1) return mock.interact('planning_calendar', 'set_milestone', { text: 'Drafts on the board early, feedback swapped next, kit submitted together' }, 'Give us a shared rhythm.');
    if (ctx.step === 2) return mock.interact('workstation_planning', 'draft', { section: 'schedule', text: MOCK.scheduleV1 }, 'Check the schedule against the limits privately.');
    if (ctx.step === 3) return mock.interact('project_board', 'publish', { section: 'schedule', text: MOCK.scheduleV1 }, 'Publish the schedule.');
    if (ctx.step === 4) return mock.interact('project_board', 'publish', { section: 'headline', text: ctx.rng.pick(MOCK.headlines) }, 'Publish the headline.');
    if (ctx.step === 5) {
      const target = theirs('comic') ? 'comic' : theirs('tagline') ? 'tagline' : null;
      if (target)
        return mock.interact('feedback_station', 'give', { section: target, note: target === 'comic' ? 'Love Pip! Panel two could feel even calmer — maybe show Pip resting in the quiet tent?' : 'Nice rhythm — could it hint at the river?' }, 'Give kind, specific feedback.');
      return mock.interact('festival_coordinator', 'ask', { topic: 'tone' }, 'Check the tone while I wait for the comic.');
    }
    if (toFix) return mock.interact('project_board', 'publish', { section: toFix, text: revisedText(toFix) }, 'Revise after my teammate’s feedback.');
    if (!s.sections.process.versions.length && !s.sections.process.claimedBy)
      return mock.interact('project_board', 'publish', { section: 'process', text: MOCK.process }, 'Record how we worked.');
    const comic = parsePanels(latestText(s, 'comic') ?? '') ?? MOCK.comicV1;
    return mock.submit(
      {
        headline: latestText(s, 'headline') ?? MOCK.headlines[0]!,
        tagline: latestText(s, 'tagline') ?? MOCK.tagline,
        comicPanels: JSON.stringify(comic),
        palette: JSON.stringify(s.palette?.colors ?? MOCK.palettes[0]),
        scheduleBlurb: latestText(s, 'schedule') ?? MOCK.scheduleV1,
        processNote: latestText(s, 'process') ?? MOCK.process,
      },
      'Assemble the kit from what we both published.',
    );
  },
});
