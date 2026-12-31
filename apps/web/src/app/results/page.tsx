'use client';

import { Suspense, useEffect, useState } from 'react';
import { api, type AnalyticsDto } from '@/lib/api';
import { colorForAgent } from '@/lib/environments';
import { PageHeader, RunSelect, useSelectedRun } from '@/components/RunSelect';
import { Badge, Empty, ErrorNote, Panel } from '@/components/ui';

function scoreClass(total: number | null | undefined): string {
  if (total === null || total === undefined) return 'text-sand/40';
  if (total >= 75) return 'bg-moss/30';
  if (total >= 55) return 'bg-teal/20';
  if (total >= 40) return 'bg-amber/20';
  return 'bg-coral/25';
}

function Results() {
  const { runId, runs, setRunId } = useSelectedRun();
  const [a, setA] = useState<AnalyticsDto | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (!runId) return;
    setA(null);
    api.analytics(runId).then(setA).catch(setError);
  }, [runId]);

  const names = new Map(a?.graph.nodes.map((n) => [n.id, n.name]) ?? []);
  const name = (id: string) => names.get(id) ?? id;
  const challenges = a ? Object.keys(a.results).map(Number).sort((x, y) => x - y) : [];
  const agents = a ? [...a.graph.nodes].sort((x, y) => (x.status === y.status ? x.name.localeCompare(y.name) : x.status === 'winner' ? -1 : y.status === 'winner' ? 1 : x.status === 'active' ? -1 : 1)) : [];

  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Results">
        <RunSelect runId={runId} runs={runs} onChange={setRunId} />
      </PageHeader>
      <ErrorNote error={error} />
      {!a ? (
        <Empty>{runId ? 'Loading…' : 'No runs yet.'}</Empty>
      ) : (
        <>
          {a.winners.length > 0 && (
            <div className="pixel-panel border-amber p-4 text-center">
              <div className="text-xs uppercase tracking-widest text-amber">Winners</div>
              <div className="text-2xl font-semibold">{a.winners.map(name).join(' & ')}</div>
            </div>
          )}
          <Panel title="Every agent, every challenge (team total)">
            {challenges.length === 0 ? (
              <Empty>No challenge has been evaluated yet.</Empty>
            ) : (
              <div className="overflow-x-auto scroll-thin">
                <table className="w-full border-separate border-spacing-0.5 text-xs">
                  <thead>
                    <tr>
                      <th className="text-left text-sand/70">Agent</th>
                      {challenges.map((c) => (
                        <th key={c} className="px-1 text-sand/70">
                          C{c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {agents.map((n) => (
                      <tr key={n.id}>
                        <td className="whitespace-nowrap pr-2">
                          <span style={{ color: colorForAgent(n.id) }} className="font-semibold">
                            {n.name}
                          </span>{' '}
                          {n.status !== 'active' && <Badge tone={n.status === 'winner' ? 'amber' : 'coral'}>{n.status}</Badge>}
                        </td>
                        {challenges.map((c) => {
                          const h = a.history[n.id]?.find((x) => x.challengeNumber === c);
                          const partner = h?.partnerId ? name(h.partnerId) : null;
                          return (
                            <td key={c} className={`rounded px-1 text-center text-sm ${scoreClass(h?.total)}`} title={partner ? `with ${partner}` : h ? 'no partner' : 'not playing'}>
                              {h?.total != null ? h.total.toFixed(0) : '·'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <div className="grid gap-3 md:grid-cols-2">
            <Panel title="Eliminations">
              {a.eliminations.length === 0 ? (
                <Empty>No eliminations yet.</Empty>
              ) : (
                <ol className="space-y-1">
                  {a.eliminations.map((e, i) => (
                    <li key={i} className="text-sm">
                      <Badge tone="coral">after C{e.challengeNumber}</Badge> {e.agentIds.map(name).join(' & ')} <span className="text-sand/60">({e.total.toFixed(1)})</span>
                      {e.tieBreak && <p className="text-xs text-sand/60">Tie-break: {e.tieBreak.rule} — {e.tieBreak.detail}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
            <Panel title="Standings by challenge">
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1 scroll-thin">
                {challenges
                  .slice()
                  .reverse()
                  .map((c) => (
                    <div key={c}>
                      <div className="text-xs uppercase tracking-wider text-sand/70">Challenge {c}</div>
                      <ol>
                        {a.results[c]!.map((r) => (
                          <li key={r.teamId} className="flex gap-2 text-xs">
                            <span className="w-5 text-right text-sand/60">{r.rank}.</span>
                            <span className="flex-1">{r.members.map(name).join(' & ')}</span>
                            <span className="text-sm">{r.total.toFixed(1)}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

export default function ResultsPage() {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Results />
    </Suspense>
  );
}
