'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ImportReport, ParticipantDetail, ParticipantSummary, PersonaTrait } from '@pixel/shared';
import { api, ApiFailure } from '@/lib/api';
import { AdminOnly, useAuth } from '@/components/auth';
import { Portrait } from '@/components/Portrait';
import { PageHeader } from '@/components/RunSelect';
import { Badge, Button, Empty, ErrorNote, Panel, inputClass } from '@/components/ui';

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function TraitList({ traits, onRemove }: { traits: PersonaTrait[]; onRemove?: (i: number) => void }) {
  return (
    <ul className="space-y-1.5">
      {traits.map((t, i) => (
        <li key={i} className="rounded bg-ink/60 px-2 py-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="sky">{t.dimension.replace(/_/g, ' ')}</Badge>
            <Badge tone={t.source === 'self_reported' ? 'moss' : 'plum'}>{t.source === 'self_reported' ? 'self-reported' : 'AI interpretation'}</Badge>
            <span className="text-sand/60">confidence {t.confidence}</span>
            {onRemove && (
              <button className="ml-auto text-coral hover:underline" onClick={() => onRemove(i)}>
                remove
              </button>
            )}
          </div>
          <p className="mt-0.5 text-sm text-cream">{t.statement}</p>
          {t.evidence.map((e, j) => (
            <p key={j} className="text-sm leading-tight text-sand/80">
              Q{e.questionNumber}: “{e.quote}”
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

function ParticipantPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<ParticipantDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ compactSummary: string; publicCapabilitySummary: string; workingStyle: string; traits: PersonaTrait[] } | null>(null);
  const load = useCallback(() => {
    api.participant(id).then(setD).catch(setError);
  }, [id]);
  useEffect(() => {
    setEdit(null);
    load();
  }, [load]);
  const act = async (p: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await p;
      load();
      onChanged();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  if (!d) return <ErrorNote error={error} />;
  const persona = d.persona;
  const p = d.participant;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Portrait spriteKey={d.character?.id ?? null} seedText={`participant:${p.id}`} size={56} label={p.alias} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{p.alias}</h2>
          <div className="flex flex-wrap gap-1">
            <Badge tone={p.status === 'active' ? 'moss' : 'ink'}>{p.status}</Badge>
            <Badge tone={p.consentGiven ? 'moss' : 'coral'}>{p.consentGiven ? 'consented' : 'no consent'}</Badge>
            {p.photoConsent && <Badge tone="sky">photo consent</Badge>}
            {persona && <Badge tone={persona.status === 'approved' ? 'amber' : 'plum'}>persona {persona.status} v{persona.version}</Badge>}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button tone="primary" disabled={busy} onClick={() => act(api.generatePersona(id, 'mock'))} title="Rule-based persona, zero tokens">
          Persona (mock)
        </Button>
        <Button tone="amber" disabled={busy} onClick={() => confirm('Generate this persona with Claude? This makes one paid request (a few cents at most).') && act(api.generatePersona(id, 'live'))}>
          Persona (Claude)
        </Button>
        {persona && persona.status !== 'approved' && (
          <Button tone="moss" disabled={busy} onClick={() => act(api.approvePersona(id))}>
            Approve persona
          </Button>
        )}
        <Button disabled={busy} onClick={() => act(api.activate(id, p.status !== 'active'))}>
          {p.status === 'active' ? 'Deactivate' : 'Activate'}
        </Button>
        <Button disabled={busy} onClick={() => api.exportParticipant(id).then((data) => download(`participant-${p.alias}.json`, data)).catch(setError)}>
          Export data
        </Button>
        <Button
          tone="danger"
          disabled={busy}
          onClick={() =>
            confirm(`Permanently erase ${p.alias}: answers, persona, photos and characters? This cannot be undone. Past run logs keep only the pseudonymous agent id.`) &&
            act(api.eraseParticipant(id))
          }
        >
          Erase
        </Button>
      </div>
      <ErrorNote error={error} />

      {persona && !edit && (
        <Panel title="Persona" actions={<Button onClick={() => setEdit({ compactSummary: persona.data.compactSummary, publicCapabilitySummary: persona.data.publicCapabilitySummary, workingStyle: persona.data.workingStyle, traits: persona.data.traits })}>Correct</Button>}>
          <p className="text-[11px] text-sand/60">{persona.data.disclaimer}</p>
          <p className="mt-2 text-sm leading-tight">{persona.data.compactSummary}</p>
          <p className="mt-2 text-sm">
            <span className="text-sand/70">Public summary:</span> {persona.data.publicCapabilitySummary}
          </p>
          <p className="text-sm">
            <span className="text-sand/70">Working style:</span> {persona.data.workingStyle}
          </p>
          <p className="mt-1 text-xs text-sand/60">
            Generated by {persona.generatedBy.mock ? 'mock rules' : persona.generatedBy.model} · prompt {persona.generatedBy.promptVersion}
            {persona.evidenceReport ? ` · ${persona.evidenceReport.verified} quotes verified, ${persona.evidenceReport.rejected.length} rejected` : ''}
          </p>
          {persona.data.unsupportedDimensions.length > 0 && <p className="text-xs text-sand/60">No evidence for: {persona.data.unsupportedDimensions.join(', ').replace(/_/g, ' ')}</p>}
          <div className="mt-2">
            <TraitList traits={persona.data.traits} />
          </div>
        </Panel>
      )}
      {persona && edit && (
        <Panel title="Correct persona" actions={<Button onClick={() => setEdit(null)}>Cancel</Button>}>
          <div className="space-y-2">
            {(['compactSummary', 'publicCapabilitySummary', 'workingStyle'] as const).map((k) => (
              <label key={k} className="block text-xs text-sand">
                {k === 'compactSummary' ? 'Identity summary (used in prompts)' : k === 'publicCapabilitySummary' ? 'Public summary (other agents see this)' : 'Working style'}
                <textarea value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} rows={k === 'compactSummary' ? 7 : 3} className={`${inputClass} mt-1 w-full`} />
              </label>
            ))}
            <TraitList traits={edit.traits} onRemove={(i) => setEdit({ ...edit, traits: edit.traits.filter((_, j) => j !== i) })} />
            <Button tone="moss" disabled={busy} onClick={() => act(api.correctPersona(id, edit).then(() => setEdit(null)))}>
              Save correction (evidence is re-verified)
            </Button>
          </div>
        </Panel>
      )}

      <Panel title="Questionnaire answers">
        <ol className="space-y-2">
          {d.responses.map((r) => (
            <li key={r.questionNumber} className="text-sm">
              <p className="text-sand/80">
                {r.questionNumber}. {r.questionText}
              </p>
              <p className="text-sm leading-tight">{r.answer}</p>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}

export default function ParticipantsPage() {
  const { role } = useAuth();
  const [list, setList] = useState<ParticipantSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api
      .participants()
      .then((l) => (setList(l), setError(null)))
      .catch((e) => {
        setList([]);
        setError(e instanceof ApiFailure && e.status === 401 ? null : e);
      });
  }, []);
  useEffect(load, [load, role]);

  if (role !== 'admin')
    return (
      <div className="p-4">
        <PageHeader title="Participants" />
        <Empty>Participant data is private. Sign in as the administrator to manage participants.</Empty>
      </div>
    );

  const run = async (p: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await p;
      load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-4">
      <PageHeader title="Participants">
        <label className="pixel-button cursor-pointer bg-teal px-3 py-1.5 text-sm font-semibold text-ink">
          Import CSV / XLSX
          <input
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void run(api.importParticipants(f).then(setReport));
            }}
          />
        </label>
        <Button disabled={busy} onClick={() => run(api.seedDemo())}>
          Load demo participants
        </Button>
        <Button tone="primary" disabled={busy} onClick={() => run(api.generateAllPersonas('mock'))}>
          All personas (mock)
        </Button>
        <Button tone="amber" disabled={busy} onClick={() => confirm('Generate every missing persona with Claude through the Batches API (about 50% cheaper, may take minutes)?') && run(api.generateAllPersonas('live', true))}>
          All personas (Claude, batch)
        </Button>
      </PageHeader>
      <ErrorNote error={error} />
      {report && (
        <Panel title={`Imported ${report.filename}`} className="mb-3" actions={<Button onClick={() => setReport(null)}>Dismiss</Button>}>
          <p className="text-sm">
            {report.rows} rows · {report.imported} imported · {report.skippedNoConsent} skipped (no consent) · {report.duplicates} duplicates · {report.errors.length} errors
          </p>
          {report.errors.map((e, i) => (
            <p key={i} className="text-xs text-coral">
              Row {e.row}: {e.message}
            </p>
          ))}
        </Panel>
      )}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,360px)_1fr]">
        <Panel title={`${list?.length ?? 0} participants`}>
          {!list ? (
            <Empty>Loading…</Empty>
          ) : list.length === 0 ? (
            <Empty>No participants yet. Import the Google Forms export or load the demo set.</Empty>
          ) : (
            <ul className="space-y-1">
              {list.map((p) => (
                <li key={p.id}>
                  <button onClick={() => setSelected(p.id)} className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-ink-3 ${selected === p.id ? 'bg-ink-3' : ''}`}>
                    <Portrait spriteKey={p.spriteUrl ? p.spriteUrl.match(/chr_[a-z0-9]+/)?.[0] ?? null : null} seedText={`participant:${p.id}`} size={32} label={p.alias} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.alias}</span>
                    <Badge tone={p.status === 'active' ? 'moss' : 'ink'}>{p.status}</Badge>
                    <Badge tone={p.personaStatus === 'approved' ? 'amber' : p.personaStatus ? 'plum' : 'ink'}>{p.personaStatus ?? 'no persona'}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <div>{selected ? <ParticipantPanel key={selected} id={selected} onChanged={load} /> : <Empty>Select a participant to review their persona and answers.</Empty>}</div>
      </div>
      <AdminOnly>
        <p className="mt-3 text-xs text-sand/60">
          Only participants who gave consent are imported. Personas are AI interpretations of self-reported answers, not validated personality measurements; every trait cites the answer it came from.
        </p>
      </AdminOnly>
    </div>
  );
}
