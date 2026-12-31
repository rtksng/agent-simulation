'use client';

import { useEffect, useState } from 'react';
import { DIMENSIONS, DIMENSION_LABELS, type ChallengeSummaryDto } from '@pixel/shared';
import type { EnvironmentDefinition } from '@pixel/sim-core';
import { api } from '@/lib/api';
import { EnvironmentPreview } from '@/components/EnvironmentPreview';
import { PageHeader } from '@/components/RunSelect';
import { Badge, Empty, ErrorNote, Panel } from '@/components/ui';

interface ChallengeDetail extends ChallengeSummaryDto {
  brief: string;
  environment: EnvironmentDefinition;
  objects: Array<{ id: string; name: string; description: string; actions: Array<{ name: string; description: string; roles?: string[]; maxUses?: number }> }>;
  artifactFields: Array<{ name: string; description: string; type: string; options?: string[]; required: boolean }>;
  rubric: { version: string; dimensions: Record<string, { deterministicWeight: number; subjective?: string[] }> };
  limits: { actionsPerAgent: number; teamMessagesPerAgent: number; simMinutes: number };
  roles: { names: string[]; description: string } | null;
}

export default function ChallengesPage() {
  const [list, setList] = useState<ChallengeSummaryDto[] | null>(null);
  const [selected, setSelected] = useState(1);
  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    api.challenges().then(setList).catch(setError);
  }, []);
  useEffect(() => {
    setDetail(null);
    api
      .challenge(selected)
      .then((d) => setDetail(d as unknown as ChallengeDetail))
      .catch(setError);
  }, [selected]);

  return (
    <div className="p-4">
      <PageHeader title="Challenges" />
      <ErrorNote error={error} />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,320px)_1fr]">
        <Panel title="All challenges">
          {!list ? (
            <Empty>Loading…</Empty>
          ) : (
            <ol className="space-y-1">
              {list.map((c) => (
                <li key={c.number}>
                  <button onClick={() => setSelected(c.number)} className={`w-full rounded px-2 py-1 text-left hover:bg-ink-3 ${selected === c.number ? 'bg-ink-3' : ''}`}>
                    <div className="flex items-center gap-2">
                      <span className="w-6 text-sm text-amber">{c.number}</span>
                      <span className="min-w-0 flex-1 truncate font-semibold">{c.title}</span>
                      {c.checkpoint && <Badge tone="coral">elimination</Badge>}
                    </div>
                    <p className="pl-8 text-xs text-sand/70">{c.tagline}</p>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </Panel>
        {detail ? (
          <div className="space-y-3">
            <Panel title={`${detail.number}. ${detail.title}`} actions={<Badge tone="sky">{detail.roundName}</Badge>}>
              <EnvironmentPreview env={detail.environment} />
              <p className="mt-2 whitespace-pre-wrap text-sm leading-tight">{detail.brief}</p>
              <p className="mt-2 text-xs text-sand/70">
                Limits: {detail.limits.actionsPerAgent} actions and {detail.limits.teamMessagesPerAgent} team messages per agent, {detail.limits.simMinutes} simulated minutes.
                {detail.checkpoint ? ' The lowest-scoring team is eliminated after this challenge.' : ''}
              </p>
              {detail.roles && (
                <p className="text-xs text-sand/70">
                  Roles: {detail.roles.names.join(', ')} — {detail.roles.description}
                </p>
              )}
            </Panel>
            <Panel title="Objects in the environment">
              <ul className="grid gap-2 md:grid-cols-2">
                {detail.objects.map((o) => (
                  <li key={o.id} className="rounded bg-ink/60 p-2">
                    <div className="font-semibold text-amber">{o.name}</div>
                    <p className="text-xs text-cream/80">{o.description}</p>
                    <ul className="mt-1 space-y-0.5">
                      {o.actions.map((a) => (
                        <li key={a.name} className="text-xs">
                          <Badge>{a.name}</Badge> <span className="text-sand/80">{a.description}</span>
                          {a.maxUses ? <span className="text-sand/60"> (max {a.maxUses})</span> : null}
                          {a.roles?.length ? <span className="text-sand/60"> · {a.roles.join('/')}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </Panel>
            <div className="grid gap-3 md:grid-cols-2">
              <Panel title="Deliverable">
                <ul className="space-y-1">
                  {detail.artifactFields.map((f) => (
                    <li key={f.name} className="text-xs">
                      <span className="font-semibold">{f.name}</span>
                      {f.required ? '' : ' (optional)'} — <span className="text-cream/80">{f.description}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title={`Scoring (${detail.rubric.version})`}>
                <ul className="space-y-1">
                  {DIMENSIONS.map((d) => {
                    const r = detail.rubric.dimensions[d];
                    return (
                      <li key={d} className="text-xs">
                        <span className="font-semibold">{DIMENSION_LABELS[d]}</span>{' '}
                        <span className="text-sand/70">{r ? `${Math.round(r.deterministicWeight * 100)}% measured in the world` : ''}</span>
                        {r?.subjective?.length ? <span className="text-cream/80"> · judged: {r.subjective.join('; ')}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </Panel>
            </div>
          </div>
        ) : (
          <Empty>Loading challenge…</Empty>
        )}
      </div>
    </div>
  );
}
