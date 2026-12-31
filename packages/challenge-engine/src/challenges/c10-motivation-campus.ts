import { z } from 'zod';
import { MapBuilder, type PropPlacement } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';
import {
  C10_ACTIVITIES,
  C10_ACTIVITY_IDS,
  C10_BUDGET,
  C10_CONCERNS,
  C10_CONCERN_IDS,
  C10_CRUNCH_HOURS,
  C10_MAX_WEEKLY_HOURS,
  C10_MEMBERS,
  C10_MEMBER_IDS,
  C10_TOPICS,
  C10_TOP_CONCERNS,
  C10_WEEKS,
  type C10Activity,
  type C10Concern,
  type C10Member,
  type C10Root,
  type C10Spot,
  type C10Topic,
} from './c10-motivation-campus.data';

/**
 * Challenge 10 — Motivation Campus. The fictional Riverside Robotics Club lost its regional competition and its
 * motivation. Eight member NPCs (finite-state machines disengaged → heard → hopeful) each carry one documented concern
 * and a deeper root cause that only the right conversation topic reveals. A deterministic morale model scores any plan
 * by which concerns and root causes its activities address, under hard time (≤ 10 h/week) and coin (≤ 100) limits.
 */

export interface C10PlanEntry {
  activityId: C10Activity;
  week: number;
  owner: C10Member;
}

type MemberState = 'disengaged' | 'heard' | 'hopeful';

export interface C10PlanStats {
  weekly: number[];
  maxWeekly: number;
  coins: number;
  concerns: Set<C10Concern>;
  roots: Set<C10Root>;
  owners: Record<string, number>;
}

const isActivity = (x: unknown): x is C10Activity => typeof x === 'string' && (C10_ACTIVITY_IDS as readonly string[]).includes(x);
const isMember = (x: unknown): x is C10Member => typeof x === 'string' && (C10_MEMBER_IDS as readonly string[]).includes(x);
const isConcern = (x: unknown): x is C10Concern => typeof x === 'string' && (C10_CONCERN_IDS as readonly string[]).includes(x);

/** Hours per week, coins and what a set of scheduled activities addresses. A plan above 8 h in any week recreates the crunch. */
export function planStats(plan: readonly C10PlanEntry[]): C10PlanStats {
  const weekly = Array.from({ length: C10_WEEKS }, () => 0);
  const concerns = new Set<C10Concern>();
  const roots = new Set<C10Root>();
  const owners: Record<string, number> = {};
  let coins = 0;
  for (const e of plan) {
    const a = C10_ACTIVITIES[e.activityId];
    for (let w = e.week; w < e.week + a.weeks && w <= C10_WEEKS; w++) weekly[w - 1]! += a.hours;
    coins += a.coins;
    a.concerns.forEach((c) => concerns.add(c));
    a.roots.forEach((r) => roots.add(r));
    owners[e.owner] = (owners[e.owner] ?? 0) + 1;
  }
  const maxWeekly = Math.max(...weekly);
  if (maxWeekly > C10_CRUNCH_HOURS) roots.delete('crunch_culture');
  return { weekly, maxWeekly, coins, concerns, roots, owners };
}

/**
 * Deterministic morale (0–100) of one member for a plan. Hopeful = heard and morale ≥ 80, which needs being heard plus
 * the member's documented concern and root cause addressed (unheard members top out at 75).
 */
export function memberMorale(id: C10Member, stats: C10PlanStats, ctx: { heard: boolean; revealed: boolean; goalsMeasurable: boolean }): number {
  const m = C10_MEMBERS[id];
  let morale = 20;
  if (ctx.heard) morale += 15;
  if (ctx.revealed) morale += 5;
  if (stats.concerns.has(m.concern)) morale += 20;
  if (stats.roots.has(m.root)) morale += 25;
  const owns = stats.owners[id] ?? 0;
  if (owns >= 1 && owns <= 2) morale += 5;
  if (owns > 2) morale -= 20;
  if (ctx.goalsMeasurable) morale += 5;
  if (stats.maxWeekly > C10_CRUNCH_HOURS) morale -= id === 'maya' ? 20 : 5;
  return Math.max(0, Math.min(100, morale));
}

export const isMeasurableGoal = (text: string) => /\d/.test(text);
export const isMeasurableMeasure = (text: string) => /\d/.test(text) && /(week|month|day|by |per |each|every|end of)/i.test(text);

function textOf(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (v && typeof v === 'object')
    return Object.values(v as Record<string, unknown>)
      .filter((x) => typeof x === 'string' || typeof x === 'number')
      .join(' — ');
  return '';
}

// ───────────────────────── State ─────────────────────────

interface C10State {
  seq: number;
  feedbackReadBy: string[];
  members: Record<C10Member, { state: MemberState; heardBy: string[]; revealedSeq: number | null; revealedBy: string | null }>;
  goals: string[];
  goalsSetBy: string[];
  plan: Array<C10PlanEntry & { by: string; seq: number }>;
  planChanges: Array<{ seq: number; by: string; activityId: C10Activity; kind: 'schedule' | 'unschedule' }>;
  announcements: Array<{ seq: number; by: string; hopeful: number }>;
}

function goalsMeasurable(goals: readonly string[]): boolean {
  return goals.length >= 2 && goals.every(isMeasurableGoal);
}

function describePlan(s: C10State): string {
  const stats = planStats(s.plan);
  const rows = s.plan.map((e) => {
    const a = C10_ACTIVITIES[e.activityId];
    return `- ${e.activityId} (week ${e.week}${a.weeks > 1 ? `–${e.week + a.weeks - 1}` : ''}, owner ${e.owner}, ${a.hours} h/week, ${a.coins} coins)`;
  });
  return [
    rows.length ? `Scheduled:\n${rows.join('\n')}` : 'Nothing scheduled yet.',
    `Hours per week (limit ${C10_MAX_WEEKLY_HOURS}): ${stats.weekly.map((h, i) => `w${i + 1} ${h}`).join(', ')}. Coins: ${stats.coins}/${C10_BUDGET}.`,
  ].join('\n');
}

