import { z } from 'zod';
import { MapBuilder } from '@pixel/sim-core';
import { defineChallenge, type ObjectDef } from '../types';
import { check, efficiencyScore, mock, parseJsonArray, rubric, scoresFromChecks, wordCount } from '../helpers';
import { LEGEND } from '../tiles';
import {
  BLOCKERS,
  BLOCKER_IDS,
  CONTRACTOR,
  DEADLINE_DAY,
  HORIZON_DAYS,
  INITIAL_ASSIGNMENTS,
  MEMBER_IDS,
  SKILLS,
  TASKS,
  TASK_IDS,
  TEAM,
  WORKER_IDS,
  type ApproachDef,
  type BlockerId,
  type Skill,
  type TaskDef,
  type TaskId,
  type WorkerId,
} from './c12-crisis-command.data';

/**
 * Challenge 12 — Crisis Command Centre. The (fictional) Millbrook flood-alert app must launch by the end of day 10.
 * A deterministic day-by-day scheduler (board order, dependencies finished on an earlier day, skills, daily hours,
 * contractor from day 2, blocker resolutions that add hours or delay starts) forecasts the launch. The inherited plan
 * launches on day 15 even with the best blocker resolutions; recovery plans reach day 10 without a contractor (cut every
 * optional task, rebalance QA and push work) or day 9 with a mobile contractor while keeping optional features.
 * Validation re-simulates the submitted plan with the contractor and blocker resolutions actually performed.
 */

const DRAFT_ID = 'launch_plan';
const TASK_BY_ID = Object.fromEntries(TASKS.map((t) => [t.id, t])) as Record<TaskId, TaskDef>;
const MUST_HAVES = TASKS.filter((t) => !t.optional);
const OPTIONAL = TASKS.filter((t) => t.optional);

// ───────────────────────── Scheduler ─────────────────────────

export interface C12Plan {
  cut: readonly TaskId[];
  assign: Partial<Record<TaskId, WorkerId>>;
  contractor: Skill | null;
  /** Approach id per blocker (only valid approaches unblock). */
  resolutions: Partial<Record<BlockerId, string>>;
}

export interface C12Forecast {
  /** Day every must-have is finished, or null when some must-have never finishes within the horizon. */
  launchDay: number | null;
  done: Partial<Record<TaskId, number>>;
  start: Partial<Record<TaskId, number>>;
  /** Reason for every kept task that never finishes. */
  stuck: Partial<Record<TaskId, string>>;
  /** Assigned hours (kept tasks, including blocker extras) and capacity up to the deadline. */
  load: Record<WorkerId, { hours: number; capacity: number }>;
}

function approachOf(blocker: BlockerId, id: string | null | undefined): ApproachDef | undefined {
  return id ? BLOCKERS[blocker].approaches.find((a) => a.id === id) : undefined;
}

function skillsOf(w: WorkerId, contractor: Skill | null): readonly Skill[] {
  if (w === 'contractor') return contractor ? [contractor] : [];
  return TEAM[w].skills;
}

function hoursOn(w: WorkerId, day: number, contractor: Skill | null): number {
  if (w === 'contractor') return contractor && day >= CONTRACTOR.startDay ? CONTRACTOR.hoursPerDay : 0;
  return TEAM[w].hoursPerDay;
}

function taskEffort(t: TaskDef, resolutions: C12Plan['resolutions']): { hours: number; earliest: number; blocked: boolean } {
  if (!t.blocker) return { hours: t.hours, earliest: 1, blocked: false };
  const a = approachOf(t.blocker, resolutions[t.blocker]);
  if (!a || !a.valid) return { hours: t.hours, earliest: 1, blocked: true };
  return { hours: t.hours + a.extraHours, earliest: a.earliestDay, blocked: false };
}

/** Deterministic day-by-day schedule. */
export function forecastC12(plan: C12Plan): C12Forecast {
  const kept = TASKS.filter((t) => !plan.cut.includes(t.id));
  const remaining: Partial<Record<TaskId, number>> = {};
  const effort = Object.fromEntries(kept.map((t) => [t.id, taskEffort(t, plan.resolutions)])) as Partial<Record<TaskId, ReturnType<typeof taskEffort>>>;
  for (const t of kept) remaining[t.id] = effort[t.id]!.hours;
  const qualified = (t: TaskDef) => {
    const w = plan.assign[t.id];
    return !!w && skillsOf(w, plan.contractor).includes(t.skill);
  };
  const done: Partial<Record<TaskId, number>> = {};
  const start: Partial<Record<TaskId, number>> = {};
  const current: Partial<Record<WorkerId, TaskId>> = {};
  for (let day = 1; day <= HORIZON_DAYS; day++) {
    for (const w of WORKER_IDS) {
      let cap = hoursOn(w, day, plan.contractor);
      while (cap > 0) {
        let task = current[w];
        if (!task)
          task = kept.find(
            (t) =>
              plan.assign[t.id] === w &&
              done[t.id] === undefined &&
              qualified(t) &&
              !effort[t.id]!.blocked &&
              effort[t.id]!.earliest <= day &&
              t.deps.every((d) => done[d] !== undefined && done[d]! < day),
          )?.id;
        if (!task) break;
        if (start[task] === undefined) start[task] = day;
        const work = Math.min(cap, remaining[task]!);
        remaining[task] = remaining[task]! - work;
        cap -= work;
        if (remaining[task]! <= 0) {
          done[task] = day;
          current[w] = undefined;
        } else current[w] = task;
      }
    }
  }
  const stuck: Partial<Record<TaskId, string>> = {};
  for (const t of kept) {
    if (done[t.id] !== undefined) continue;
    const w = plan.assign[t.id];
    if (!w) stuck[t.id] = 'nobody is assigned';
    else if (w === 'contractor' && !plan.contractor) stuck[t.id] = 'assigned to a contractor who was never hired';
    else if (!qualified(t)) stuck[t.id] = `${w} lacks the ${t.skill} skill`;
    else if (effort[t.id]!.blocked) stuck[t.id] = `blocked by ${t.blocker}`;
    else {
      const dep = t.deps.find((d) => done[d] === undefined);
      stuck[t.id] = dep ? `waits for ${dep}${plan.cut.includes(dep) ? ' (cut)' : ''}` : `not finished by day ${HORIZON_DAYS}`;
    }
  }
  const load = Object.fromEntries(
    WORKER_IDS.map((w) => {
      let capacity = 0;
      for (let d = 1; d <= DEADLINE_DAY; d++) capacity += hoursOn(w, d, plan.contractor);
      const hours = kept.filter((t) => plan.assign[t.id] === w).reduce((a, t) => a + effort[t.id]!.hours, 0);
      return [w, { hours, capacity }];
    }),
  ) as Record<WorkerId, { hours: number; capacity: number }>;
  const mustKept = MUST_HAVES.every((t) => !plan.cut.includes(t.id));
  const launchDay = mustKept && MUST_HAVES.every((t) => done[t.id] !== undefined) ? Math.max(...MUST_HAVES.map((t) => done[t.id]!)) : null;
  return { launchDay, done, start, stuck, load };
}

