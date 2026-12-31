'use client';

import { useMemo, useState } from 'react';
import type { WorldState } from '@pixel/sim-core';
import { colorForAgent } from '@/lib/environments';
import { Badge, Empty } from '../ui';

type Tab = 'talk' | 'proposals' | 'news';

/** Public conversations, proposals and announcements. Private text is redacted by the server for spectators. */
export function ConversationFeed({ state, envId, onSelectAgent }: { state: WorldState; envId: string; onSelectAgent: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>('talk');
  const name = (id: string) => state.agents[id]?.displayName ?? id;
  const messages = useMemo(() => state.messages.filter((m) => m.environmentId === envId || m.channel === 'announcement').slice(-80).reverse(), [state.messages, state.lastSeq, envId]);
  const proposals = useMemo(() => Object.values(state.proposals).sort((a, b) => b.createdSeq - a.createdSeq).slice(0, 60), [state.proposals, state.lastSeq]);
  const news = useMemo(() => [...state.announcements].reverse().slice(0, 60), [state.announcements, state.lastSeq]);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex gap-1" role="tablist">
        {(['talk', 'proposals', 'news'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded px-2 py-1 text-xs uppercase tracking-wider ${tab === t ? 'bg-amber text-ink' : 'bg-ink-3 text-sand'}`}>
            {t === 'talk' ? 'Conversations' : t === 'proposals' ? 'Proposals' : 'Announcements'}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1 scroll-thin">
        {tab === 'talk' &&
          (messages.length ? (
            messages.map((m) => (
              <div key={m.messageId} className="rounded bg-ink/60 px-2 py-1">
                <div className="flex items-center gap-1.5 text-xs">
                  <button className="font-semibold hover:underline" style={{ color: colorForAgent(m.from) }} onClick={() => onSelectAgent(m.from)}>
                    {name(m.from)}
                  </button>
                  <span className="text-sand/60">{m.channel === 'private' ? `→ ${m.to.map(name).join(', ')} (private)` : m.channel === 'team' ? '(team)' : m.channel === 'announcement' ? '(board)' : ''}</span>
                  {m.kind !== 'chat' && <Badge>{m.kind}</Badge>}
                </div>
                <p className="text-sm leading-tight text-cream">{m.text}</p>
              </div>
            ))
          ) : (
            <Empty>No conversations here yet.</Empty>
          ))}
        {tab === 'proposals' &&
          (proposals.length ? (
            proposals.map((p) => (
              <div key={p.proposalId} className="rounded bg-ink/60 px-2 py-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span style={{ color: colorForAgent(p.from) }}>{name(p.from)}</span>
                  <span className="text-sand/60">→</span>
                  <span style={{ color: colorForAgent(p.to) }}>{name(p.to)}</span>
                  <Badge tone={p.status === 'accepted' ? 'moss' : p.status === 'rejected' ? 'coral' : p.status === 'open' ? 'amber' : 'ink'}>{p.status}</Badge>
                  <span className="ml-auto text-sand/50">C{p.challengeNumber}</span>
                </div>
                {p.contribution !== '[private]' && <p className="text-sm leading-tight text-cream/90">“{p.contribution}”</p>}
              </div>
            ))
          ) : (
            <Empty>No proposals yet.</Empty>
          ))}
        {tab === 'news' &&
          (news.length ? (
            news.map((n) => (
              <div key={`${n.seq}`} className="rounded bg-ink/60 px-2 py-1">
                <Badge tone={n.kind === 'elimination' ? 'coral' : n.kind === 'challenge' ? 'amber' : n.kind === 'budget' ? 'rose' : 'ink'}>{n.kind}</Badge>
                <p className="text-sm leading-tight">{n.text}</p>
              </div>
            ))
          ) : (
            <Empty>Nothing announced yet.</Empty>
          ))}
      </div>
    </div>
  );
}