// ───────────────────────── Objects ─────────────────────────

const feedbackBoard: ObjectDef<C10State> = {
  id: 'feedback_board',
  name: 'Feedback board',
  description: 'Anonymous survey results: the club’s eight documented concerns.',
  publicState: (s) => ({ readBy: s.feedbackReadBy.length }),
  actions: [
    {
      name: 'read',
      description: 'Read the eight documented concerns',
      args: [],
      execute: (ctx) => {
        if (!ctx.state.feedbackReadBy.includes(ctx.agentId)) ctx.state.feedbackReadBy.push(ctx.agentId);
        const lines = C10_CONCERN_IDS.map((c) => `- ${c} — ${C10_CONCERNS[c].title} (raised by ${C10_CONCERNS[c].raisedBy}/8): "${C10_CONCERNS[c].quote}"`);
        const text = `Riverside Robotics Club survey after the regional loss (anonymous):\n${lines.join('\n')}`;
        return { ok: true, result: text, summary: 'read the feedback board', learned: [{ key: 'c10.feedback', text }], activity: 'reading', durationMs: 4000 };
      },
    },
  ],
};

function spotObject(spot: C10Spot, label: string): ObjectDef<C10State> {
  const members = C10_MEMBER_IDS.filter((m) => C10_MEMBERS[m].spot === spot);
  return {
    id: spot,
    name: label,
    description: `Members here: ${members.map((m) => `${m} (${C10_MEMBERS[m].role})`).join(', ')}.`,
    publicState: (s) => Object.fromEntries(members.map((m) => [m, s.members[m].state])),
    actions: [
      {
        name: 'talk',
        description: 'Talk with one member about a topic',
        args: [
          { name: 'memberId', type: 'enum', options: members, description: 'Member at this spot', required: true },
          { name: 'topic', type: 'enum', options: C10_TOPICS, description: 'Conversation topic', required: true },
        ],
        execute: (ctx, args) => {
          const id = args.memberId as C10Member;
          const topic = args.topic as C10Topic;
          const m = C10_MEMBERS[id];
          const st = ctx.state.members[id];
          ctx.state.seq++;
          if (!st.heardBy.includes(ctx.agentId)) st.heardBy.push(ctx.agentId);
          if (st.state === 'disengaged') st.state = 'heard';
          if (topic === m.keyTopic) {
            const first = st.revealedSeq === null;
            if (first) {
              st.revealedSeq = ctx.state.seq;
              st.revealedBy = ctx.agentId;
            }
            const text = `${m.name} (${m.role}) on ${topic}: "${m.reveal}"`;
            return {
              ok: true,
              result: text,
              summary: `talked with ${m.name} about ${topic}`,
              learned: [{ key: `c10.root.${id}`, text }],
              npc: [{ npcId: id, state: st.state, line: m.reveal }],
              insight: first,
              activity: 'talking',
              durationMs: 6000,
            };
          }
          const text = `${m.name} (${m.role}) on ${topic}: "${m.surface}" (${m.hint})`;
          return {
            ok: true,
            result: text,
            summary: `talked with ${m.name} about ${topic}`,
            learned: [{ key: `c10.talk.${id}`, text }],
            npc: [{ npcId: id, state: st.state, line: m.surface }],
            activity: 'talking',
            durationMs: 5000,
          };
        },
      },
    ],
  };
}

const goalBoard: ObjectDef<C10State> = {
  id: 'goal_board',
  name: 'Goal board',
  description: 'The club’s shared goals for the next six weeks.',
  publicState: (s) => ({ goals: s.goals }),
  actions: [
    {
      name: 'set',
      description: 'Replace the goals: JSON list of 1–5 measurable goals (text or {"goal","target"})',
      args: [{ name: 'goals', type: 'json', description: 'JSON list of goals', required: true }],
      execute: (ctx, args) => {
        const raw = JSON.parse(args.goals!) as unknown;
        if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5) return { ok: false, result: 'goals must be a JSON list of 1–5 goals.' };
        const goals = raw.map(textOf).map((g) => g.slice(0, 160));
        if (goals.some((g) => g.length < 5)) return { ok: false, result: 'Every goal needs at least a few words.' };
        ctx.state.goals = goals;
        if (!ctx.state.goalsSetBy.includes(ctx.agentId)) ctx.state.goalsSetBy.push(ctx.agentId);
        const measurable = goals.filter(isMeasurableGoal).length;
        return {
          ok: true,
          result: `Goal board updated (${measurable}/${goals.length} goals have a measurable target).`,
          summary: `set ${goals.length} club goals`,
          activity: 'writing',
          durationMs: 4000,
        };
      },
    },
    {
      name: 'read',
      description: 'Read the goal board',
      args: [],
      execute: (ctx) => ({ ok: true, result: ctx.state.goals.length ? ctx.state.goals.map((g, i) => `${i + 1}. ${g}`).join('\n') : 'No goals yet.', activity: 'reading', durationMs: 2000 }),
    },
  ],
};

const WEEK_OPTIONS = Array.from({ length: C10_WEEKS }, (_, i) => String(i + 1));