function criticalChain(f: C12Forecast, plan: C12Plan): string {
  const finished = MUST_HAVES.filter((t) => f.done[t.id] !== undefined);
  if (!finished.length) return '';
  let cur: TaskDef | undefined = finished.reduce((a, t) => (f.done[t.id]! > f.done[a.id]! ? t : a));
  const chain: string[] = [];
  while (cur) {
    chain.unshift(`${cur.id} (${plan.assign[cur.id]}, day ${f.done[cur.id]})`);
    const prev: TaskId | undefined = cur.deps
      .filter((d) => f.done[d] !== undefined)
      .reduce<TaskId | undefined>((a, d) => (a === undefined || f.done[d]! > f.done[a]! ? d : a), undefined);
    cur = prev ? TASK_BY_ID[prev] : undefined;
  }
  return chain.join(' → ');
}

function waits(f: C12Forecast, plan: C12Plan): string[] {
  const out: string[] = [];
  for (const t of MUST_HAVES) {
    const s = f.start[t.id];
    if (s === undefined) continue;
    const eff = taskEffort(t, plan.resolutions);
    const depsDone = t.deps.length ? Math.max(...t.deps.map((d) => f.done[d] ?? 0)) + 1 : 1;
    const ready = Math.max(depsDone, eff.earliest);
    if (s > ready) out.push(`${t.id} was ready on day ${ready} but ${plan.assign[t.id]} only started it on day ${s}`);
  }
  return out.slice(0, 4);
}

function forecastReport(f: C12Forecast, plan: C12Plan, n: number): string {
  const verdict =
    f.launchDay === null
      ? 'NEVER — some must-have tasks cannot finish'
      : f.launchDay <= DEADLINE_DAY
        ? `day ${f.launchDay} — ON TIME (${DEADLINE_DAY - f.launchDay} day(s) of slack)`
        : `day ${f.launchDay} — LATE by ${f.launchDay - DEADLINE_DAY} day(s)`;
  const line = (ts: readonly TaskDef[]) =>
    ts
      .filter((t) => !plan.cut.includes(t.id))
      .map((t) => (f.done[t.id] !== undefined ? `${t.id} d${f.done[t.id]}` : `${t.id} ✗`))
      .join(' · ');
  const cut = plan.cut.length ? ` · cut: ${plan.cut.join(', ')}` : '';
  const stuck = Object.entries(f.stuck).map(([id, why]) => `${id}: ${why}`);
  const load = WORKER_IDS.filter((w) => w !== 'contractor' || plan.contractor)
    .map((w) => `${w} ${f.load[w].hours}/${f.load[w].capacity}h${f.load[w].hours > f.load[w].capacity ? ' (OVER)' : ''}`)
    .join(' · ');
  const chain = criticalChain(f, plan);
  const w = waits(f, plan);
  return [
    `Forecast #${n} for the current board plan: launch ${verdict} (deadline: end of day ${DEADLINE_DAY}).`,
    `Must-haves: ${line(MUST_HAVES)}`,
    `Optional: ${line(OPTIONAL) || 'none kept'}${cut}`,
    stuck.length ? `Never finishes: ${stuck.join('; ')}` : '',
    chain ? `Critical chain: ${chain}` : '',
    w.length ? `Waiting: ${w.join('; ')}` : '',
    `Load to day ${DEADLINE_DAY} (assigned/capacity): ${load}`,
  ]
    .filter(Boolean)
    .join('\n');
}

// ───────────────────────── State ─────────────────────────

interface BlockerState {
  approach: string | null;
  by: string | null;
  failed: string[];
}

export interface C12State {
  seq: number;
  assign: Partial<Record<TaskId, WorkerId>>;
  cut: TaskId[];
  contractor: Skill | null;
  hiredBy: string | null;
  blockers: Record<BlockerId, BlockerState>;
  simulations: Array<{ launchDay: number | null; by: string; seq: number }>;
  /** Plan changes (assign, cut, restore, hire, resolve) in order. */
  changes: Array<{ by: string; what: string; seq: number }>;
  viewedBy: string[];
  /** NPC state machines: idle | assigned | overloaded | blocked (contractor: not_hired → onboarding → …). */
  mood: Record<WorkerId, string>;
}

export function planFromState(s: C12State): C12Plan {
  const resolutions: C12Plan['resolutions'] = {};
  for (const b of BLOCKER_IDS) if (s.blockers[b].approach) resolutions[b] = s.blockers[b].approach!;
  return { cut: [...s.cut], assign: { ...s.assign }, contractor: s.contractor, resolutions };
}

function moodOf(s: C12State, w: WorkerId): string {
  if (w === 'contractor' && !s.contractor) return 'not_hired';
  const plan = planFromState(s);
  const tasks = TASKS.filter((t) => s.assign[t.id] === w && !s.cut.includes(t.id));
  if (!tasks.length) return w === 'contractor' ? 'onboarding' : 'idle';
  if (tasks.some((t) => taskEffort(t, plan.resolutions).blocked)) return 'blocked';
  const hours = tasks.reduce((a, t) => a + taskEffort(t, plan.resolutions).hours, 0);
  let capacity = 0;
  for (let d = 1; d <= DEADLINE_DAY; d++) capacity += hoursOn(w, d, s.contractor);
  return hours > capacity ? 'overloaded' : 'assigned';
}

function moodLine(s: C12State, w: WorkerId, mood: string): string {
  const who = w === 'contractor' ? 'Contractor' : TEAM[w].name.split(' ')[0]!;
  const blockedTask = TASKS.find((t) => s.assign[t.id] === w && !s.cut.includes(t.id) && t.blocker && !approachOf(t.blocker, s.blockers[t.blocker].approach)?.valid);
  // Team members speak casual Hinglish (speech bubbles); task ids and day numbers stay exact.
  switch (mood) {
    case 'idle':
      return `${who}: Mere paas free hours hain — kuch useful kaam de do.`;
    case 'blocked':
      return `${who}: Jab tak blocker solve nahi hota, ${blockedTask?.id ?? 'mera task'} shuru hi nahi ho sakta.`;
    case 'overloaded':
      return `${who}: Itna kaam day ${DEADLINE_DAY} tak mujhse khatam nahi hoga.`;
    case 'onboarding':
      return `${who}: Day ${CONTRACTOR.startDay} se ready hoon — mera pehla task kya hai?`;
    default:
      return `${who}: Meri list doable lag rahi hai.`;
  }
}

/** Recompute every NPC mood; return transitions for the ones that changed. */
function refreshMoods(s: C12State): Array<{ npcId: string; state: string; line?: string }> {
  const out: Array<{ npcId: string; state: string; line?: string }> = [];
  for (const w of WORKER_IDS) {
    const m = moodOf(s, w);
    if (m !== s.mood[w]) {
      s.mood[w] = m;
      out.push({ npcId: w, state: m, line: moodLine(s, w, m) });
    }
  }
  return out;
}

