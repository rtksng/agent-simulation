'use client';

import { useState } from 'react';
import { SIM_SPEEDS } from '@pixel/shared';
import type { WorldState } from '@pixel/sim-core';
import { api } from '@/lib/api';
import { useTicker, type LiveRunStore } from '@/lib/world-store';
import { AdminOnly } from '../auth';
import { Badge, Button, ErrorNote, Stat, compact, usd } from '../ui';

function clock(simTime: number): string {
  const totalMinutes = Math.floor(simTime / 60_000) + 8 * 60;
  const day = Math.floor(totalMinutes / (24 * 60)) + 1;
  const m = totalMinutes % (24 * 60);
  return `Day ${day} ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const PHASE_LABEL: Record<string, string> = {
  society: 'Free time',
  announced: 'Announced',
  negotiating: 'Choosing partners',
  stalled: 'Negotiation stalled',
  teams_locked: 'Teams locked',
  executing: 'In challenge',
  evaluating: 'Evaluating',
  eliminating: 'Elimination',
  dissolving: 'Partnerships dissolving',
  completed: 'Completed',
};

export function HudTopBar({ state, store }: { state: WorldState; store: LiveRunStore }) {
  useTicker(1000);
  const [error, setError] = useState<unknown>(null);
  const status = store.status;
  const run = (p: Promise<unknown>) => {
    setError(null);
    p.catch(setError);
  };
  const usage = store.usage;
  const active = Object.values(state.agents).filter((a) => a.status === 'active').length;
  const out = Object.values(state.agents).filter((a) => a.status === 'eliminated').length;
  const running = (status?.status ?? state.status) === 'running';
  const budgetLeft = usage?.remainingBudgetUsd ?? null;
  const pct = budgetLeft !== null && usage ? Math.min(100, (usage.costUsd / Math.max(0.0001, usage.costUsd + budgetLeft)) * 100) : 0;
  return (
    <div className="pixel-panel flex flex-wrap items-center gap-x-5 gap-y-2 px-3 py-2">
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wider text-sand/70">{state.roundName ?? 'Pixel Society'}</div>
        <div className="truncate text-base font-semibold">
          {state.currentChallenge ? `Challenge ${state.currentChallenge}: ${state.currentChallengeTitle ?? ''}` : state.name || 'Waiting for the first challenge'}
        </div>
      </div>
      <Badge tone={state.phase === 'stalled' ? 'coral' : state.phase === 'executing' ? 'moss' : 'sky'}>{PHASE_LABEL[state.phase] ?? state.phase}</Badge>
      {state.simulationMode === 'mock' && (
        <Badge tone="plum">
          <span title="Mock mode: rule-based placeholder decisions, zero Claude tokens">MOCK</span>
        </Badge>
      )}
      <Stat label="Clock" value={clock(store.simNow())} />
      <Stat label="Agents" value={`${active} in · ${out} out`} />
      <Stat label="Requests" value={usage ? compact(usage.requests) : '—'} hint="Claude requests so far (mock requests cost nothing)" />
      <Stat label="Tokens in/out" value={usage ? `${compact(usage.inputTokens + usage.cacheReadTokens)} / ${compact(usage.outputTokens)}` : '—'} />
      <div className="min-w-40" title="Tournament budget used">
        <div className="text-[10px] uppercase tracking-wider text-sand/70">Spend · left</div>
        <div className="text-base font-semibold leading-tight">
          {usd(usage?.costUsd ?? 0)} · {budgetLeft === null ? '—' : usd(budgetLeft)}
        </div>
        <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded bg-ink" aria-hidden>
          <div className={`h-full ${pct > 85 ? 'bg-coral' : pct > 60 ? 'bg-amber' : 'bg-moss'}`} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <span className={`h-2.5 w-2.5 rounded-full ${store.connected ? 'bg-moss' : 'bg-coral'}`} title={store.connected ? 'Live feed connected' : 'Live feed disconnected'} />
        <AdminOnly>
          {state.status !== 'completed' && (
            <>
              {state.status === 'ready' || state.status === 'created' ? (
                <Button tone="moss" onClick={() => run(api.control(store.runId, 'start'))}>
                  Start
                </Button>
              ) : running ? (
                <Button tone="amber" onClick={() => run(api.control(store.runId, 'pause'))}>
                  Pause
                </Button>
              ) : (
                <Button tone="moss" onClick={() => run(api.control(store.runId, 'resume'))} disabled={state.phase === 'stalled' || state.status === 'stopped'}>
                  Resume
                </Button>
              )}
              <Button onClick={() => run(api.control(store.runId, 'step'))} disabled={running} title="Advance one step while paused">
                Step
              </Button>
              <select
                aria-label="Simulation speed"
                className="pixel-button bg-ink-3 px-2 py-1.5 text-sm"
                value={status?.speed ?? state.speed}
                onChange={(e) => run(api.speed(store.runId, Number(e.target.value)))}
              >
                {SIM_SPEEDS.map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
              {state.phase === 'society' && (
                <Button onClick={() => run(api.announce(store.runId))} title="Announce the next challenge now">
                  Announce next
                </Button>
              )}
              <Button tone="danger" onClick={() => confirm('Emergency stop cancels in-flight requests and stops this run. Continue?') && run(api.control(store.runId, 'emergency-stop'))}>
                Stop
              </Button>
            </>
          )}
        </AdminOnly>
      </div>
      {error ? (
        <div className="w-full">
          <ErrorNote error={error} />
        </div>
      ) : null}
    </div>
  );
}
