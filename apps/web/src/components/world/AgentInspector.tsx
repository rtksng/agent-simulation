'use client';

import { useEffect, useState } from 'react';
import type { AgentInspectorDto } from '@pixel/shared';
import type { WorldState } from '@pixel/sim-core';
import { api } from '@/lib/api';
import { colorForAgent } from '@/lib/environments';
import { Portrait, portraitSeed } from '../Portrait';
import { Badge, Button, Empty, ErrorNote, usd } from '../ui';

const ACTIVITY_TEXT: Record<string, string> = {
  idle: 'Idle',
  walking: 'Walking',
  running: 'Hurrying',
  sitting: 'Sitting',
  talking: 'Talking',
  thinking: 'Thinking',
  reading: 'Reading',
  writing: 'Writing',
  working: 'Working',
  handshake: 'Shaking hands',
  celebrating: 'Celebrating',
  interacting: 'Using an object',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t-2 border-ink-3 pt-2">
      <h3 className="mb-1 text-[11px] uppercase tracking-wider text-sand/80">{title}</h3>
      {children}
    </div>
  );
}

/** Everything a spectator (or, with more detail, the administrator) may know about one agent. */
export function AgentInspector({ runId, agentId, state, following, onFollow, onClose, onSelectAgent }: { runId: string; agentId: string; state: WorldState; following: boolean; onFollow: (follow: boolean) => void; onClose: () => void; onSelectAgent: (id: string) => void }) {
  const [dto, setDto] = useState<AgentInspectorDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const live = state.agents[agentId];
  const decisionKey = `${live?.decision?.decisionId ?? ''}:${live?.decision?.state ?? ''}:${live?.teamId ?? ''}:${live?.status ?? ''}`;
  useEffect(() => {
    let cancelled = false;
    api
      .inspector(runId, agentId)
      .then((d) => !cancelled && (setDto(d), setError(null)))
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, [runId, agentId, decisionKey]);
  if (!live) return <Empty>This agent is not in the run.</Empty>;
  const name = (id: string | null | undefined) => (id ? state.agents[id]?.displayName ?? id : '—');
  const teammate = live.teamId ? state.teams[live.teamId]?.members.find((m) => m !== agentId) ?? null : null;
  const d = live.decision;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto pr-1 scroll-thin">
      <div className="flex items-start gap-3">
        <Portrait spriteKey={live.spriteKey} seedText={portraitSeed(live.spriteKey, live.displayName, live.agentId)} size={64} label={live.displayName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-semibold" style={{ color: colorForAgent(agentId) }}>
              {live.displayName}
            </h2>
            <Badge tone={live.status === 'eliminated' ? 'coral' : live.status === 'winner' ? 'amber' : 'moss'}>{live.status}</Badge>
          </div>
          <p className="text-sm leading-tight text-cream/90">
            {ACTIVITY_TEXT[live.activity.kind] ?? live.activity.kind}
            {live.activity.label ? ` · ${live.activity.label}` : ''}
            {live.movement ? ` → ${live.movement.destinationLabel}` : ''}
          </p>
          <p className="text-xs text-sand/80">
            Partner:{' '}
            {teammate ? (
              <button className="underline decoration-dotted" onClick={() => onSelectAgent(teammate)}>
                {name(teammate)}
              </button>
            ) : (
              'none'
            )}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <Button tone={following ? 'amber' : 'ghost'} onClick={() => onFollow(!following)} aria-pressed={following}>
            {following ? 'Following' : 'Follow'}
          </Button>
          <Button onClick={onClose} aria-label="Close inspector">
            Close
          </Button>
        </div>
      </div>

      <p className="text-sm leading-tight text-cream/80">{live.publicSummary}</p>

      <Section title="Current decision">
        {d ? (
          <div className="space-y-1 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={d.state === 'deciding' ? 'amber' : d.state === 'failed' ? 'coral' : d.state === 'completed' ? 'moss' : 'sky'}>{d.state}</Badge>
              {d.actionType && <Badge>{d.actionType}</Badge>}
              {d.purpose && <span className="text-xs text-sand/70">{d.purpose}</span>}
              {d.mock && <Badge tone="plum">mock</Badge>}
              {d.model && !d.mock && <span className="text-xs text-sand/60">{d.model}</span>}
            </div>
            {d.rationale && <p className="text-sm leading-tight">{d.rationale}</p>}
            {d.reason && <p className="text-sm leading-tight text-coral">{d.reason}</p>}
          </div>
        ) : (
          <p className="text-sm text-sand/60">No decision yet.</p>
        )}
        {dto?.currentObjective && <p className="mt-1 text-sm leading-tight text-sky">Objective: {dto.currentObjective}</p>}
      </Section>

      {dto?.persona && (
        <Section title="Persona (administrator view)">
          <p className="text-sm leading-tight">{dto.persona.publicCapabilitySummary}</p>
          <p className="mt-1 text-xs text-sand/70">Working style: {dto.persona.workingStyle}</p>
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-sand/80">Identity summary used in this agent's prompts</summary>
            <p className="mt-1 text-sm leading-tight text-cream/80">{dto.persona.compactSummary}</p>
          </details>
          {dto.persona.traits?.length ? (
            <ul className="mt-1 space-y-0.5">
              {dto.persona.traits.slice(0, 8).map((t, i) => (
                <li key={i} className="text-xs">
                  <span className="text-sand/70">{t.dimension.replace(/_/g, ' ')}:</span> {t.statement}{' '}
                  <span className="text-sand/50">({t.source === 'self_reported' ? 'self-reported' : 'AI interpretation'}, {t.confidence})</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1 text-[10px] text-sand/50">{dto.persona.disclaimer ?? 'An AI interpretation of self-reported answers, not a validated personality measurement.'}</p>
        </Section>
      )}

      <Section title="Relationships">
        {dto?.relationships.length ? (
          <ul className="space-y-1">
            {dto.relationships
              .slice()
              .sort((a, b) => b.collaborations - a.collaborations || b.sentiment - a.sentiment)
              .slice(0, 8)
              .map((r) => (
                <li key={r.otherAgentId} className="flex items-center gap-2 text-xs">
                  <button className="w-24 truncate text-left hover:underline" style={{ color: colorForAgent(r.otherAgentId) }} onClick={() => onSelectAgent(r.otherAgentId)}>
                    {name(r.otherAgentId)}
                  </button>
                  <div className="h-1.5 flex-1 overflow-hidden rounded bg-ink" title={`Sentiment ${r.sentiment.toFixed(2)}`}>
                    <div className={`h-full ${r.sentiment >= 0 ? 'bg-moss' : 'bg-coral'}`} style={{ width: `${Math.min(100, Math.abs(r.sentiment) * 100)}%` }} />
                  </div>
                  <span className="w-14 text-right text-sand/70">{r.collaborations}× team</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-sm text-sand/60">No relationships recorded yet.</p>
        )}
      </Section>

      <Section title="Challenge record">
        {dto?.history.length ? (
          <table className="w-full text-xs">
            <tbody>
              {dto.history.map((h) => (
                <tr key={h.challengeNumber} className="border-b border-ink-3/60">
                  <td className="py-0.5 text-sand/70">C{h.challengeNumber}</td>
                  <td>{h.partnerId ? name(h.partnerId) : 'no partner'}</td>
                  <td className="text-right text-sm">{h.total === null ? '—' : h.total.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-sand/60">No challenges completed yet.</p>
        )}
      </Section>

      {dto?.recentDecisions.length ? (
        <Section title="Recent decisions">
          <ul className="space-y-1">
            {dto.recentDecisions.slice(0, 8).map((r) => (
              <li key={r.decisionId} className="text-xs">
                <Badge tone={r.state === 'failed' ? 'coral' : 'ink'}>{r.actionType}</Badge> <span className="text-cream/80">{r.rationale}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {dto?.memories?.length ? (
        <Section title="Memories (administrator view)">
          <ul className="space-y-1">
            {dto.memories.slice(0, 10).map((m, i) => (
              <li key={i} className="text-xs">
                <Badge>{m.kind}</Badge> {m.content}
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Usage">
        <p className="text-sm">
          {dto ? `${dto.usage.requests} requests · ${usd(dto.usage.costUsd)}` : '—'}
        </p>
      </Section>
      <ErrorNote error={error} />
    </div>
  );
}