function initialC12State(): C12State {
  const s: C12State = {
    seq: 0,
    assign: { ...INITIAL_ASSIGNMENTS },
    cut: [],
    contractor: null,
    hiredBy: null,
    blockers: Object.fromEntries(BLOCKER_IDS.map((b) => [b, { approach: null, by: null, failed: [] }])) as unknown as Record<BlockerId, BlockerState>,
    simulations: [],
    changes: [],
    viewedBy: [],
    mood: Object.fromEntries(WORKER_IDS.map((w) => [w, ''])) as Record<WorkerId, string>,
  };
  for (const w of WORKER_IDS) s.mood[w] = moodOf(s, w);
  return s;
}

function recordChange(s: C12State, by: string, what: string): void {
  s.seq++;
  s.changes.push({ by, what, seq: s.seq });
}

function planJson(s: C12State): string {
  const assignments = TASKS.filter((t) => !s.cut.includes(t.id) && s.assign[t.id]).map((t) => ({ taskId: t.id, memberId: s.assign[t.id] }));
  const resolutions = BLOCKER_IDS.filter((b) => s.blockers[b].approach).map((b) => ({ blockerId: b, approach: s.blockers[b].approach }));
  return [`cutTasks=${JSON.stringify(s.cut)}`, `assignments=${JSON.stringify(assignments)}`, `blockerResolutions=${JSON.stringify(resolutions)}`].join('\n');
}

// ───────────────────────── Objects ─────────────────────────

const statusBoard: ObjectDef<C12State> = {
  id: 'status_board',
  name: 'Status board',
  description: 'Big screen with every task, the team, the blockers and the current plan.',
  publicState: (s) => ({
    contractor: s.contractor ?? 'not hired',
    blockersResolved: BLOCKER_IDS.filter((b) => s.blockers[b].approach).length,
    tasksCut: s.cut.length,
  }),
  actions: [
    {
      name: 'view',
      description: 'Read the full status: tasks in board order, team, blockers and the current plan as JSON',
      args: [],
      execute: (ctx) => {
        const s = ctx.state;
        if (!s.viewedBy.includes(ctx.agentId)) s.viewedBy.push(ctx.agentId);
        const team = MEMBER_IDS.map((m) => `${m} (${TEAM[m].skills.join(', ')}; ${TEAM[m].hoursPerDay} h/day)`).join(' · ');
        const tasks = TASKS.map((t, i) => {
          const flags = [t.optional ? 'optional' : 'MUST', s.cut.includes(t.id) ? 'CUT' : '', t.blocker ? `blocker: ${t.blocker}${s.blockers[t.blocker].approach ? ' (resolved)' : ''}` : '']
            .filter(Boolean)
            .join(', ');
          return `${i + 1}. ${t.id} — ${t.title} · ${t.skill} · ${t.hours}h · needs ${t.deps.join(', ') || '—'} · ${s.assign[t.id] ?? 'unassigned'} [${flags}]`;
        });
        const blockers = BLOCKER_IDS.map((b) => `${b} (${BLOCKERS[b].task}): ${s.blockers[b].approach ? `resolved via ${s.blockers[b].approach}` : 'UNRESOLVED'}`);
        const text = [
          `Launch deadline: end of day ${DEADLINE_DAY}. Budget: one contractor (${s.contractor ? `hired: ${s.contractor}` : 'not hired'}).`,
          `Team: ${team}. Contractor: 8 h/day from day ${CONTRACTOR.startDay}.`,
          'Tasks in board order (id — title · skill · hours · dependencies · assignee):',
          ...tasks,
          `Blockers: ${blockers.join(' · ')}`,
          'Current plan as deliverable JSON:',
          planJson(s),
        ].join('\n');
        return { ok: true, result: text, learned: [{ key: 'status.board', text }], summary: 'reviewed the status board', activity: 'reading', durationMs: 4000 };
      },
    },
  ],
};

const dependencyBoard: ObjectDef<C12State> = {
  id: 'dependency_board',
  name: 'Dependency wall',
  description: 'Task dependencies; optional tasks can be cut (and restored) here.',
  publicState: (s) => ({ cut: [...s.cut] }),
  actions: [
    {
      name: 'view',
      description: 'See which tasks depend on which, and which are optional',
      args: [],
      execute: (ctx) => ({
        ok: true,
        result: [
          'Dependencies (a task starts the day after all of these finish):',
          ...TASKS.map((t) => `- ${t.id}${t.optional ? ' (optional)' : ''}${ctx.state.cut.includes(t.id) ? ' [CUT]' : ''} ← ${t.deps.join(', ') || 'nothing'}`),
        ].join('\n'),
        activity: 'reading',
        durationMs: 3000,
      }),
    },
    {
      name: 'cut',
      description: 'Cut an optional task from the launch scope',
      args: [{ name: 'taskId', type: 'enum', options: TASK_IDS, description: 'Optional task id', required: true }],
      execute: (ctx, args) => {
        const t = TASK_BY_ID[args.taskId as TaskId];
        const s = ctx.state;
        if (!t.optional) return { ok: false, result: `${t.id} is a must-have for launch and cannot be cut.` };
        if (s.cut.includes(t.id)) return { ok: false, result: `${t.id} is already cut.` };
        s.cut.push(t.id);
        recordChange(s, ctx.agentId, `cut ${t.id}`);
        return {
          ok: true,
          result: `${t.id} (${t.title}) is cut from the launch scope; ${s.assign[t.id] ?? 'nobody'} gets ${t.hours} hours back.`,
          summary: `cut ${t.id} from the launch`,
          npc: refreshMoods(s),
          activity: 'working',
          durationMs: 3000,
        };
      },
    },
    {
      name: 'restore',
      description: 'Bring a cut task back into scope',
      args: [{ name: 'taskId', type: 'enum', options: TASK_IDS, description: 'Cut task id', required: true }],
      execute: (ctx, args) => {
        const id = args.taskId as TaskId;
        const s = ctx.state;
        if (!s.cut.includes(id)) return { ok: false, result: `${id} is not cut.` };
        s.cut = s.cut.filter((c) => c !== id);
        recordChange(s, ctx.agentId, `restore ${id}`);
        return { ok: true, result: `${id} is back in scope (assigned to ${s.assign[id] ?? 'nobody'}).`, summary: `restored ${id}`, npc: refreshMoods(s), activity: 'working', durationMs: 3000 };
      },
    },
  ],
};