const activityPlanner: ObjectDef<C10State> = {
  id: 'activity_planner',
  name: 'Activity planner kiosk',
  description: `Schedules activities: at most ${C10_MAX_WEEKLY_HOURS} hours in any week and ${C10_BUDGET} coins in total.`,
  publicState: (s) => {
    const stats = planStats(s.plan);
    return { activities: s.plan.map((e) => `${e.activityId}@w${e.week}`), coinsUsed: stats.coins, busiestWeekHours: stats.maxWeekly };
  },
  actions: [
    {
      name: 'catalogue',
      description: 'List every activity with hours, weeks, coins and the concerns it addresses',
      args: [],
      execute: () => {
        const lines = C10_ACTIVITY_IDS.map((id) => {
          const a = C10_ACTIVITIES[id];
          return `- ${id}: ${a.label} — ${a.hours} h/week × ${a.weeks} week${a.weeks > 1 ? 's' : ''}, ${a.coins} coins; addresses: ${a.concerns.join(', ') || 'no documented concern'}`;
        });
        const text = `Activity catalogue (limits: ≤ ${C10_MAX_WEEKLY_HOURS} h in any week, ≤ ${C10_BUDGET} coins total):\n${lines.join('\n')}`;
        return { ok: true, result: text, learned: [{ key: 'c10.catalogue', text }], activity: 'reading', durationMs: 3000 };
      },
    },
    {
      name: 'schedule',
      description: 'Schedule an activity starting in a week (1–6) with a member as owner',
      args: [
        { name: 'activityId', type: 'enum', options: C10_ACTIVITY_IDS, description: 'Activity id', required: true },
        { name: 'week', type: 'enum', options: WEEK_OPTIONS, description: 'Start week (1–6)', required: true },
        { name: 'owner', type: 'enum', options: C10_MEMBER_IDS, description: 'Member who owns it', required: true },
      ],
      execute: (ctx, args) => {
        const id = args.activityId as C10Activity;
        const week = Number(args.week);
        const a = C10_ACTIVITIES[id];
        if (ctx.state.plan.some((e) => e.activityId === id)) return { ok: false, result: `${id} is already scheduled; unschedule it first to move it.` };
        if (week + a.weeks - 1 > C10_WEEKS) return { ok: false, result: `${id} runs ${a.weeks} weeks, so it must start by week ${C10_WEEKS - a.weeks + 1}.` };
        const entry = { activityId: id, week, owner: args.owner as C10Member };
        const stats = planStats([...ctx.state.plan, entry]);
        const over = stats.weekly.map((h, i) => ({ h, w: i + 1 })).filter((x) => x.h > C10_MAX_WEEKLY_HOURS);
        if (over.length) return { ok: false, result: `That would exceed ${C10_MAX_WEEKLY_HOURS} h in week ${over.map((o) => `${o.w} (${o.h} h)`).join(', ')}.` };
        if (stats.coins > C10_BUDGET) return { ok: false, result: `That would cost ${stats.coins} coins; the budget is ${C10_BUDGET}.` };
        ctx.state.seq++;
        ctx.state.plan.push({ ...entry, by: ctx.agentId, seq: ctx.state.seq });
        ctx.state.planChanges.push({ seq: ctx.state.seq, by: ctx.agentId, activityId: id, kind: 'schedule' });
        return {
          ok: true,
          result: `Scheduled ${id} from week ${week} (owner ${entry.owner}).\n${describePlan(ctx.state)}`,
          summary: `scheduled ${id} in week ${week}`,
          activity: 'working',
          durationMs: 4000,
        };
      },
    },
    {
      name: 'unschedule',
      description: 'Remove a scheduled activity',
      args: [{ name: 'activityId', type: 'enum', options: C10_ACTIVITY_IDS, description: 'Activity id', required: true }],
      execute: (ctx, args) => {
        const id = args.activityId as C10Activity;
        const i = ctx.state.plan.findIndex((e) => e.activityId === id);
        if (i < 0) return { ok: false, result: `${id} is not scheduled.` };
        ctx.state.plan.splice(i, 1);
        ctx.state.seq++;
        ctx.state.planChanges.push({ seq: ctx.state.seq, by: ctx.agentId, activityId: id, kind: 'unschedule' });
        return { ok: true, result: `Removed ${id}.\n${describePlan(ctx.state)}`, summary: `removed ${id} from the plan`, activity: 'working', durationMs: 3000 };
      },
    },
    {
      name: 'view',
      description: 'Show the plan, hours per week, coins, and artifact-ready JSON',
      args: [],
      execute: (ctx) => {
        const json = ctx.state.plan.map((e) => ({ activityId: e.activityId, week: e.week, owner: e.owner, addresses: [...C10_ACTIVITIES[e.activityId].concerns] }));
        return { ok: true, result: `${describePlan(ctx.state)}\nactivities JSON: ${JSON.stringify(json)}`, activity: 'reading', durationMs: 2000 };
      },
    },
  ],
};

function reactionLine(id: C10Member, morale: number, stats: C10PlanStats): string {
  const m = C10_MEMBERS[id];
  if (morale >= 80) return m.hopefulLine;
  if (!stats.roots.has(m.root)) return m.missingLine;
  if ((stats.owners[id] ?? 0) > 2) return 'Mere plate pe three ya usse zyada activities? Isse toh burnout ho jayega.';
  if (id === 'maya' && stats.maxWeekly > C10_CRUNCH_HOURS) return 'Ek week mein eight hours se zyada? Yeh toh phir se wahi crunch hai.';
  return 'Pehle se better hai, par meri main tension abhi bhi list mein nahi hai.';
}

