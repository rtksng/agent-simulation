'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { api, type RunRecordDto } from '@/lib/api';
import { inputClass } from './ui';

/** The run a page is about, kept in `?run=` so links are shareable. Defaults to the newest run. */
export function useSelectedRun(): { runId: string | null; runs: RunRecordDto[] | null; setRunId: (id: string) => void } {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [runs, setRuns] = useState<RunRecordDto[] | null>(null);
  useEffect(() => {
    api.runs().then(setRuns).catch(() => setRuns([]));
  }, []);
  const fromUrl = params.get('run');
  const runId = fromUrl ?? runs?.[0]?.id ?? null;
  return { runId, runs, setRunId: (id) => router.replace(`${path}?run=${id}`) };
}

export function RunSelect({ runId, runs, onChange }: { runId: string | null; runs: RunRecordDto[] | null; onChange: (id: string) => void }) {
  if (!runs) return <span className="text-sm text-sand/60">Loading runs…</span>;
  if (runs.length === 0) return <span className="text-sm text-sand/60">No runs yet.</span>;
  return (
    <label className="flex items-center gap-2 text-xs uppercase tracking-wider text-sand">
      Run
      <select value={runId ?? ''} onChange={(e) => onChange(e.target.value)} className={`${inputClass} max-w-72 normal-case`}>
        {runs.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name} · {r.simulationMode} · {r.status}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PageHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold tracking-wide">{title}</h1>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