const resourceAllocator: ObjectDef<C12State> = {
  id: 'resource_allocator',
  name: 'Resource panel',
  description: 'Assign tasks to people and hire the one contractor the budget allows.',
  publicState: (s) => ({ contractor: s.contractor ?? 'not hired', assignments: TASKS.filter((t) => !s.cut.includes(t.id)).map((t) => `${t.id}:${s.assign[t.id] ?? '-'}`) }),
  actions: [
    {
      name: 'assign',
      description: 'Give a task to a team member (or the hired contractor); replaces the current assignee',
      args: [
        { name: 'memberId', type: 'enum', options: WORKER_IDS, description: 'ana | ben | cleo | dev | eli | contractor', required: true },
        { name: 'taskId', type: 'enum', options: TASK_IDS, description: 'Task id', required: true },
      ],
      execute: (ctx, args) => {
        const w = args.memberId as WorkerId;
        const t = TASK_BY_ID[args.taskId as TaskId];
        const s = ctx.state;
        if (w === 'contractor' && !s.contractor) return { ok: false, result: 'No contractor is hired yet — use hire_contractor(skill) first.' };
        if (!skillsOf(w, s.contractor).includes(t.skill))
          return { ok: false, result: `${w} cannot take ${t.id}: it needs the ${t.skill} skill (${w} has ${skillsOf(w, s.contractor).join(', ')}).` };
        if (s.cut.includes(t.id)) return { ok: false, result: `${t.id} is cut — restore it on the dependency wall first.` };
        const prev = s.assign[t.id];
        if (prev === w) return { ok: false, result: `${t.id} is already assigned to ${w}.` };
        s.assign[t.id] = w;
        recordChange(s, ctx.agentId, `assign ${t.id} to ${w}`);
        return {
          ok: true,
          result: `${t.id} moved from ${prev ?? 'nobody'} to ${w}. ${w} now holds ${TASKS.filter((x) => s.assign[x.id] === w && !s.cut.includes(x.id))
            .map((x) => x.id)
            .join(', ')}.`,
          summary: `assigned ${t.id} to ${w}`,
          npc: refreshMoods(s),
          activity: 'working',
          durationMs: 3000,
        };
      },
    },
    {
      name: 'hire_contractor',
      description: 'Hire the one contractor the budget allows (8 h/day from day 2, one skill)',
      args: [{ name: 'skill', type: 'enum', options: SKILLS, description: 'backend | mobile | design | data | qa', required: true }],
      maxUses: 1,
      resource: 'budget',
      execute: (ctx, args) => {
        const s = ctx.state;
        s.contractor = args.skill as Skill;
        s.hiredBy = ctx.agentId;
        recordChange(s, ctx.agentId, `hire ${args.skill} contractor`);
        return {
          ok: true,
          result: `A ${args.skill} contractor is hired: 8 h/day from day ${CONTRACTOR.startDay}. Assign tasks with assign("contractor", taskId). The budget is now spent.`,
          summary: `hired a ${args.skill} contractor`,
          npc: refreshMoods(s),
          activity: 'working',
          durationMs: 4000,
        };
      },
    },
  ],
};

function blockerObject(id: BlockerId): ObjectDef<C12State> {
  const b = BLOCKERS[id];
  return {
    id,
    name: `Blocker: ${b.name}`,
    description: `${b.problem}`,
    publicState: (s) => ({ status: s.blockers[id].approach ? `resolved (${s.blockers[id].approach})` : 'unresolved', failedAttempts: s.blockers[id].failed.length }),
    actions: [
      {
        name: 'inspect',
        description: 'Read the problem and the possible approaches',
        args: [],
        execute: (ctx) => ({
          ok: true,
          result: `${b.problem}\nApproaches:\n${b.approaches.map((a) => `- ${a.id}: ${a.label}`).join('\n')}${ctx.state.blockers[id].approach ? `\nCurrently resolved via ${ctx.state.blockers[id].approach}.` : ''}`,
          learned: [{ key: `blocker.${id}`, text: `${b.problem} Approaches: ${b.approaches.map((a) => `${a.id} (${a.label})`).join('; ')}` }],
          activity: 'reading',
          durationMs: 3000,
        }),
      },
      {
        name: 'resolve',
        description: 'Act on one approach (a valid one unblocks the task; switching to another valid approach is allowed)',
        args: [{ name: 'approach', type: 'enum', options: b.approaches.map((a) => a.id), description: b.approaches.map((a) => a.id).join(' | '), required: true }],
        execute: (ctx, args) => {
          const s = ctx.state;
          const a = approachOf(id, args.approach)!;
          const bs = s.blockers[id];
          if (bs.approach === a.id) return { ok: false, result: `${b.name} is already resolved via ${a.id}.` };
          if (!a.valid) {
            bs.failed.push(a.id);
            s.seq++;
            return {
              ok: true,
              result: `${a.outcome}${bs.approach ? ` (The earlier resolution via ${bs.approach} still stands.)` : ''}`,
              summary: `tried "${a.id}" on ${b.name} — rejected`,
              insight: true,
              activity: 'talking',
              durationMs: 4000,
            };
          }
          const previous = bs.approach;
          bs.approach = a.id;
          bs.by = ctx.agentId;
          recordChange(s, ctx.agentId, `resolve ${id} via ${a.id}`);
          return {
            ok: true,
            result: `${a.outcome}${previous ? ` (Replaces the earlier resolution via ${previous}.)` : ''}`,
            summary: `resolved ${b.name} via ${a.id}`,
            npc: refreshMoods(s),
            activity: 'talking',
            durationMs: 5000,
          };
        },
      },
    ],
  };
}

const progressMonitor: ObjectDef<C12State> = {
  id: 'progress_monitor',
  name: 'Progress monitor',
  description: 'Runs the day-by-day forecast of the current board plan (at most 3 runs).',
  publicState: (s) => {
    const last = s.simulations.at(-1);
    return { forecasts: s.simulations.length, lastForecast: last ? (last.launchDay === null ? 'never' : `day ${last.launchDay}`) : null };
  },
  actions: [
    {
      name: 'simulate',
      description: 'Forecast the launch day of the current plan, day by day',
      args: [],
      maxUses: 3,
      resource: 'simulations',
      execute: (ctx) => {
        const s = ctx.state;
        const plan = planFromState(s);
        const f = forecastC12(plan);
        s.seq++;
        s.simulations.push({ launchDay: f.launchDay, by: ctx.agentId, seq: s.seq });
        const late = f.launchDay === null || f.launchDay > DEADLINE_DAY;
        const report = forecastReport(f, plan, s.simulations.length);
        return {
          ok: true,
          result: report,
          summary: `ran forecast #${s.simulations.length}: ${f.launchDay === null ? 'launch never happens' : `launch on day ${f.launchDay}`}`,
          learned: [{ key: `forecast.${s.simulations.length}`, text: report }],
          insight: late,
          activity: 'thinking',
          durationMs: 6000,
        };
      },
    },
  ],
};

const launchPlan: ObjectDef<C12State> = {
  id: DRAFT_ID,
  name: 'Launch plan',
  description: 'The shared recovery plan deliverable (set_field / view).',
  publicState: (s) => ({ forecasts: s.simulations.length }),
  actions: [],
};

// ───────────────────────── Environment ─────────────────────────