const stage: ObjectDef<C10State> = {
  id: 'stage',
  name: 'Announcement stage',
  description: 'Announce the current plan to the whole club and watch each member react (3 announcements).',
  publicState: (s) => ({ announcements: s.announcements.length, hopeful: C10_MEMBER_IDS.filter((m) => s.members[m].state === 'hopeful').length }),
  actions: [
    {
      name: 'announce',
      description: 'Announce the plan currently in the planner (and goal board) to the club',
      args: [{ name: 'plan', type: 'string', description: 'What you tell the club (≤ 500 characters)', required: true }],
      maxUses: 3,
      resource: 'announcements',
      execute: (ctx, args) => {
        const text = args.plan!.trim();
        if (text.length < 10) return { ok: false, result: 'Say a little more about the plan (at least a sentence).' };
        const s = ctx.state;
        const stats = planStats(s.plan);
        const measurable = goalsMeasurable(s.goals);
        const npc: Array<{ npcId: string; state: string; line: string }> = [];
        const lines: string[] = [];
        for (const id of C10_MEMBER_IDS) {
          const st = s.members[id];
          const m = C10_MEMBERS[id];
          if (st.state === 'disengaged') {
            const line = '(phone se nazar hi nahi hat rahi; abhi tak kisi ne baat hi nahi ki)';
            npc.push({ npcId: id, state: st.state, line });
            lines.push(`- ${m.name} (disengaged): ${line}`);
            continue;
          }
          const morale = memberMorale(id, stats, { heard: true, revealed: st.revealedSeq !== null, goalsMeasurable: measurable });
          st.state = morale >= 80 ? 'hopeful' : 'heard';
          const line = reactionLine(id, morale, stats);
          npc.push({ npcId: id, state: st.state, line });
          lines.push(`- ${m.name} (${st.state}): "${line}"`);
        }
        const hopeful = C10_MEMBER_IDS.filter((m) => s.members[m].state === 'hopeful').length;
        s.seq++;
        s.announcements.push({ seq: s.seq, by: ctx.agentId, hopeful });
        return {
          ok: true,
          result: `You announce: "${text.slice(0, 500)}"\nPlan: ${s.plan.length} activities, ${stats.coins}/${C10_BUDGET} coins, busiest week ${stats.maxWeekly} h.\nReactions:\n${lines.join('\n')}\nHopeful: ${hopeful}/8.`,
          summary: `announced the plan (${hopeful}/8 members hopeful)`,
          npc,
          insight: hopeful < 8,
          activity: 'talking',
          durationMs: 7000,
        };
      },
    },
  ],
};

const planTable: ObjectDef<C10State> = {
  id: 'plan_table',
  name: 'Recovery plan',
  description: 'Picnic table holding the shared recovery-plan draft (set_field / view).',
  publicState: (s) => ({ scheduled: s.plan.length }),
  actions: [],
};

// ───────────────────────── Environment ─────────────────────────

const tiles = (() => {
  const b = new MapBuilder(30, 20, ',');
  b.border('h');
  b.rect(1, 1, 8, 3, ':'); // feedback plaza
  b.rect(21, 1, 8, 3, ':'); // goal plaza
  b.rect(1, 9, 28, 2, '='); // promenade
  b.rect(14, 1, 2, 18, '='); // north–south path
  b.rect(17, 4, 7, 4, 'd'); // tents on packed earth
  b.rect(19, 12, 8, 6, 'g'); // fountain square
  b.rect(10, 14, 9, 4, 'p'); // announcement stage
  return b.rows();
})();

const npcProps: PropPlacement[] = (
  [
    ['maya', 3, 6],
    ['leo', 6, 6],
    ['sam', 4, 5],
    ['priya', 18, 5],
    ['jun', 22, 5],
    ['tariq', 20, 6],
    ['ines', 21, 14],
    ['bea', 24, 13],
  ] as const
).map(([id, x, y]) => ({ id: `npc_${id}`, kind: 'npc', x, y, w: 1, h: 1, blocking: true, label: `${C10_MEMBERS[id].name} (${C10_MEMBERS[id].role})`, tint: C10_MEMBERS[id].tint }));

// ───────────────────────── Artifact ─────────────────────────

const jsonList = z.array(z.unknown());
const C10Artifact = z.object({
  priorities: jsonList.min(1),
  goals: jsonList.min(1),
  activities: z.array(z.record(z.string(), z.unknown())).min(1),
  communicationPlan: z.string().min(10),
  successMeasures: jsonList.min(1),
});

interface ParsedActivity {
  entry: C10PlanEntry | null;
  mapped: boolean;
  problem?: string;
}

/** Tolerant parsing of the artifact's activities list. Entries with a bad id, week or owner do not count. */
export function parseActivities(raw: unknown): ParsedActivity[] {
  const seen = new Set<string>();
  return parseJsonArray<Record<string, unknown>>(raw).map((o, i) => {
    const id = o?.activityId;
    if (!isActivity(id)) return { entry: null, mapped: false, problem: `#${i + 1}: unknown activity "${String(id)}"` };
    if (seen.has(id)) return { entry: null, mapped: false, problem: `#${i + 1}: ${id} listed twice` };
    seen.add(id);
    const week = typeof o.week === 'number' ? o.week : Number(o.week);
    if (!Number.isInteger(week) || week < 1 || week + C10_ACTIVITIES[id].weeks - 1 > C10_WEEKS) return { entry: null, mapped: false, problem: `#${i + 1}: ${id} cannot start in week ${String(o.week)}` };
    if (!isMember(o.owner)) return { entry: null, mapped: false, problem: `#${i + 1}: owner "${String(o.owner)}" is not a club member` };
    const addresses = (Array.isArray(o.addresses) ? o.addresses : [o.addresses]).filter((c) => c !== undefined && c !== null);
    const mapped = addresses.length > 0 && addresses.every((c) => isConcern(c) && C10_ACTIVITIES[id].concerns.includes(c));
    return { entry: { activityId: id, week, owner: o.owner }, mapped, problem: mapped ? undefined : `#${i + 1}: ${id} does not address ${JSON.stringify(o.addresses ?? null)}` };
  });
}

