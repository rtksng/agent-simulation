'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { CostEstimate } from '@pixel/shared';
import { api, type RunRecordDto } from '@/lib/api';
import { AdminOnly, useAuth } from '../auth';
import { Badge, Button, Empty, ErrorNote, Field, Panel, inputClass, usd } from '../ui';

/** Lists runs and (for the administrator) creates new ones. Live runs show their cost estimate first. */
export function RunPicker() {
  const { role } = useAuth();
  const [runs, setRuns] = useState<RunRecordDto[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('Pixel Society');
  const [mode, setMode] = useState<'mock' | 'live'>('mock');
  const [preset, setPreset] = useState<'economy' | 'balanced' | 'research'>('balanced');
  const [runMode, setRunMode] = useState<'tournament' | 'non_elimination'>('tournament');
  const [challenges, setChallenges] = useState('1-15');
  const [budget, setBudget] = useState(50);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [estimate, setEstimate] = useState<CostEstimate | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    api.runs().then(setRuns).catch(setError);
  }, []);
  useEffect(load, [load, role]);

  const order = parseOrder(challenges);
  useEffect(() => {
    if (mode !== 'live' || !order) {
      setEstimate(null);
      return;
    }
    api.estimate(preset, order).then(setEstimate).catch(() => setEstimate(null));
  }, [mode, preset, challenges]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (!order) return;
    if (mode === 'live' && !confirm(`Start a LIVE run using Claude? Expected cost ${estimate ? usd(estimate.expected) : 'unknown'} (budget limit ${usd(budget)}).`)) return;
    setBusy(true);
    setError(null);
    try {
      const run = await api.createRun({ name, mode: runMode, preset, simulationMode: mode, seed, challengeOrder: order, budget: { tournamentUsd: budget }, allowFixture: mode === 'mock' });
      window.location.href = `/?run=${run.id}`;
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const seedDemo = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.seedDemo();
      setNotice(r.imported === 0 ? 'Demo participants are already loaded.' : `Demo participants: ${r.imported} imported, ${r.activated} activated, ${r.characters} characters created.`);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-4 p-4 md:grid-cols-[1fr_340px]">
      <Panel title="Runs" actions={<Button onClick={load}>Refresh</Button>}>
        {!runs ? (
          <Empty>Loading runs…</Empty>
        ) : runs.length === 0 ? (
          <Empty>No runs yet.{role === 'admin' ? ' Create one on the right.' : ' The administrator has not started a simulation.'}</Empty>
        ) : (
          <ul className="space-y-1.5">
            {runs.map((r) => (
              <li key={r.id}>
                <Link href={`/?run=${r.id}`} className="flex items-center gap-2 rounded bg-ink/60 px-2 py-1.5 hover:bg-ink-3">
                  <span className="min-w-0 flex-1 truncate font-semibold">{r.name}</span>
                  <Badge tone={r.simulationMode === 'mock' ? 'plum' : 'sky'}>{r.simulationMode}</Badge>
                  <Badge tone={r.status === 'running' ? 'moss' : r.status === 'completed' ? 'amber' : r.status === 'paused' ? 'coral' : 'ink'}>{r.status}</Badge>
                  <span className="text-xs text-sand/60">{new Date(r.createdAt).toLocaleString()}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <ErrorNote error={error} />
      </Panel>
      <AdminOnly fallback={<Panel title="Watching">Pick a run to watch. Only the administrator can create or control runs.</Panel>}>
        <Panel title="New run">
          <div className="flex flex-col gap-2">
            <Button tone="ghost" onClick={seedDemo} disabled={busy} title="Imports 14 fictional consenting participants with mock personas and characters">
              Load demo participants
            </Button>
            {notice && <p className="text-sm leading-tight text-moss">{notice}</p>}
            <Field label="Name">
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} maxLength={80} />
            </Field>
            <Field label="Decisions">
              <select value={mode} onChange={(e) => setMode(e.target.value as 'mock' | 'live')} className={inputClass}>
                <option value="mock">Mock (rule-based, zero tokens)</option>
                <option value="live">Live (Claude API, costs money)</option>
              </select>
            </Field>
            <Field label="Mode">
              <select value={runMode} onChange={(e) => setRunMode(e.target.value as 'tournament' | 'non_elimination')} className={inputClass}>
                <option value="tournament">Tournament (eliminations)</option>
                <option value="non_elimination">No eliminations</option>
              </select>
            </Field>
            <Field label="Model preset">
              <select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} className={inputClass}>
                <option value="economy">Economy</option>
                <option value="balanced">Balanced</option>
                <option value="research">Research</option>
              </select>
            </Field>
            <Field label="Challenges (e.g. 1-15 or 1,2,3)">
              <input value={challenges} onChange={(e) => setChallenges(e.target.value)} className={inputClass} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Budget (USD)">
                <input type="number" min={1} value={budget} onChange={(e) => setBudget(Number(e.target.value))} className={inputClass} />
              </Field>
              <Field label="Seed">
                <input type="number" min={0} value={seed} onChange={(e) => setSeed(Number(e.target.value))} className={inputClass} />
              </Field>
            </div>
            {mode === 'live' && (
              <p className="text-sm leading-tight text-amber">
                {estimate ? `Estimated cost: ${usd(estimate.low)} – ${usd(estimate.high)} (expected ${usd(estimate.expected)}).` : 'Estimating…'} Requests stop at the budget limit until you approve more.
              </p>
            )}
            <Button tone="moss" onClick={create} disabled={busy || !order || !name.trim()}>
              Create run
            </Button>
          </div>
        </Panel>
      </AdminOnly>
    </div>
  );
}

function parseOrder(text: string): number[] | null {
  const out: number[] = [];
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b > 15 || a > b) return null;
    for (let i = a; i <= b; i++) out.push(i);
  }
  return out.length ? out : null;
}
