'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import type { SimulationEvent } from '@pixel/shared';
import { api } from '@/lib/api';
import { ReplayStore, useWorld } from '@/lib/world-store';
import { WorldView } from '@/components/world/WorldView';
import { RunSelect, useSelectedRun } from '@/components/RunSelect';
import { Button, Empty, ErrorNote } from '@/components/ui';

function fmt(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m ${String(s % 60).padStart(2, '0')}s`;
}

/** Zero-token replay: loads the stored event log once and folds it locally. Never contacts Claude. */
function ReplayControls({ store, events }: { store: ReplayStore; events: SimulationEvent[] }) {
  useWorld(store);
  const markers = useMemo(
    () =>
      events
        .map((e, i) => ({ e, i }))
        .filter(({ e }) => e.type === 'challenge.announced')
        .map(({ e, i }) => ({ index: i, label: `C${(e.payload as { challengeNumber: number }).challengeNumber}` })),
    [events],
  );
  return (
    <div className="pixel-panel flex flex-wrap items-center gap-2 px-3 py-2">
      <span className="rounded bg-sky px-1.5 py-0.5 text-xs font-semibold text-ink">REPLAY · no tokens</span>
      <Button tone={store.playing ? 'amber' : 'moss'} onClick={() => (store.playing ? store.pause() : store.play())}>
        {store.playing ? 'Pause' : store.position >= store.length ? 'Ended' : 'Play'}
      </Button>
      <Button onClick={() => (store.pause(), store.reset())}>Restart</Button>
      <select aria-label="Replay speed" className="pixel-button bg-ink-3 px-2 py-1.5 text-sm" value={store.speed} onChange={(e) => (store.speed = Number(e.target.value))}>
        {[1, 4, 16, 64, 256].map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      <input
        type="range"
        min={0}
        max={store.length}
        value={store.position}
        onChange={(e) => store.seek(Number(e.target.value))}
        className="min-w-40 flex-1 accent-amber"
        aria-label="Replay position"
      />
      <span className="text-sm">
        {store.position}/{store.length} · {fmt(store.simNow())}
      </span>
      <div className="flex flex-wrap gap-1">
        {markers.map((m) => (
          <button key={m.index} onClick={() => store.seek(m.index)} className="rounded bg-ink-3 px-1.5 py-0.5 text-xs hover:bg-amber hover:text-ink" title="Jump to this challenge's announcement">
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Replay() {
  const { runId, runs, setRunId } = useSelectedRun();
  const [store, setStore] = useState<ReplayStore | null>(null);
  const [events, setEvents] = useState<SimulationEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    const s = new ReplayStore(runId);
    setStore(null);
    setLoading(true);
    setError(null);
    (async () => {
      const all: SimulationEvent[] = [];
      let from = 1;
      for (;;) {
        // Pages hold up to 2000 stored events; spectators receive them redacted (some may be dropped).
        const page = await api.events(runId, from, 2000);
        all.push(...page.events);
        if (page.nextSeq > page.lastSeq || page.nextSeq <= from) break;
        from = page.nextSeq;
      }
      if (cancelled) return;
      s.load(all);
      setEvents(all);
      setStore(s);
    })()
      .catch((e) => !cancelled && setError(e))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
      s.pause();
    };
  }, [runId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-3 pt-2">
        <RunSelect runId={runId} runs={runs} onChange={setRunId} />
        {loading && <span className="text-sm text-sand/70">Loading the event log…</span>}
      </div>
      <ErrorNote error={error} />
      {store && runId ? (
        <div className="min-h-0 flex-1">
          <WorldView key={runId} store={store} runId={runId} header={<ReplayControls store={store} events={events} />} />
        </div>
      ) : (
        !loading && <Empty>{runs?.length === 0 ? 'No recorded runs yet.' : 'Choose a run to replay.'}</Empty>
      )}
    </div>
  );
}

export default function ReplayPage() {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Replay />
    </Suspense>
  );
}