// ───────────────────────── Mock data (zero-token mode only) ─────────────────────────

const MOCK_PLAN = [
  { activityId: 'build_rhythm', week: 1, owner: 'maya', addresses: 'burnout' },
  { activityId: 'subteam_leads', week: 1, owner: 'leo', addresses: 'unclear_roles' },
  { activityId: 'blameless_retro', week: 1, owner: 'bea', addresses: 'blame_after_loss' },
  { activityId: 'travel_fund', week: 1, owner: 'tariq', addresses: 'money_worries' },
  { activityId: 'code_buddies', week: 2, owner: 'priya', addresses: ['skills_gap', 'blame_after_loss'] },
  { activityId: 'shoutout_wall', week: 2, owner: 'sam', addresses: 'no_recognition' },
  { activityId: 'vision_workshop', week: 5, owner: 'bea', addresses: 'no_clear_goal' },
  { activityId: 'junkbot_jam', week: 6, owner: 'jun', addresses: 'no_fun' },
];
const MOCK_GOALS = ['8 of 8 members can run the robot code by week 4', 'Weekly attendance of at least 7 members by week 6'];

export const motivationCampus = defineChallenge<C10State>({
  meta: {
    number: 10,
    id: 'c10-motivation-campus',
    title: 'Motivation Campus',
    tagline: 'Help a group that lost its direction',
    task: 'Listen to the members of a robotics club that lost its motivation, find the root causes and build a six-week recovery plan within time and budget limits.',
    theme: 'campus',
  },
  environment: {
    id: 'c10-motivation-campus',
    name: 'Motivation Campus',
    theme: 'campus',
    width: 30,
    height: 20,
    tiles,
    legend: LEGEND,
    zones: [
      { id: 'feedback_corner', label: 'Feedback board', rect: { x: 1, y: 1, w: 8, h: 3 }, kind: 'location' },
      { id: 'goal_corner', label: 'Goal board', rect: { x: 21, y: 1, w: 8, h: 3 }, kind: 'location' },
      { id: 'oak_bench', label: 'Old oak bench', rect: { x: 1, y: 4, w: 8, h: 5 }, kind: 'location' },
      { id: 'activity_tents', label: 'Activity tents', rect: { x: 16, y: 3, w: 9, h: 5 }, kind: 'location' },
      { id: 'fountain_square', label: 'Fountain square', rect: { x: 19, y: 11, w: 9, h: 7 }, kind: 'location' },
      { id: 'stage', label: 'Announcement stage', rect: { x: 10, y: 14, w: 9, h: 4 }, kind: 'location' },
      { id: 'picnic_lawn', label: 'Picnic lawn', rect: { x: 1, y: 13, w: 8, h: 6 }, kind: 'location' },
    ],
    props: [
      { id: 'feedback_board', kind: 'feedback_board', x: 3, y: 1, w: 4, h: 1, blocking: true, objectId: 'feedback_board', label: 'Feedback board' },
      { id: 'goal_board', kind: 'goal_board', x: 23, y: 1, w: 4, h: 1, blocking: true, objectId: 'goal_board', label: 'Goal board' },
      { id: 'discussion_spot_oak', kind: 'bench', x: 4, y: 6, w: 2, h: 1, blocking: true, objectId: 'discussion_spot_oak', label: 'Oak bench' },
      { id: 'discussion_spot_tents', kind: 'activity_tent', x: 19, y: 4, w: 3, h: 2, blocking: true, objectId: 'discussion_spot_tents', label: 'Activity tents', tint: '#f2c14e' },
      { id: 'discussion_spot_fountain', kind: 'fountain', x: 22, y: 13, w: 2, h: 2, blocking: true, objectId: 'discussion_spot_fountain', label: 'Fountain steps', animation: 'water' },
      { id: 'activity_planner', kind: 'planner_kiosk', x: 27, y: 11, w: 1, h: 2, blocking: true, objectId: 'activity_planner', label: 'Planner kiosk', animation: 'screen' },
      { id: 'stage', kind: 'podium', x: 14, y: 15, w: 2, h: 1, blocking: true, objectId: 'stage', label: 'Announcement stage' },
      { id: 'plan_table', kind: 'table', x: 4, y: 15, w: 2, h: 1, blocking: true, objectId: 'plan_table', label: 'Recovery plan (picnic table)' },
      ...npcProps,
      { id: 'oak_tree', kind: 'tree', x: 2, y: 4, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above', label: 'Old oak' },
      { id: 'tree_2', kind: 'tree', x: 10, y: 3, w: 1, h: 1, blocking: true, animation: 'sway', layer: 'above' },
      { id: 'flowerbed', kind: 'flowerbed', x: 7, y: 12, w: 3, h: 1, blocking: true, animation: 'sway' },
      { id: 'lamp_1', kind: 'lamp_post', x: 12, y: 8, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'lamp_2', kind: 'lamp_post', x: 17, y: 11, w: 1, h: 1, blocking: true, animation: 'flicker' },
      { id: 'club_banner', kind: 'banner', x: 17, y: 14, w: 1, h: 1, blocking: true, label: 'Riverside Robotics Club', tint: '#b5523b', animation: 'sway' },
      { id: 'picnic_bench', kind: 'bench', x: 4, y: 17, w: 2, h: 1, blocking: true },
    ],
    spawnPoints: [
      { x: 14, y: 11 },
      { x: 15, y: 11 },
    ],
    ambience: { particles: 'leaves', lighting: 'day' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 10 — MOTIVATION CAMPUS',
    'The fictional Riverside Robotics Club (8 members) lost its regional competition and its motivation. Listen to the',
    'members, find what is really wrong, and build a six-week recovery plan they believe in.',
    '',
    'Members: discussion_spot_oak — maya (captain), leo (mechanical lead), sam (first-year); discussion_spot_tents — priya',
    '(programmer), jun (CAD designer), tariq (junior builder); discussion_spot_fountain — ines (outreach), bea (strategist).',
    '',
    'Objects:',
    '- feedback_board: read() — the 8 documented concerns from the club survey.',
    `- discussion_spot_oak / _tents / _fountain: talk(memberId, topic) — topics: ${C10_TOPICS.join(', ')}. The right topic`,
    '  reveals a member’s deeper root cause; anyone you talk with feels heard.',
    '- goal_board: set(goals) — JSON list of measurable goals; read().',
    `- activity_planner: catalogue(), schedule(activityId, week 1–6, owner memberId), unschedule(activityId), view(). Hard`,
    `  limits: ≤ ${C10_MAX_WEEKLY_HOURS} h in any week, ≤ ${C10_BUDGET} coins in total; multi-week activities fill consecutive weeks.`,
    `  Activities (h/week × weeks, coins): ${C10_ACTIVITY_IDS.map((id) => `${id} ${C10_ACTIVITIES[id].hours}×${C10_ACTIVITIES[id].weeks} ${C10_ACTIVITIES[id].coins}`).join(', ')}.`,
    '- stage: announce(plan) — present the planner’s current plan to the club and see each member react (max 3).',
    '- plan_table: set_field(field, value) / view() — the shared deliverable.',
    '',
    `Concern ids: ${C10_CONCERN_IDS.join(', ')}.`,
    'Deliverable (submit_artifact; your teammate confirms):',
    '- priorities: JSON list of concern ids, most urgent first',
    '- goals: JSON list of measurable goals (a number and a deadline)',
    '- activities: JSON list of {"activityId","week","owner","addresses"} (addresses = concern id(s) it tackles)',
    '- communicationPlan: how and when the plan is shared and followed up (≤ 200 words)',
    '- successMeasures: JSON list of measurable measures (number + timeframe)',
    'Scored on coverage of the documented concerns and of the root causes you discovered, the time and coin limits, every',
    'activity mapped to a concern it really addresses, measurable goals and measures, member morale, and whether the',
    'conversations changed your plan. Nobody should own more than two activities.',
  ].join('\n'),
  createInitialState: () => ({
    seq: 0,
    feedbackReadBy: [],
    members: Object.fromEntries(
      C10_MEMBER_IDS.map((m): [C10Member, C10State['members'][C10Member]] => [m, { state: 'disengaged', heardBy: [], revealedSeq: null, revealedBy: null }]),
    ) as C10State['members'],
    goals: [],
    goalsSetBy: [],
    plan: [],
    planChanges: [],
    announcements: [],
  }),
  npcs: C10_MEMBER_IDS.map((m) => ({ id: m, name: C10_MEMBERS[m].name, initialState: 'disengaged' })),
  objects: [
    feedbackBoard,
    spotObject('discussion_spot_oak', 'Old oak bench'),
    spotObject('discussion_spot_tents', 'Activity tents'),
    spotObject('discussion_spot_fountain', 'Fountain steps'),
    goalBoard,
    activityPlanner,
    stage,
    planTable,
  ],
  artifact: {
    draftObjectId: 'plan_table',
    fields: [
      { name: 'priorities', type: 'json', required: true, description: 'JSON list of concern ids, most urgent first' },
      { name: 'goals', type: 'json', required: true, description: 'JSON list of measurable goals' },
      { name: 'activities', type: 'json', required: true, description: 'JSON list of {"activityId","week","owner","addresses"}' },
      { name: 'communicationPlan', type: 'string', required: true, description: 'How and when the plan is shared and followed up (≤ 200 words)' },
      { name: 'successMeasures', type: 'json', required: true, description: 'JSON list of measurable success measures (number + timeframe)' },
    ],
    schema: C10Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s) => {
    const heard = C10_MEMBER_IDS.filter((m) => s.members[m].state !== 'disengaged').length;
    const hopeful = C10_MEMBER_IDS.filter((m) => s.members[m].state === 'hopeful').length;
    const stats = planStats(s.plan);
    return `Members heard ${heard}/8 (hopeful ${hopeful}). Planner: ${s.plan.length} activities, ${stats.coins}/${C10_BUDGET} coins, busiest week ${stats.maxWeekly} h. Goals on the board: ${s.goals.length}.`;
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const heard = C10_MEMBER_IDS.filter((m) => s.members[m].state !== 'disengaged').length;
    const revealed = C10_MEMBER_IDS.filter((m) => s.members[m].revealedSeq !== null).length;
    const hopeful = C10_MEMBER_IDS.filter((m) => s.members[m].state === 'hopeful').length;
    if (s.feedbackReadBy.length) milestones.push('Feedback reviewed');
    if (heard >= 4) milestones.push('Half the club heard');
    if (heard === 8) milestones.push('Every member heard');
    if (revealed >= 4) milestones.push('Root causes uncovered');
    if (s.plan.length >= 4) milestones.push('Plan taking shape');
    if (s.announcements.length) milestones.push('Plan announced');
    if (hopeful >= 6) milestones.push('Most members hopeful');
    const fields = ['priorities', 'goals', 'activities', 'communicationPlan', 'successMeasures'].filter((f) => draft[f] !== undefined).length;
    if (fields === 5) milestones.push('Recovery plan drafted');
    const progress = Math.min(1, (s.feedbackReadBy.length ? 0.05 : 0) + (heard / 8) * 0.2 + (revealed / 8) * 0.15 + Math.min(1, s.plan.length / 7) * 0.2 + (hopeful / 8) * 0.15 + (fields / 5) * 0.25);
    return { progress, milestones };
  },
  validate: (s, artifact, ctx) => {
    const a = (artifact ?? {}) as Record<string, unknown>;
    const parsed = parseActivities(a.activities);
    const entries = parsed.map((p) => p.entry).filter((e): e is C10PlanEntry => e !== null);
    const stats = planStats(entries);
    const goals = parseJsonArray(a.goals).map(textOf);
    const measures = parseJsonArray(a.successMeasures).map(textOf);
    const priorities = parseJsonArray(a.priorities).map(textOf);
    const comm = typeof a.communicationPlan === 'string' ? a.communicationPlan : '';
    const discovered = new Set(C10_MEMBER_IDS.filter((m) => s.members[m].revealedSeq !== null).map((m) => C10_MEMBERS[m].root));
    const goalsOk = goals.length >= 2 && goals.every(isMeasurableGoal);
    const morale = Object.fromEntries(
      C10_MEMBER_IDS.map((m) => {
        const st = s.members[m];
        const heard = st.heardBy.length > 0;
        const value = memberMorale(m, stats, { heard, revealed: st.revealedSeq !== null, goalsMeasurable: goalsOk });
        return [m, { value, hopeful: heard && value >= 80 }];
      }),
    ) as Record<C10Member, { value: number; hopeful: boolean }>;
    const hopeful = C10_MEMBER_IDS.filter((m) => morale[m].hopeful).length;
    const owners = Object.values(stats.owners);
    const talkers = new Set(C10_MEMBER_IDS.flatMap((m) => s.members[m].heardBy));
    const reveals = C10_MEMBER_IDS.filter((m) => s.members[m].revealedSeq !== null).map((m) => ({ root: C10_MEMBERS[m].root, seq: s.members[m].revealedSeq! }));
    const changedAfterTalks = s.planChanges.some((ch) => ch.kind === 'schedule' && C10_ACTIVITIES[ch.activityId].roots.some((r) => reveals.some((rv) => rv.root === r && rv.seq < ch.seq)));
    const weakAnnouncement = s.announcements.find((x) => x.hopeful < 8);
    const revisedAfterAnnouncement = !weakAnnouncement || s.planChanges.some((ch) => ch.seq > weakAnnouncement.seq);
    const hasPlan = entries.length > 0;
    const topThree = priorities.slice(0, 3);
    const problems = parsed.filter((p) => p.problem).map((p) => p.problem!);
    const checks = [
      check('concerns_all', `All 8 documented concerns addressed (${stats.concerns.size}/8)`, 'taskCompletion', stats.concerns.size === 8, 3),
      check('concerns_most', 'At least 6 documented concerns addressed', 'taskCompletion', stats.concerns.size >= 6, 1),
      check(
        'discovered_roots_addressed',
        `Root causes discovered (${discovered.size}/7) and every discovered one addressed`,
        'taskCompletion',
        discovered.size >= 4 && [...discovered].every((r) => stats.roots.has(r)),
        2,
        [...discovered].filter((r) => !stats.roots.has(r)).join(', ') || undefined,
      ),
      check('weekly_time', `≤ ${C10_MAX_WEEKLY_HOURS} h in every week (busiest ${stats.maxWeekly} h)`, 'taskCompletion', hasPlan && stats.maxWeekly <= C10_MAX_WEEKLY_HOURS, 2),
      check('budget', `≤ ${C10_BUDGET} coins (${stats.coins})`, 'taskCompletion', hasPlan && stats.coins <= C10_BUDGET, 2),
      check('activities_mapped', 'Every activity is valid and mapped to a concern it addresses', 'taskCompletion', parsed.length >= 3 && parsed.every((p) => p.entry && p.mapped), 2, problems.join('; ') || undefined),
      check('measures_measurable', 'At least 3 success measures, each with a number and a timeframe', 'taskCompletion', measures.length >= 3 && measures.every(isMeasurableMeasure), 1),
      check('announced', 'The plan was announced to the club', 'taskCompletion', s.announcements.length > 0, 1),
      check('morale', `Members hopeful under the final plan (${hopeful}/8)`, 'solutionQuality', hopeful >= 6, 3),
      check('all_roots', `Plan addresses the real root causes (${stats.roots.size}/7)`, 'solutionQuality', stats.roots.size >= 6, 2),
      check('no_crunch', `No week above ${C10_CRUNCH_HOURS} h (the plan itself must not recreate the crunch)`, 'solutionQuality', hasPlan && stats.maxWeekly <= C10_CRUNCH_HOURS, 1),
      check('owners_balanced', 'Ownership spread over ≥ 4 members, nobody owns more than 2', 'solutionQuality', owners.length >= 4 && owners.every((n) => n <= 2), 1),
      check('priorities_grounded', 'Top priorities match the most-raised concerns', 'solutionQuality', topThree.filter((p) => (C10_TOP_CONCERNS as readonly string[]).includes(p)).length >= 2, 1),
      check('goals_measurable', 'At least two goals, all measurable', 'solutionQuality', goalsOk, 1),
      check('communication_plan', 'Communication plan of 25–200 words', 'solutionQuality', wordCount(comm) >= 25 && wordCount(comm) <= 200, 1),
      check('both_listened', 'Both teammates talked with members', 'collaboration', ctx.members.every((m) => talkers.has(m)), 1),
      check('shared_goals', 'Goals shared on the goal board', 'collaboration', s.goals.length > 0, 1),
      check('within_budget', `Coins used: ${stats.coins}/${C10_BUDGET}`, 'resourceEfficiency', hasPlan && stats.coins <= C10_BUDGET, 1),
      check('plan_after_talks', 'Activities were scheduled for root causes after conversations revealed them', 'adaptability', changedAfterTalks, 2),
      check('revised_after_announcement', 'The plan changed after members reacted coolly to an announcement', 'adaptability', revisedAfterAnnouncement, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    scores.resourceEfficiency = hasPlan && stats.coins <= C10_BUDGET ? Math.round(0.5 * efficiencyScore(used, ctx.actionLimit * 2) + 0.5 * efficiencyScore(stats.coins, C10_BUDGET, 50)) : 20;
    return {
      checks,
      scores,
      metrics: {
        concernsCovered: stats.concerns.size,
        rootCausesAddressed: stats.roots.size,
        rootCausesDiscovered: discovered.size,
        hopefulMembers: hopeful,
        coins: stats.coins,
        busiestWeekHours: stats.maxWeekly,
        activities: entries.length,
        announcements: s.announcements.length,
      },
      summary: artifact
        ? `Plan covers ${stats.concerns.size}/8 concerns and ${stats.roots.size}/7 root causes for ${stats.coins} coins (busiest week ${stats.maxWeekly} h); ${hopeful}/8 members would be hopeful.`
        : `No recovery plan was submitted; ${C10_MEMBER_IDS.filter((m) => s.members[m].state !== 'disengaged').length}/8 members were heard.`,
    };
  },
  rubric: rubric('c10-v1', {
    solutionQuality: {
      deterministicWeight: 0.5,
      subjective: [
        'The plan shows empathy: it reflects what members actually said, without blaming anyone for the loss',
        'The plan is practical for a student club: realistic owners, timing and follow-up',
        'The communication plan explains how members are kept involved, not just informed',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId);
    if (!ctx.isLeader) {
      const script = [
        () => mock.interact('discussion_spot_tents', 'talk', { memberId: 'priya', topic: 'learning' }, 'The survey hints that only one person knows the code.'),
        () => mock.interact('discussion_spot_tents', 'talk', { memberId: 'tariq', topic: 'money' }, 'Someone may be skipping trips because of cost.'),
        () => mock.interact('discussion_spot_fountain', 'talk', { memberId: 'ines', topic: 'recognition' }, 'Find out whose work goes unnoticed.'),
        () => mock.interact('discussion_spot_oak', 'talk', { memberId: 'sam', topic: 'learning' }, 'Hear from the newest member.'),
        () => mock.interact('activity_planner', 'schedule', { activityId: 'travel_fund', week: 1, owner: 'tariq' }, 'Remove the money barrier first.'),
        () => mock.interact('activity_planner', 'schedule', { activityId: 'shoutout_wall', week: 2, owner: 'sam' }, 'Make invisible work visible.'),
        () => mock.team('Code sirf Priya ko pata hai; Tariq aur baaki log paison ki wajah se trips skip karte hain; Ines ko lagta hai koi notice hi nahi karta.', 'Share root causes.'),
      ];
      return ctx.step < script.length ? script[ctx.step]!() : mock.wait('Waiting for the plan draft.');
    }
    const script = [
      () => mock.responsibilities(ctx.agentId, ['Talk to the oak bench group', 'Draft the plan'], ctx.teammateId, ['Talk to the tents and fountain groups', 'Schedule activities'], 'Split the listening.'),
      () => mock.interact('feedback_board', 'read', {}, 'Start from the documented concerns.'),
      () => mock.interact('discussion_spot_oak', 'talk', { memberId: 'maya', topic: 'workload' }, 'Burnout is the most-raised concern.'),
      () => mock.interact('discussion_spot_oak', 'talk', { memberId: 'leo', topic: 'roles' }, 'Understand why decisions stall.'),
      () => mock.interact('activity_planner', 'schedule', { activityId: 'build_rhythm', week: 1, owner: 'maya' }, 'Stop the crunch Maya described.'),
      () => mock.interact('activity_planner', 'schedule', { activityId: 'code_buddies', week: 2, owner: 'priya' }, 'Nobody else can work on the code.'),
      () => mock.interact('goal_board', 'set', { goals: JSON.stringify(MOCK_GOALS) }, 'Give the club measurable goals.'),
      () => mock.interact('stage', 'announce', { plan: 'A calmer weekly rhythm, everyone learns the code, a travel fund and shout-outs for all kinds of work.' }, 'Check how members react.'),
    ];
    if (ctx.step < script.length) return script[ctx.step]!();
    // Seeded variance: some teams swap the junk-bot jam for a pizza party (covers the concern, not the root cause).
    const plan = ctx.rng.chance(0.3) ? MOCK_PLAN.map((p) => (p.activityId === 'junkbot_jam' ? { ...p, activityId: 'pizza_party' } : p)) : MOCK_PLAN;
    return mock.submit(
      {
        priorities: JSON.stringify(['burnout', 'blame_after_loss', 'skills_gap', 'no_clear_goal', 'unclear_roles', 'no_fun', 'no_recognition', 'money_worries']),
        goals: JSON.stringify(MOCK_GOALS),
        activities: JSON.stringify(plan),
        communicationPlan:
          'We announce the plan at the next meeting, pin it on the goal board and post a short update in the group chat every Friday. Each activity owner reports progress in a five-minute check-in, and in week 6 we run the survey again and adjust together.',
        successMeasures: JSON.stringify([
          'Attendance of at least 7 of 8 members each week by week 6',
          '8/8 members pass the code buddy checkout by week 4',
          'No build session ends after 20:00 in weeks 1–6',
          'Average morale of 4 out of 5 or higher in the week 6 survey',
        ]),
      },
      'The plan covers every concern and the root causes we heard.',
    );
  },
});

