'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { SOCIETY_ENVIRONMENT } from '@pixel/challenge-engine';
import { useWorld, type WorldStoreLike } from '@/lib/world-store';
import { colorForAgent } from '@/lib/environments';
import { Empty, Panel } from '../ui';
import { AgentInspector } from './AgentInspector';
import { ConversationFeed } from './ConversationFeed';
import { GameCanvas, type HoverInfo } from './GameCanvas';
import { Interventions } from './Interventions';
import { Survivors } from './Survivors';
import { InstancePanel, TeamGrid } from './TeamGrid';

type Tab = 'agent' | 'feed' | 'teams' | 'standings';
const ZOOMS: Array<{ label: string; value: number }> = [
  { label: 'Fit', value: 0 },
  { label: '1×', value: 1 },
  { label: '2×', value: 2 },
  { label: '3×', value: 3 },
];

/** The main spectator screen: world viewport + sidebar. Used by live runs and by replays. */
export function WorldView({ store, runId, header }: { store: WorldStoreLike; runId: string; header?: ReactNode }) {
  const state = useWorld(store);
  const [envId, setEnvId] = useState<string>(SOCIETY_ENVIRONMENT.id);
  const [selected, setSelected] = useState<string | null>(null);
  const [follow, setFollow] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0);
  const [tab, setTab] = useState<Tab>('feed');
  const [hover, setHover] = useState<HoverInfo | null>(null);

  // Keep the view on the followed agent when they move between environments.
  const followedEnv = follow ? state?.agents[follow]?.environmentId : undefined;
  useEffect(() => {
    if (followedEnv && followedEnv !== envId) setEnvId(followedEnv);
  }, [followedEnv, envId]);

  // An environment that no longer exists (e.g. a dissolved team's room) falls back to the society.
  useEffect(() => {
    if (!state) return;
    if (envId !== SOCIETY_ENVIRONMENT.id && !state.instances[envId]) setEnvId(SOCIETY_ENVIRONMENT.id);
  }, [state, state?.lastSeq, envId]);

  const instance = state?.instances[envId] ?? null;
  const envTabs = useMemo(() => {
    if (!state) return [];
    return Object.values(state.instances)
      .filter((i) => i.challengeNumber === state.currentChallenge && i.status !== 'evaluated')
      .map((i) => ({ id: i.environmentId, members: i.members }));
  }, [state, state?.lastSeq]);

  if (!state) return <Empty>Loading…</Empty>;
  const name = (id: string) => state.agents[id]?.displayName ?? id;

  const selectAgent = (id: string | null) => {
    setSelected(id);
    if (id) {
      setTab('agent');
      const env = state.agents[id]?.environmentId;
      if (env && env !== envId) setEnvId(env);
    } else if (follow) setFollow(null);
  };

  const hoverText = (() => {
    if (!hover) return null;
    if (hover.kind === 'agent') {
      const a = state.agents[hover.id];
      return a ? `${a.displayName} · ${a.activity.label ?? a.activity.kind}` : hover.label;
    }
    if (hover.kind === 'npc') {
      const npc = instance?.npcs[hover.id];
      return `${hover.label}${npc ? ` · ${npc.state}` : ''}${npc?.line ? ` — “${npc.line}”` : ''}`;
    }
    const summary = instance?.objectSummaries[hover.id];
    return `${hover.label}${summary ? ` — ${summary}` : ''}`;
  })();

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2">
      {header}
      <Interventions state={state} runId={runId} />
      <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row">
        <div className="pixel-panel relative min-h-[320px] min-w-0 flex-1 overflow-hidden p-0">
          <GameCanvas store={store} envId={envId} follow={follow} selected={selected} zoom={zoom} onSelectAgent={selectAgent} onHover={setHover} />
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start justify-between gap-2">
            <div className="pointer-events-auto flex min-w-0 gap-1 overflow-x-auto whitespace-nowrap pb-1 scroll-thin" role="tablist" aria-label="Environment">
              <button role="tab" aria-selected={envId === SOCIETY_ENVIRONMENT.id} onClick={() => (setFollow(null), setEnvId(SOCIETY_ENVIRONMENT.id))} className={`pixel-button px-2 py-1 text-xs ${envId === SOCIETY_ENVIRONMENT.id ? 'bg-amber text-ink' : 'bg-ink-2/90 text-cream'}`}>
                Society
              </button>
              {envTabs.map((t) => (
                <button key={t.id} role="tab" aria-selected={envId === t.id} onClick={() => (setFollow(null), setEnvId(t.id))} className={`pixel-button px-2 py-1 text-xs ${envId === t.id ? 'bg-amber text-ink' : 'bg-ink-2/90 text-cream'}`}>
                  {t.members.map((m) => name(m).split(' ')[0]).join(' & ')}
                </button>
              ))}
            </div>
            <div className="pointer-events-auto flex shrink-0 gap-1" role="group" aria-label="Zoom">
              {ZOOMS.map((z) => (
                <button key={z.label} onClick={() => setZoom(z.value)} aria-pressed={zoom === z.value} className={`pixel-button px-2 py-1 text-xs ${zoom === z.value ? 'bg-teal text-ink' : 'bg-ink-2/90 text-cream'}`}>
                  {z.label}
                </button>
              ))}
            </div>
          </div>
          {hover && hoverText && (
            <div className="pointer-events-none absolute z-10 max-w-72 rounded border-2 border-[#0e0c16] bg-ink-2/95 px-2 py-1 text-sm leading-tight shadow" style={{ left: Math.max(4, hover.x + 14), top: Math.max(4, hover.y + 14) }}>
              {hoverText}
            </div>
          )}
          {state.simulationMode === 'mock' && (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded bg-plum/90 px-2 py-0.5 text-xs font-semibold text-ink">Mock mode · rule-based decisions · no Claude tokens</div>
          )}
          {follow && (
            <div className="pointer-events-none absolute bottom-2 right-2 rounded bg-ink-2/90 px-2 py-0.5 text-xs">
              Following <span style={{ color: colorForAgent(follow) }}>{name(follow)}</span>
            </div>
          )}
        </div>
        <aside className="flex min-h-0 w-full shrink-0 flex-col lg:w-[400px]">
          <div className="mb-2 flex gap-1" role="tablist" aria-label="Sidebar">
            {(
              [
                ['agent', 'Agent'],
                ['feed', 'Feed'],
                ['teams', 'Teams'],
                ['standings', 'Standings'],
              ] as Array<[Tab, string]>
            ).map(([t, label]) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`pixel-button flex-1 px-2 py-1 text-xs ${tab === t ? 'bg-amber text-ink' : 'bg-ink-3 text-cream'}`}>
                {label}
              </button>
            ))}
          </div>
          <Panel className="min-h-0 flex-1 overflow-hidden">
            <div className="h-full min-h-0 overflow-y-auto pr-1 scroll-thin">
              {tab === 'agent' &&
                (selected ? (
                  <AgentInspector
                    runId={runId}
                    agentId={selected}
                    state={state}
                    following={follow === selected}
                    onFollow={(f) => setFollow(f ? selected : null)}
                    onClose={() => selectAgent(null)}
                    onSelectAgent={selectAgent}
                  />
                ) : (
                  <Empty>Click a character in the world (or in Standings) to inspect them.</Empty>
                ))}
              {tab === 'feed' && <ConversationFeed state={state} envId={envId} onSelectAgent={selectAgent} />}
              {tab === 'teams' && (
                <div className="space-y-3">
                  {instance && (
                    <Panel title={`Focused team · C${instance.challengeNumber}`}>
                      <InstancePanel state={state} instance={instance} onSelectAgent={selectAgent} />
                    </Panel>
                  )}
                  <TeamGrid state={state} simNow={() => store.simNow()} focusedEnv={envId} onFocus={(id) => (setFollow(null), setEnvId(id))} />
                </div>
              )}
              {tab === 'standings' && <Survivors state={state} selected={selected} onSelectAgent={selectAgent} />}
            </div>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
