'use client';

import { DIMENSIONS, DIMENSION_LABELS } from '@pixel/shared';
import { SOCIETY_ENVIRONMENT } from '@pixel/challenge-engine';
import type { InstanceView, WorldState } from '@pixel/sim-core';
import { colorForAgent } from '@/lib/environments';
import { useTicker } from '@/lib/world-store';
import { Badge, Empty } from '../ui';
import { MiniMap } from './MiniMap';

function ProgressBar({ value }: { value: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="h-1.5 w-full overflow-hidden rounded bg-ink" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full bg-teal" style={{ width: `${pct}%` }} />
    </div>
  );
}

function statusTone(s: InstanceView['status']) {
  return s === 'running' ? 'moss' : s === 'evaluated' ? 'amber' : s === 'completed' ? 'sky' : 'ink';
}

/** Every team's challenge environment at once; click one to focus it in the main view. */
export function TeamGrid({ state, simNow: getSimNow, focusedEnv, onFocus }: { state: WorldState; simNow: () => number; focusedEnv: string; onFocus: (envId: string) => void }) {
  // Only this panel needs a clock tick (moving dots); the rest of the page re-renders on events.
  useTicker(400);
  const simNow = getSimNow();
  const name = (id: string) => state.agents[id]?.displayName ?? id;
  const instances = Object.values(state.instances)
    .filter((i) => i.challengeNumber === state.currentChallenge)
    .sort((a, b) => a.instanceId.localeCompare(b.instanceId));
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <button
        onClick={() => onFocus(SOCIETY_ENVIRONMENT.id)}
        className={`pixel-panel flex flex-col gap-1 p-2 text-left ${focusedEnv === SOCIETY_ENVIRONMENT.id ? 'outline-2 outline-amber' : ''}`}
      >
        <MiniMap state={state} envId={SOCIETY_ENVIRONMENT.id} simNow={simNow} scale={4} />
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold">{SOCIETY_ENVIRONMENT.name}</span>
          <span className="text-sand/70">{Object.values(state.agents).filter((a) => a.environmentId === SOCIETY_ENVIRONMENT.id).length} here</span>
        </div>
      </button>
      {instances.map((inst) => (
        <button key={inst.instanceId} onClick={() => onFocus(inst.environmentId)} className={`pixel-panel flex flex-col gap-1 p-2 text-left ${focusedEnv === inst.environmentId ? 'outline-2 outline-amber' : ''}`}>
          <MiniMap state={state} envId={inst.environmentId} simNow={simNow} scale={4} />
          <div className="flex items-center gap-1 text-xs">
            {inst.members.map((m, i) => (
              <span key={m} style={{ color: colorForAgent(m) }} className="truncate font-semibold">
                {name(m)}
                {i === 0 ? ' &' : ''}
              </span>
            ))}
            <span className="ml-auto">
              <Badge tone={statusTone(inst.status)}>{inst.evaluation ? inst.evaluation.total.toFixed(1) : inst.status}</Badge>
            </span>
          </div>
          <ProgressBar value={inst.progress} />
        </button>
      ))}
      {instances.length === 0 && <Empty>No team environments are open right now.</Empty>}
    </div>
  );
}

/** Focused team view: roles, progress, milestones, object states, artifact and evaluation. */
export function InstancePanel({ state, instance, onSelectAgent }: { state: WorldState; instance: InstanceView; onSelectAgent: (id: string) => void }) {
  const name = (id: string) => state.agents[id]?.displayName ?? id;
  const objects = Object.entries(instance.objectSummaries);
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(instance.status)}>{instance.status}</Badge>
        {instance.members.map((m) => (
          <button key={m} onClick={() => onSelectAgent(m)} className="text-sm font-semibold hover:underline" style={{ color: colorForAgent(m) }}>
            {name(m)}
            {instance.roles[m] ? <span className="font-normal text-sand/70"> ({instance.roles[m]})</span> : null}
          </button>
        ))}
      </div>
      <ProgressBar value={instance.progress} />
      {instance.milestones.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {instance.milestones.map((m) => (
            <li key={m}>
              <Badge tone="moss">{m}</Badge>
            </li>
          ))}
        </ul>
      )}
      {objects.length > 0 && (
        <div>
          <h3 className="mb-1 text-[11px] uppercase tracking-wider text-sand/80">Objects</h3>
          <ul className="space-y-0.5">
            {objects.map(([id, summary]) => (
              <li key={id} className="text-sm leading-tight">
                <span className="text-amber">{id.replace(/_/g, ' ')}</span>: {summary}
              </li>
            ))}
          </ul>
        </div>
      )}
      {instance.artifact && (
        <p className="text-xs">
          Deliverable: <Badge tone={instance.artifact.status === 'confirmed' ? 'moss' : 'amber'}>{instance.artifact.status}</Badge> by {name(instance.artifact.by)}
        </p>
      )}
      {instance.completionReason && <p className="text-xs text-sand/70">Finished: {instance.completionReason}</p>}
      {instance.evaluation && (
        <div>
          <h3 className="mb-1 text-[11px] uppercase tracking-wider text-sand/80">Evaluation {instance.evaluation.mock ? '(mock)' : ''}</h3>
          <table className="w-full text-xs">
            <tbody>
              {DIMENSIONS.map((d) => (
                <tr key={d}>
                  <td className="text-sand/80">{DIMENSION_LABELS[d]}</td>
                  <td className="text-right text-sm">{instance.evaluation!.dimensions[d]?.toFixed(1)}</td>
                </tr>
              ))}
              <tr className="border-t border-ink-3">
                <td className="font-semibold">Total</td>
                <td className="text-right text-sm text-amber">{instance.evaluation.total.toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-1 text-sm leading-tight text-cream/80">{instance.evaluation.summary}</p>
        </div>
      )}
    </div>
  );
}
