'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { api, type AnalyticsDto } from '@/lib/api';
import { colorForAgent } from '@/lib/environments';
import { PageHeader, RunSelect, useSelectedRun } from '@/components/RunSelect';
import { Badge, Empty, ErrorNote, Panel, Stat } from '@/components/ui';

type EdgeMode = 'teams' | 'proposals' | 'messages';

/** Circle layout: agents on a ring, edges weighted by partnerships, proposals or messages. */
function Graph({ a, mode, focus, onFocus }: { a: AnalyticsDto; mode: EdgeMode; focus: string | null; onFocus: (id: string | null) => void }) {
  const size = 520;
  const r = 200;
  const c = size / 2;
  const pos = new Map(a.graph.nodes.map((n, i) => [n.id, { x: c + r * Math.cos((i / a.graph.nodes.length) * Math.PI * 2 - Math.PI / 2), y: c + r * Math.sin((i / a.graph.nodes.length) * Math.PI * 2 - Math.PI / 2) }]));
  const weight = (e: AnalyticsDto['graph']['edges'][number]) => (mode === 'teams' ? e.teams : mode === 'proposals' ? e.proposals : e.messages);
  const max = Math.max(1, ...a.graph.edges.map(weight));
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-auto w-full max-w-[560px]" role="img" aria-label="Relationship graph">
      {a.graph.edges
        .filter((e) => weight(e) > 0)
        .map((e) => {
          const s = pos.get(e.source);
          const t = pos.get(e.target);
          if (!s || !t) return null;
          const w = weight(e) / max;
          const dim = focus && e.source !== focus && e.target !== focus;
          const color = mode === 'teams' ? '#7fb069' : mode === 'proposals' ? (e.accepted > e.rejected ? '#4ea6a0' : '#e8735a') : '#77b5d9';
          return (
            <line key={`${e.source}-${e.target}`} x1={s.x} y1={s.y} x2={t.x} y2={t.y} stroke={color} strokeWidth={1 + w * 7} strokeOpacity={dim ? 0.08 : 0.35 + w * 0.5} strokeLinecap="round">
              <title>{`${e.teams} partnerships · ${e.proposals} proposals (${e.accepted} accepted, ${e.rejected} rejected) · ${e.messages} messages`}</title>
            </line>
          );
        })}
      {a.graph.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const anchor = p.x < c - 10 ? 'end' : p.x > c + 10 ? 'start' : 'middle';
        const dx = anchor === 'end' ? -14 : anchor === 'start' ? 14 : 0;
        return (
          <g key={n.id} onClick={() => onFocus(focus === n.id ? null : n.id)} style={{ cursor: 'pointer' }}>
            <circle cx={p.x} cy={p.y} r={10} fill={colorForAgent(n.id)} stroke="#0e0c16" strokeWidth={3} opacity={n.status === 'eliminated' ? 0.45 : 1} />
            {n.status === 'winner' && <circle cx={p.x} cy={p.y} r={14} fill="none" stroke="#f2b544" strokeWidth={2} />}
            <text x={p.x + dx} y={p.y + (anchor === 'middle' ? (p.y < c ? -16 : 24) : 4)} textAnchor={anchor} fill="#f6ecd2" fontSize={13} fontFamily="Segoe UI, system-ui, sans-serif">
              {n.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Relationships() {
  const { runId, runs, setRunId } = useSelectedRun();
  const [a, setA] = useState<AnalyticsDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [mode, setMode] = useState<EdgeMode>('teams');
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (!runId) return;
    setA(null);
    api.analytics(runId).then(setA).catch(setError);
  }, [runId]);
  const names = useMemo(() => new Map(a?.graph.nodes.map((n) => [n.id, n.name]) ?? []), [a]);
  const name = (id: string) => names.get(id) ?? id;
  const ranked = (rec: Record<string, number>) =>
    Object.entries(rec)
      .sort((x, y) => y[1] - x[1])
      .slice(0, 8);

  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Relationships">
        <RunSelect runId={runId} runs={runs} onChange={setRunId} />
      </PageHeader>
      <ErrorNote error={error} />
      {!a ? (
        <Empty>{runId ? 'Loading…' : 'No runs yet.'}</Empty>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[minmax(0,600px)_1fr]">
          <Panel
            title="Who worked with whom"
            actions={
              <div className="flex gap-1">
                {(['teams', 'proposals', 'messages'] as EdgeMode[]).map((m) => (
                  <button key={m} onClick={() => setMode(m)} className={`rounded px-2 py-0.5 text-xs ${mode === m ? 'bg-amber text-ink' : 'bg-ink-3'}`}>
                    {m}
                  </button>
                ))}
              </div>
            }
          >
            <Graph a={a} mode={mode} focus={focus} onFocus={setFocus} />
            <p className="text-xs text-sand/60">Click an agent to highlight their connections. Thicker lines mean more {mode}.</p>
          </Panel>
          <div className="space-y-3">
            <Panel title="Partnership patterns">
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Partnerships" value={a.partnerships.length} />
                <Stat label="Repeat rate" value={`${Math.round(a.repeatPartnershipRate * 100)}%`} hint="Share of partnerships that repeat an earlier pair" />
                <Stat label="Proposals" value={a.counts['proposal.created'] ?? 0} />
              </div>
              <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto pr-1 scroll-thin">
                {a.partnerships.map((p, i) => (
                  <li key={i} className={`text-xs ${focus && !p.members.includes(focus) ? 'opacity-40' : ''}`}>
                    <Badge>C{p.challengeNumber}</Badge> {p.members.map(name).join(' & ')} {p.repeat && <Badge tone="amber">repeat</Badge>}
                  </li>
                ))}
              </ul>
            </Panel>
            <div className="grid gap-3 md:grid-cols-2">
              <Panel title="Most active in conversations">
                <ul className="space-y-1">
                  {ranked(a.conversationInitiations).map(([id, n]) => (
                    <li key={id} className="flex items-center gap-2 text-xs">
                      <span className="w-24 truncate" style={{ color: colorForAgent(id) }}>
                        {name(id)}
                      </span>
                      <span className="h-1.5 flex-1 rounded bg-ink">
                        <span className="block h-full rounded bg-sky" style={{ width: `${(n / Math.max(1, ...Object.values(a.conversationInitiations))) * 100}%` }} />
                      </span>
                      <span className="w-6 text-right">{n}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Volunteered for tasks">
                <ul className="space-y-1">
                  {ranked(a.volunteers).map(([id, n]) => (
                    <li key={id} className="flex items-center gap-2 text-xs">
                      <span className="w-24 truncate" style={{ color: colorForAgent(id) }}>
                        {name(id)}
                      </span>
                      <span className="h-1.5 flex-1 rounded bg-ink">
                        <span className="block h-full rounded bg-moss" style={{ width: `${(n / Math.max(1, ...Object.values(a.volunteers))) * 100}%` }} />
                      </span>
                      <span className="w-6 text-right">{n}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
            <Panel title="Negotiation length (simulated minutes)">
              <div className="flex flex-wrap gap-2">
                {a.negotiationDurations.map((n) => (
                  <span key={n.challengeNumber} className="rounded bg-ink/60 px-2 py-0.5 text-xs">
                    C{n.challengeNumber}: {n.simMs === null ? 'unresolved' : `${Math.round(n.simMs / 60000)} min`}
                  </span>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RelationshipsPage() {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Relationships />
    </Suspense>
  );
}
