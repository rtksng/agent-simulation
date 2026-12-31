'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { appearanceFromSeed } from '@pixel/character-assets';
import {
  ACCESSORIES,
  BOTTOM_STYLES,
  DEFAULT_APPEARANCE,
  EYE_COLORS,
  FACIAL_HAIR,
  GLASSES,
  HAIR_COLORS,
  HAIR_STYLES,
  SKIN_TONES,
  TOP_STYLES,
  type AppearanceDescriptor,
  type ParticipantSummary,
} from '@pixel/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth';
import { CharacterPreview } from '@/components/CharacterPreview';
import { PageHeader } from '@/components/RunSelect';
import { Badge, Button, Empty, ErrorNote, Field, Panel, inputClass } from '@/components/ui';

const ENUMS: Array<[keyof AppearanceDescriptor, readonly string[], string]> = [
  ['skinTone', SKIN_TONES, 'Skin tone'],
  ['hairStyle', HAIR_STYLES, 'Hair style'],
  ['hairColor', HAIR_COLORS, 'Hair colour'],
  ['eyeColor', EYE_COLORS, 'Eyes'],
  ['facialHair', FACIAL_HAIR, 'Facial hair'],
  ['glasses', GLASSES, 'Glasses'],
  ['topStyle', TOP_STYLES, 'Top'],
  ['bottomStyle', BOTTOM_STYLES, 'Bottom'],
  ['accessory', ACCESSORIES, 'Accessory'],
];
const COLORS: Array<[keyof AppearanceDescriptor, string]> = [
  ['topColor', 'Top colour'],
  ['bottomColor', 'Bottom colour'],
  ['shoeColor', 'Shoes'],
  ['accessoryColor', 'Accessory colour'],
];

/** Draw a rectangle on a locally loaded photo and send that crop (never the whole photo) to the server. */
function CropTool({ participants, onSuggestion }: { participants: ParticipantSummary[]; onSuggestion: (participantId: string, d: AppearanceDescriptor | null) => void }) {
  const [photo, setPhoto] = useState<{ id: string; url: string } | null>(null);
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const eligible = participants.filter((p) => p.photoConsent);

  const toNatural = (clientX: number, clientY: number) => {
    const img = imgRef.current!;
    const r = img.getBoundingClientRect();
    const sx = img.naturalWidth / r.width;
    const sy = img.naturalHeight / r.height;
    return { x: Math.max(0, Math.min(img.naturalWidth, (clientX - r.left) * sx)), y: Math.max(0, Math.min(img.naturalHeight, (clientY - r.top) * sy)) };
  };

  const assign = async () => {
    const img = imgRef.current;
    if (!img || !rect || !photo || !target) return;
    setError(null);
    const c = document.createElement('canvas');
    c.width = Math.round(rect.w);
    c.height = Math.round(rect.h);
    c.getContext('2d')!.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
    if (!blob) return;
    try {
      const r = await api.assignCrop(photo.id, target, { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) }, blob);
      setMessage(r.suggestedAppearance ? 'Crop saved; a suggested appearance was loaded into the editor for review.' : 'Crop saved. Set the appearance manually while looking at it.');
      onSuggestion(target, r.suggestedAppearance);
    } catch (e) {
      setError(e);
    }
  };

  const scale = imgRef.current ? imgRef.current.getBoundingClientRect().width / (imgRef.current.naturalWidth || 1) : 1;
  return (
    <Panel title="Photo crops (photo consent only)">
      <div className="flex flex-wrap items-center gap-2">
        <label className="pixel-button cursor-pointer bg-teal px-3 py-1.5 text-sm font-semibold text-ink">
          Upload photo
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setError(null);
              try {
                const up = await api.uploadPhoto(f, 'group');
                setPhoto({ id: up.id, url: URL.createObjectURL(f) });
                setRect(null);
              } catch (err) {
                setError(err);
              }
            }}
          />
        </label>
        <select value={target} onChange={(e) => setTarget(e.target.value)} className={inputClass} aria-label="Participant for this crop">
          <option value="">Choose participant…</option>
          {eligible.map((p) => (
            <option key={p.id} value={p.id}>
              {p.alias}
            </option>
          ))}
        </select>
        <Button tone="moss" disabled={!rect || !target || rect.w < 8 || rect.h < 8} onClick={assign}>
          Assign crop
        </Button>
      </div>
      {eligible.length === 0 && <p className="mt-1 text-xs text-sand/60">No participant has given photo consent, so photos cannot be used.</p>}
      {photo && (
        <div
          className="relative mt-2 inline-block max-w-full select-none"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            const p = toNatural(e.clientX, e.clientY);
            drag.current = p;
            setRect({ x: p.x, y: p.y, w: 0, h: 0 });
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const p = toNatural(e.clientX, e.clientY);
            const s = drag.current;
            setRect({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
          }}
          onPointerUp={() => (drag.current = null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={imgRef} src={photo.url} alt="Uploaded photo for cropping" className="max-h-[420px] max-w-full" draggable={false} />
          {rect && (
            <div className="pointer-events-none absolute border-2 border-amber bg-amber/10" style={{ left: rect.x * scale, top: rect.y * scale, width: rect.w * scale, height: rect.h * scale }} />
          )}
        </div>
      )}
      {message && <p className="mt-1 text-sm text-moss">{message}</p>}
      <ErrorNote error={error} />
      <p className="mt-1 text-xs text-sand/60">Photos stay private on the server. Only your crop is stored per participant, and it is used only to choose the look of the pixel character.</p>
    </Panel>
  );
}