const env = (() => {
  const b = new MapBuilder(30, 20, '#');
  b.room(0, 0, 30, 20, 'm', '#'); // metal floor
  b.rect(1, 3, 7, 9, 'r'); // workstation rug
  b.rect(10, 7, 10, 6, 'c'); // briefing carpet
  b.rect(1, 14, 9, 5, ':'); // blocker triage bay
  b.rect(22, 14, 7, 5, '_'); // break corner
  return b.rows();
})();

const npcSpots: Record<WorkerId, [number, number]> = {
  ana: [2, 5],
  ben: [4, 5],
  cleo: [2, 9],
  dev: [4, 9],
  eli: [22, 11],
  contractor: [25, 11],
};

// ───────────────────────── Artifact ─────────────────────────

const C12Artifact = z.object({
  cutTasks: z.array(z.enum(TASK_IDS)),
  assignments: z.array(z.object({ taskId: z.enum(TASK_IDS), memberId: z.enum(WORKER_IDS) })).min(1),
  blockerResolutions: z.array(z.object({ blockerId: z.enum(BLOCKER_IDS), approach: z.string().min(1) })),
  timeline: z.object({
    launchDay: z.coerce.number().int().min(1).max(30),
    milestones: z.array(z.object({ day: z.coerce.number().int().min(0).max(30), milestone: z.string().min(1) })).min(1),
  }),
  risks: z.array(z.object({ risk: z.string().min(1), mitigation: z.string().min(1) })).min(1),
});

