'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { LiveRunStore } from '@/lib/world-store';
import { HudTopBar } from '@/components/world/HudTopBar';
import { RunPicker } from '@/components/world/RunPicker';
import { WorldView } from '@/components/world/WorldView';
import { useWorld } from '@/lib/world-store';
import { Empty } from '@/components/ui';

function LiveRun({ runId }: { runId: string }) {
  const [store, setStore] = useState<LiveRunStore | null>(null);
  useEffect(() => {
    const s = new LiveRunStore(runId);
    setStore(s);
    return () => s.dispose();
  }, [runId]);
  const state = useWorld(store);
  if (!store || !state) return <Empty>Connecting…</Empty>;
  return <WorldView store={store} runId={runId} header={<HudTopBar state={state} store={store} />} />;
}

function Home() {
  const params = useSearchParams();
  const runId = params.get('run');
  return runId ? <LiveRun key={runId} runId={runId} /> : <RunPicker />;
}

export default function Page() {
  return (
    <Suspense fallback={<Empty>Loading…</Empty>}>
      <Home />
    </Suspense>
  );
}