export default function CharactersPage() {
  const { role } = useAuth();
  const [list, setList] = useState<ParticipantSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [descriptor, setDescriptor] = useState<AppearanceDescriptor>(DEFAULT_APPEARANCE);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api.participants().then(setList).catch(() => setList([]));
  }, []);
  useEffect(load, [load, role]);

  useEffect(() => {
    if (!selected) return;
    setSaved(null);
    api
      .participant(selected)
      .then((d) => setDescriptor(d.character?.descriptor ?? appearanceFromSeed(selected.split('').reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7))))
      .catch(setError);
  }, [selected]);

  if (role !== 'admin')
    return (
      <div className="p-4">
        <PageHeader title="Characters" />
        <Empty>Character setup is administrator-only. Spectators see characters in the world.</Empty>
      </div>
    );

  const set = <K extends keyof AppearanceDescriptor>(k: K, v: AppearanceDescriptor[K]) => setDescriptor((d) => ({ ...d, [k]: v }));
  const current = list.find((p) => p.id === selected);

  return (
    <div className="space-y-3 p-4">
      <PageHeader title="Characters" />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,300px)_1fr]">
        <Panel title="Participants">
          {list.length === 0 ? (
            <Empty>No participants yet.</Empty>
          ) : (
            <ul className="space-y-1">
              {list.map((p) => (
                <li key={p.id}>
                  <button onClick={() => setSelected(p.id)} className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-ink-3 ${selected === p.id ? 'bg-ink-3' : ''}`}>
                    <span className="min-w-0 flex-1 truncate">{p.alias}</span>
                    {p.hasCharacter ? <Badge tone="moss">character</Badge> : <Badge>none</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {selected && current ? (
          <Panel title={`${current.alias}'s character`}>
            <CharacterPreview descriptor={descriptor} />
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {ENUMS.map(([k, options, label]) => (
                <Field key={k} label={label}>
                  <select value={descriptor[k]} onChange={(e) => set(k, e.target.value as never)} className={inputClass}>
                    {options.map((o) => (
                      <option key={o} value={o}>
                        {o.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
              {COLORS.map(([k, label]) => (
                <Field key={k} label={label}>
                  <input type="color" value={descriptor[k]} onChange={(e) => set(k, e.target.value as never)} className="h-9 w-full cursor-pointer rounded border-2 border-[#0e0c16] bg-ink" />
                </Field>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button onClick={() => setDescriptor(appearanceFromSeed(Math.floor(Math.random() * 1e9)))}>Randomize</Button>
              <Button
                tone="moss"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    const c = await api.generateCharacter(selected, descriptor);
                    setSaved(`Saved as version ${c.version} and activated. New runs use this character.`);
                    load();
                  } catch (e) {
                    setError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Save & activate
              </Button>
            </div>
            {saved && <p className="mt-1 text-sm text-moss">{saved}</p>}
            <ErrorNote error={error} />
            <p className="mt-2 text-xs text-sand/60">Characters are composed procedurally from this description (no AI image generation). Assets are cached and never regenerated during a simulation.</p>
          </Panel>
        ) : (
          <Empty>Select a participant to design their character.</Empty>
        )}
      </div>
      <CropTool
        participants={list}
        onSuggestion={(pid, d) => {
          setSelected(pid);
          if (d) setTimeout(() => setDescriptor(d), 300);
        }}
      />
    </div>
  );
}
