'use client';

import type { WorldState } from '@pixel/sim-core';
import { colorForAgent } from '@/lib/environments';
import { Portrait, portraitSeed } from '../Portrait';
import { Badge } from '../ui';

/** Who is still in, who is out, and the latest standings. */
export function Survivors({ state, selected, onSelectAgent }: { state: WorldState; selected: string | null; onSelectAgent: (id: string) => void }) {
  const order = { winner: 0, active: 1, eliminated: 2 } as const;
  const agents = Object.values(state.agents).sort((a, b) => order[a.status] - order[b.status] || a.displayName.localeCompare(b.displayName));
  const name = (id: string) => state.agents[id]?.displayName ?? id;
  const lastResult = Object.keys(state.results)
    .map(Number)
    .sort((a, b) => b - a)[0];
  const standings = lastResult !== undefined ? state.results[lastResult] ?? [] : [];
  return (
    <div className="space-y-3">
      {state.winners.length > 0 && (
        <div className="rounded border-2 border-amber bg-amber/15 p-2 text-center">
          <div className="text-xs uppercase tracking-wider text-amber">Winners</div>
          <div className="text-lg font-semibold">{state.winners.map(name).join(' & ')}</div>
        </div>
      )}
      <ul className="grid grid-cols-2 gap-1">
        {agents.map((a) => {
          const last = state.history[a.agentId]?.at(-1);
          return (
            <li key={a.agentId}>
              <button
                onClick={() => onSelectAgent(a.agentId)}
                className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-ink-3 ${selected === a.agentId ? 'bg-ink-3' : ''} ${a.status === 'eliminated' ? 'opacity-60' : ''}`}
              >
                <Portrait spriteKey={a.spriteKey} seedText={portraitSeed(a.spriteKey, a.displayName, a.agentId)} size={28} label={a.displayName} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold" style={{ color: colorForAgent(a.agentId) }}>
                    {a.displayName}
                  </span>
                  <span className="block truncate text-[11px] text-sand/70">
                    {a.status === 'eliminated' ? 'eliminated' : a.status === 'winner' ? 'winner' : a.teamId ? `with ${name(state.teams[a.teamId]?.members.find((m) => m !== a.agentId) ?? '')}` : 'unpaired'}
                    {last?.total != null ? ` · ${last.total.toFixed(0)}` : ''}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {standings.length > 0 && (
        <div>
          <h3 className="mb-1 text-[11px] uppercase tracking-wider text-sand/80">Challenge {lastResult} standings</h3>
          <ol className="space-y-0.5">
            {standings.map((r) => (
              <li key={r.teamId} className="flex items-center gap-2 text-xs">
                <span className="w-5 text-right text-sm text-sand/70">{r.rank}.</span>
                <span className="flex-1 truncate">{r.members.map(name).join(' & ')}</span>
                <span className="text-sm">{r.total.toFixed(1)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {state.eliminations.length > 0 && (
        <div>
          <h3 className="mb-1 text-[11px] uppercase tracking-wider text-sand/80">Eliminations</h3>
          <ul className="space-y-0.5">
            {state.eliminations.map((e, i) => (
              <li key={i} className="text-xs">
                <Badge tone="coral">C{e.challengeNumber}</Badge> {e.agentIds.map(name).join(' & ')} <span className="text-sand/60">({e.total.toFixed(1)})</span>
                {e.tieBreak && <span className="text-sand/60"> · tie-break: {e.tieBreak.rule}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