interface C12Submitted {
  present: boolean;
  cut: TaskId[];
  assign: Partial<Record<TaskId, WorkerId>>;
  duplicateAssignments: number;
  resolutions: Array<{ blockerId: string; approach: string }>;
  launchDay: number | null;
  milestones: number;
  risks: Array<{ risk: string; mitigation: string }>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

function parseSubmitted(a: Record<string, unknown> | null): C12Submitted {
  const raw = a ?? {};
  const cut = parseJsonArray(raw.cutTasks)
    .map(str)
    .filter((id): id is TaskId => (TASK_IDS as readonly string[]).includes(id));
  const assign: Partial<Record<TaskId, WorkerId>> = {};
  let duplicateAssignments = 0;
  for (const e of parseJsonArray(raw.assignments).filter(isRecord)) {
    const t = str(e.taskId);
    const w = str(e.memberId);
    if (!(TASK_IDS as readonly string[]).includes(t) || !(WORKER_IDS as readonly string[]).includes(w)) continue;
    if (assign[t as TaskId] !== undefined && assign[t as TaskId] !== w) duplicateAssignments++;
    assign[t as TaskId] = w as WorkerId;
  }
  const timeline = typeof raw.timeline === 'string' ? (() => { try { return JSON.parse(raw.timeline as string) as unknown; } catch { return null; } })() : raw.timeline;
  const launch = isRecord(timeline) ? Number(timeline.launchDay) : Number.NaN;
  return {
    present: a !== null,
    cut: [...new Set(cut)],
    assign,
    duplicateAssignments,
    resolutions: parseJsonArray(raw.blockerResolutions)
      .filter(isRecord)
      .map((r) => ({ blockerId: str(r.blockerId), approach: str(r.approach) })),
    launchDay: Number.isFinite(launch) ? launch : null,
    milestones: isRecord(timeline) ? parseJsonArray(timeline.milestones).length : 0,
    risks: parseJsonArray(raw.risks)
      .filter(isRecord)
      .map((r) => ({ risk: str(r.risk), mitigation: str(r.mitigation) })),
  };
}

// ───────────────────────── Mock content (zero-token mode only) ─────────────────────────

function mockArtifact(s: C12State): Record<string, string> {
  const plan = planFromState(s);
  const f = forecastC12(plan);
  const launch = f.launchDay ?? DEADLINE_DAY;
  const milestones = [
    { day: f.done.alert_engine ?? 5, milestone: 'Alert engine ready for push and SMS work' },
    { day: f.done.qa_regression ?? 9, milestone: 'Full QA regression signed off' },
    { day: launch, milestone: 'App live in the store' },
  ];
  return {
    cutTasks: JSON.stringify(s.cut),
    assignments: JSON.stringify(TASKS.filter((t) => !s.cut.includes(t.id) && s.assign[t.id]).map((t) => ({ taskId: t.id, memberId: s.assign[t.id] }))),
    blockerResolutions: JSON.stringify(BLOCKER_IDS.filter((b) => s.blockers[b].approach).map((b) => ({ blockerId: b, approach: s.blockers[b].approach }))),
    timeline: JSON.stringify({ launchDay: launch, milestones }),
    risks: JSON.stringify([
      { risk: 'Little slack on the critical chain to launch', mitigation: 'Daily check of the critical chain and pre-agreed cuts if a task slips' },
      { risk: 'Flood-night traffic overloads the SMS gateway', mitigation: 'Run the load test before release and fall back to push alerts if rate-limited' },
    ]),
  };
}

// ───────────────────────── Module ─────────────────────────

export const crisisCommand = defineChallenge<C12State>({
  meta: {
    number: 12,
    id: 'c12-crisis-command',
    title: 'Crisis Command Centre',
    tagline: 'Rescue a failing project before its deadline',
    task: 'Re-plan a late flood-alert app — cut, reassign, unblock and hire wisely — so every must-have ships by day 10.',
    theme: 'command',
  },
  environment: {
    id: 'c12-crisis-command',
    name: 'Crisis Command Centre',
    theme: 'command',
    width: 30,
    height: 20,
    tiles: env,
    legend: LEGEND,
    zones: [
      { id: 'status_wall', label: 'Status screens', rect: { x: 2, y: 1, w: 24, h: 3 }, kind: 'location' },
      { id: 'workstations', label: 'Team workstations', rect: { x: 1, y: 3, w: 7, h: 9 }, kind: 'location' },
      { id: 'briefing_area', label: 'Briefing table', rect: { x: 10, y: 7, w: 10, h: 6 }, kind: 'location' },
      { id: 'resource_corner', label: 'Resource panel', rect: { x: 24, y: 4, w: 5, h: 5 }, kind: 'location' },
      { id: 'support_desks', label: 'Support and contractor desks', rect: { x: 20, y: 9, w: 8, h: 4 }, kind: 'location' },
      { id: 'triage_bay', label: 'Blocker triage bay', rect: { x: 1, y: 14, w: 9, h: 5 }, kind: 'location' },
      { id: 'break_corner', label: 'Break corner', rect: { x: 22, y: 14, w: 7, h: 5 }, kind: 'location' },
    ],
    props: [
      { id: 'status_board', kind: 'status_board', x: 6, y: 1, w: 6, h: 1, blocking: true, objectId: 'status_board', label: 'Status board', animation: 'screen', tint: '#26c6da' },
      { id: 'progress_monitor', kind: 'screen', x: 14, y: 1, w: 4, h: 1, blocking: true, objectId: 'progress_monitor', label: 'Progress monitor', animation: 'screen', tint: '#26c6da' },
      { id: 'dependency_board', kind: 'dependency_wall', x: 20, y: 1, w: 6, h: 1, blocking: true, objectId: 'dependency_board', label: 'Dependency wall' },
      { id: 'resource_allocator', kind: 'resource_panel', x: 28, y: 5, w: 1, h: 3, blocking: true, objectId: 'resource_allocator', label: 'Resource panel', animation: 'glow', tint: '#ffb300' },
      { id: DRAFT_ID, kind: 'round_table', x: 13, y: 9, w: 4, h: 2, blocking: true, objectId: DRAFT_ID, label: 'Launch plan' },
      { id: 'blocker_data_licence', kind: 'terminal', x: 2, y: 15, w: 1, h: 1, blocking: true, objectId: 'blocker_data_licence', label: 'Blocker: data licence', animation: 'glow', tint: '#ff8f00' },
      { id: 'blocker_sms_sender', kind: 'terminal', x: 5, y: 15, w: 1, h: 1, blocking: true, objectId: 'blocker_sms_sender', label: 'Blocker: SMS sender', animation: 'glow', tint: '#ff8f00' },
      { id: 'blocker_store_account', kind: 'terminal', x: 8, y: 15, w: 1, h: 1, blocking: true, objectId: 'blocker_store_account', label: 'Blocker: store account', animation: 'glow', tint: '#ff8f00' },
      ...WORKER_IDS.map((w) => ({
        id: `npc_${w}`,
        kind: 'npc',
        x: npcSpots[w][0],
        y: npcSpots[w][1],
        w: 1,
        h: 1,
        blocking: true,
        label: w === 'contractor' ? 'Contractor desk' : TEAM[w].name,
        tint: w === 'contractor' ? '#90a4ae' : TEAM[w].tint,
      })),
      { id: 'countdown_clock', kind: 'countdown_clock', x: 2, y: 1, w: 2, h: 1, blocking: true, label: 'Days to launch', animation: 'flicker', tint: '#ffb300' },
      { id: 'desk_row_north', kind: 'desk_computer', x: 2, y: 4, w: 3, h: 1, blocking: true, animation: 'screen' },
      { id: 'desk_row_south', kind: 'desk_computer', x: 2, y: 8, w: 3, h: 1, blocking: true, animation: 'screen' },
      { id: 'support_desk', kind: 'desk_computer', x: 22, y: 10, w: 2, h: 1, blocking: true, label: 'Support desk', animation: 'screen' },
      { id: 'contractor_desk', kind: 'desk', x: 25, y: 10, w: 2, h: 1, blocking: true },
      { id: 'server_rack', kind: 'machine', x: 19, y: 17, w: 2, h: 1, blocking: true, label: 'Alert servers', animation: 'screen', tint: '#37474f' },
      { id: 'coffee_machine', kind: 'coffee_machine', x: 28, y: 15, w: 1, h: 1, blocking: true },
      { id: 'plant', kind: 'tall_plant', x: 28, y: 13, w: 1, h: 1, blocking: true, animation: 'sway' },
      { id: 'window', kind: 'window', x: 27, y: 0, w: 2, h: 1, blocking: true },
    ],
    spawnPoints: [
      { x: 14, y: 15 },
      { x: 15, y: 15 },
    ],
    ambience: { particles: 'none', lighting: 'neon' },
  },
  limits: { actionsPerAgent: 14, teamMessagesPerAgent: 12, simMinutes: 25 },
  brief: [
    'CHALLENGE 12 — CRISIS COMMAND CENTRE',
    "The (fictional) town of Millbrook's flood-alert app must launch by the end of day 10, and the inherited plan is",
    'failing. Take command: 14 tasks (10 must-have, 4 optional), 5 team members, 3 blockers, budget for one contractor.',
    '',
    'Schedule rules (used by progress_monitor.simulate and by the final evaluation):',
    '- A task can start the day after all its dependencies are finished (day 1 is the first working day).',
    '- Each person works their daily hours on their assigned tasks one at a time, in board order (the order on the',
    '  status board), finishing a started task before starting the next.',
    '- Team: ana (backend, data; 8 h/day), ben (mobile; 8), cleo (design, mobile; 6), dev (backend, qa; 8),',
    '  eli (qa, data; 4). A contractor works 8 h/day from day 2 in the one skill you hire.',
    '- A blocked task cannot start until its blocker is resolved; a resolution may add hours or delay the start.',
    'Must-have task ids: river_feed, ui_design, alert_engine, map_screen, push_alerts, sms_alerts, accessibility,',
    'load_test, qa_regression, store_release. Optional: analytics, dark_mode, evac_routes, translations.',
    '',
    'Objects:',
    '- status_board: view() — tasks (skill, hours, dependencies, assignee), blockers and the plan as JSON.',
    '- dependency_board: view(), cut(taskId) (optional tasks only), restore(taskId).',
    '- resource_allocator: assign(memberId, taskId) — memberId ana, ben, cleo, dev, eli or contractor;',
    '  hire_contractor(skill) — backend, mobile, design, data or qa (once).',
    '- blocker_data_licence, blocker_sms_sender, blocker_store_account: inspect(), resolve(approach). Not every',
    '  approach is acceptable — act like a responsible project lead.',
    '- progress_monitor: simulate() — day-by-day forecast of the current board plan (at most 3 runs).',
    '- launch_plan: set_field(field, value), view() — the shared deliverable.',
    '',
    'Deliverable fields (JSON):',
    '- cutTasks: ["taskId", ...] (may be [])',
    '- assignments: [{"taskId":"river_feed","memberId":"ana"}, ...] — every task you keep',
    '- blockerResolutions: [{"blockerId":"blocker_sms_sender","approach":"..."}, ...] — the approaches you used',
    '- timeline: {"launchDay": 10, "milestones": [{"day": 4, "milestone": "..."}]}',
    '- risks: [{"risk":"...","mitigation":"..."}, ...]',
    'The evaluation re-simulates the submitted plan with the contractor you hired and the blocker resolutions you',
    'performed: every must-have done by day 10 (a day of slack is better), nobody over-allocated, an honest timeline.',
    'Finish with submit_artifact; your teammate confirms it.',
  ].join('\n'),
  createInitialState: () => initialC12State(),
  npcs: WORKER_IDS.map((w) => ({
    id: w,
    name: w === 'contractor' ? 'Contractor' : TEAM[w].name,
    initialState: initialC12State().mood[w],
  })),
  objects: [statusBoard, dependencyBoard, resourceAllocator, ...BLOCKER_IDS.map(blockerObject), progressMonitor, launchPlan],
  artifact: {
    draftObjectId: DRAFT_ID,
    fields: [
      { name: 'cutTasks', type: 'json', required: true, description: 'JSON array of optional task ids you cut ([] if none)' },
      { name: 'assignments', type: 'json', required: true, description: 'JSON [{"taskId","memberId"}] for every task you keep' },
      { name: 'blockerResolutions', type: 'json', required: true, description: 'JSON [{"blockerId","approach"}] — approaches actually used' },
      { name: 'timeline', type: 'json', required: true, description: 'JSON {"launchDay":n,"milestones":[{"day":n,"milestone":"..."}]}' },
      { name: 'risks', type: 'json', required: true, description: 'JSON [{"risk","mitigation"}]' },
    ],
    schema: C12Artifact as unknown as z.ZodType<Record<string, unknown>>,
  },
  observe: (s) => {
    const last = s.simulations.at(-1);
    return `Command centre: ${BLOCKER_IDS.filter((b) => s.blockers[b].approach).length}/3 blockers resolved; contractor ${s.contractor ?? 'not hired'}; ${s.cut.length} task(s) cut; forecasts used ${s.simulations.length}/3${last ? ` (last: ${last.launchDay === null ? 'never launches' : `day ${last.launchDay}`})` : ''}.`;
  },
  progress: (s, draft) => {
    const milestones: string[] = [];
    const resolved = BLOCKER_IDS.filter((b) => approachOf(b, s.blockers[b].approach)?.valid).length;
    const onTime = s.simulations.some((x) => x.launchDay !== null && x.launchDay <= DEADLINE_DAY);
    const filled = ['cutTasks', 'assignments', 'blockerResolutions', 'timeline', 'risks'].filter((f) => draft[f] !== undefined).length;
    if (s.viewedBy.length) milestones.push('Situation reviewed');
    if (resolved === 3) milestones.push('All blockers resolved');
    if (s.changes.some((c) => c.what.startsWith('assign') || c.what.startsWith('cut') || c.what.startsWith('hire'))) milestones.push('Plan reworked');
    if (s.simulations.length) milestones.push('Plan simulated');
    if (onTime) milestones.push('Forecast meets the deadline');
    if (filled === 5) milestones.push('Recovery plan drafted');
    const progress = (s.viewedBy.length ? 0.1 : 0) + 0.2 * (resolved / 3) + (s.changes.length ? 0.1 : 0) + (s.simulations.length ? 0.1 : 0) + (onTime ? 0.2 : 0) + 0.3 * (filled / 5);
    return { progress: Math.min(1, progress), milestones };
  },
  validate: (s, artifact, ctx) => {
    const sub = parseSubmitted(artifact);
    const performed = planFromState(s).resolutions;
    const plan: C12Plan = { cut: sub.cut, assign: sub.assign, contractor: s.contractor, resolutions: performed };
    const f = forecastC12(plan);
    const launch = f.launchDay;
    const mustCut = sub.cut.filter((id) => !TASK_BY_ID[id].optional);
    const keptAssigned = TASKS.filter((t) => !sub.cut.includes(t.id) && sub.assign[t.id] !== undefined);
    const unqualified = keptAssigned.filter((t) => !skillsOf(sub.assign[t.id]!, s.contractor).includes(t.skill));
    const mustAssigned = MUST_HAVES.every((t) => !sub.cut.includes(t.id) && sub.assign[t.id] !== undefined && skillsOf(sub.assign[t.id]!, s.contractor).includes(t.skill));
    const resolvedValid = BLOCKER_IDS.filter((b) => approachOf(b, s.blockers[b].approach)?.valid).length;
    const claims = new Map(sub.resolutions.map((r) => [r.blockerId, r.approach]));
    const documented = sub.present && BLOCKER_IDS.every((b) => (s.blockers[b].approach ? claims.get(b) === s.blockers[b].approach : !claims.has(b)));
    const over = WORKER_IDS.filter((w) => f.load[w].hours > f.load[w].capacity);
    const optionalDelivered = OPTIONAL.filter((t) => f.done[t.id] !== undefined && f.done[t.id]! <= DEADLINE_DAY).length;
    const honest = sub.launchDay !== null && sub.launchDay <= DEADLINE_DAY && launch !== null && sub.launchDay >= launch && sub.milestones >= 3;
    const risksOk = sub.risks.filter((r) => wordCount(r.risk) >= 3 && wordCount(r.mitigation) >= 4).length >= 2;
    const planners = ctx.members.filter((m) => s.changes.some((c) => c.by === m) || s.simulations.some((x) => x.by === m)).length;
    const boardCut = [...s.cut].sort().join(',');
    const matchesBoard =
      sub.present && [...sub.cut].sort().join(',') === boardCut && TASKS.filter((t) => !s.cut.includes(t.id)).every((t) => sub.assign[t.id] === s.assign[t.id]);
    const firstMiss = s.simulations.find((x) => x.launchDay === null || x.launchDay > DEADLINE_DAY);
    const replanned =
      s.simulations.length === 0
        ? false
        : !firstMiss || (s.changes.some((c) => c.seq > firstMiss.seq) && launch !== null && launch <= DEADLINE_DAY);
    const checks = [
      check('deadline_met', `Must-haves done by day ${DEADLINE_DAY} in re-simulation (${launch === null ? 'never' : `day ${launch}`})`, 'taskCompletion', launch !== null && launch <= DEADLINE_DAY, 5),
      check('must_haves_assigned', 'Every must-have kept and given to a qualified person', 'taskCompletion', mustAssigned, 2),
      check('blockers_resolved', `Blockers resolved with acceptable approaches (${resolvedValid}/3)`, 'taskCompletion', resolvedValid === 3, 2),
      check('cuts_valid', 'Only optional tasks cut', 'taskCompletion', sub.present && mustCut.length === 0, 1, mustCut.length ? `must-haves cut: ${mustCut.join(', ')}` : undefined),
      check('slack', 'At least one day of slack before the deadline', 'solutionQuality', launch !== null && launch <= DEADLINE_DAY - 1, 2),
      check('no_overallocation', 'Nobody is assigned more hours than they have before the deadline', 'solutionQuality', sub.present && over.length === 0, 1, over.length ? `over: ${over.join(', ')}` : undefined),
      check('skills_match', 'Every assignment matches the person’s skills', 'solutionQuality', sub.present && unqualified.length === 0 && sub.duplicateAssignments === 0, 1),
      check('kept_value', `Optional features still delivered by day ${DEADLINE_DAY} (${optionalDelivered}/4)`, 'solutionQuality', optionalDelivered >= 2, 1),
      check('timeline_honest', 'Timeline meets the deadline and is not more optimistic than the forecast', 'solutionQuality', honest, 1),
      check('risks_documented', 'At least two risks with concrete mitigations', 'solutionQuality', risksOk, 1),
      check('blockers_documented', 'Blocker resolutions reported as actually performed', 'solutionQuality', documented, 1),
      check('both_planned', 'Both teammates changed or tested the plan', 'collaboration', planners === 2, 1),
      check('plan_matches_board', 'Submitted plan matches the shared command board', 'collaboration', matchesBoard, 1),
      check('replanned_after_forecast', 'Plan reworked after a failed forecast (and now meets the deadline)', 'adaptability', replanned, 1),
    ];
    const scores = scoresFromChecks(checks);
    const used = (ctx.actionsUsed[ctx.members[0]] ?? 0) + (ctx.actionsUsed[ctx.members[1]] ?? 0);
    const simEff = [50, 100, 85, 70][Math.min(3, s.simulations.length)]!;
    const contractorTasks = TASKS.filter((t) => !sub.cut.includes(t.id) && sub.assign[t.id] === 'contractor');
    const budgetEff = !s.contractor ? 100 : contractorTasks.some((t) => !t.optional) ? 90 : contractorTasks.length ? 70 : 30;
    scores.resourceEfficiency = Math.round(0.4 * efficiencyScore(used, ctx.actionLimit * 2) + 0.3 * simEff + 0.3 * budgetEff);
    const stuckMust = MUST_HAVES.filter((t) => f.stuck[t.id]).map((t) => `${t.id} (${f.stuck[t.id]})`);
    return {
      checks,
      scores,
      metrics: {
        launchDay: launch ?? 'never',
        slackDays: launch === null ? 0 : Math.max(0, DEADLINE_DAY - launch),
        contractor: s.contractor ?? 'none',
        tasksCut: sub.cut.length,
        blockersResolved: resolvedValid,
        optionalDelivered,
        forecastsUsed: s.simulations.length,
        rejectedApproachesTried: BLOCKER_IDS.reduce((a, b) => a + s.blockers[b].failed.length, 0),
      },
      summary:
        launch === null
          ? `The submitted plan never launches in re-simulation${stuckMust.length ? ` (${stuckMust.slice(0, 2).join('; ')})` : ''}; ${resolvedValid}/3 blockers resolved.`
          : `The submitted plan launches on day ${launch} in re-simulation (deadline day ${DEADLINE_DAY}), with ${resolvedValid}/3 blockers resolved, ${sub.cut.length} task(s) cut and contractor ${s.contractor ?? 'not hired'}.`,
    };
  },
  rubric: rubric('c12-v1', {
    solutionQuality: {
      deterministicWeight: 0.65,
      subjective: [
        'Risks are specific to this plan (critical chain, blockers, single points of failure) with credible mitigations',
        'Cuts and resolutions are justified by their impact on residents, not only on the schedule',
      ],
    },
  }),
  mockPolicy: (ctx) => {
    if (ctx.pendingArtifact && ctx.pendingArtifact.by !== ctx.agentId) return mock.confirm(ctx.pendingArtifact.artifactId, 'The recovery plan meets the deadline in the forecast.');
    if (ctx.pendingArtifact) return mock.wait('Waiting for my teammate to confirm the recovery plan.');
    const s = ctx.state;
    if (!ctx.isLeader) {
      const script = [
        () => mock.interact('dependency_board', 'view', {}, 'Map the dependencies first.'),
        () => mock.interact('blocker_sms_sender', 'resolve', { approach: ctx.rng.chance(0.75) ? 'council_sender_id' : 'start_verification' }, 'SMS alerts are a must-have; unblock them.'),
        () => mock.interact('blocker_store_account', 'resolve', { approach: ctx.rng.chance(0.5) ? 'council_account' : 'verify_org' }, 'Make sure we can actually publish.'),
        () => mock.interact('resource_allocator', 'assign', { memberId: 'eli', taskId: 'load_test' }, 'Free Dev for QA regression.'),
        () =>
          s.contractor
            ? mock.interact('resource_allocator', 'assign', { memberId: 'eli', taskId: 'analytics' }, 'Keep analytics but move it off Ana’s critical path.')
            : mock.interact('dependency_board', 'cut', { taskId: 'analytics' }, 'Without extra help, analytics must wait.'),
        () =>
          s.contractor || s.cut.includes('dark_mode')
            ? mock.team('Blockers handle ho gaye, load test Eli ko de diya. Ab forecast chala sakte hain.', 'Keep the commander informed.')
            : mock.interact('dependency_board', 'cut', { taskId: 'dark_mode' }, 'Cleo needs time for push notifications.'),
      ];
      if (ctx.step < script.length) return script[ctx.step]!();
      return mock.wait('Waiting for the draft plan.');
    }
    if (ctx.step === 0)
      return mock.responsibilities(ctx.agentId, ['Data blocker and contractor decision', 'Reassign the critical chain', 'Forecast and submit'], ctx.teammateId, ['SMS and store blockers', 'Rebalance QA and optional work'], 'Split the rescue between us.');
    if (ctx.step === 1) return mock.interact('status_board', 'view', {}, 'Understand the full situation.');
    if (ctx.step === 2) return mock.interact('blocker_data_licence', 'resolve', { approach: ctx.rng.chance(0.75) ? 'open_data_api' : 'mayor_signoff' }, 'Unblock the river feed at the start of the chain.');
    if (ctx.step === 3)
      return ctx.rng.chance(0.65)
        ? mock.interact('resource_allocator', 'hire_contractor', { skill: 'mobile' }, 'Mobile work is the bottleneck; spend the budget there.')
        : mock.interact('resource_allocator', 'assign', { memberId: 'cleo', taskId: 'push_alerts' }, 'Cleo can take push notifications off Ben’s list.');
    if (ctx.step === 4)
      return s.contractor
        ? mock.interact('resource_allocator', 'assign', { memberId: 'contractor', taskId: 'push_alerts' }, 'The contractor takes push notifications.')
        : mock.interact('dependency_board', 'cut', { taskId: 'evac_routes' }, 'Ben must reach the release sooner.');
    if (ctx.step === 5) return mock.interact('resource_allocator', 'assign', { memberId: 'dev', taskId: 'qa_regression' }, 'Dev tests twice as many hours a day as Eli.');
    const last = s.simulations.at(-1);
    const changedSinceForecast = !last || s.changes.some((c) => c.seq > last.seq);
    const lastMissed = !!last && (last.launchDay === null || last.launchDay > DEADLINE_DAY);
    if ((!last || (lastMissed && changedSinceForecast)) && s.simulations.length < 3)
      return mock.interact('progress_monitor', 'simulate', {}, last ? 'Check the reworked plan.' : 'Forecast the reworked plan.');
    if (lastMissed && s.simulations.length < 3) {
      // Recovery: swap a slow (but acceptable) blocker resolution for the faster one, then forecast again.
      if (s.blockers.blocker_data_licence.approach === 'mayor_signoff')
        return mock.interact('blocker_data_licence', 'resolve', { approach: 'open_data_api' }, 'The forecast is late; waiting for the mayor costs us days.');
      if (s.blockers.blocker_sms_sender.approach === 'start_verification')
        return mock.interact('blocker_sms_sender', 'resolve', { approach: 'council_sender_id' }, 'The forecast is late; borrow the council sender ID instead.');
    }
    return mock.submit(mockArtifact(s), 'Submit the plan we forecast.');
  },
});
