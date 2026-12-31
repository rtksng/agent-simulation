import fs from 'node:fs';
import path from 'node:path';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  GeneratedPersonaSchema,
  newId,
  PERSONA_DISCLAIMER,
  type GeneratedPersona,
  type ImportReport,
  type ParticipantDetail,
  type ParticipantSummary,
  type PersonaRecord,
  type Preset,
} from '@pixel/shared';
import { generatePersona, generatePersonasBatch, importQuestionnaire, verifyEvidence, PERSONA_PROMPT_VERSION, type PersonaResult } from '@pixel/persona-engine';
import type { RuntimeParticipant } from '@pixel/simulation';
import { APP_CONFIG, type AppConfig } from '../config';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';
import type { ParticipantRecord } from '../storage/types';
import { ApiError, conflict, notFound } from '../common/errors';
import { AuditService } from './audit.service';
import { CharactersService } from './characters.service';
import { FilesService } from './files.service';
import { GatewayService, type GatewayMode } from './gateway.service';

/** Participants, questionnaire responses, personas, consent and activation (spec §4). */
@Injectable()
export class ParticipantsService {
  private readonly logger = new Logger('Participants');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORAGE) private readonly storage: StorageHolder,
    private readonly gateways: GatewayService,
    private readonly audit: AuditService,
    private readonly characters: CharactersService,
    private readonly files: FilesService,
  ) {}

  private get repo() {
    return this.storage.current.repo;
  }

  async import(file: { name: string; data: Buffer }, actor: string): Promise<ImportReport> {
    const result = await importQuestionnaire({ name: file.name, data: file.data });
    // Skip people already imported earlier (same name and same answers), so re-importing a file or loading the
    // demo set twice never creates duplicate participants.
    const known = new Set<string>();
    for (const p of await this.repo.listParticipants()) {
      if (p.status !== 'erased') known.add(ParticipantsService.fingerprint(p.alias, await this.repo.responses(p.id)));
    }
    const fresh = result.participants.filter((p) => !known.has(ParticipantsService.fingerprint(p.alias, p.answers)));
    const alreadyImported = result.participants.length - fresh.length;
    const batchId = newId('imp');
    const now = new Date().toISOString();
    const items = fresh.map((p) => {
      const id = newId('par');
      const participant: ParticipantRecord = {
        id,
        alias: p.alias,
        consentGiven: true,
        consentText: p.consentText,
        consentAt: now,
        photoConsent: p.photoConsent,
        status: 'imported',
        importBatchId: batchId,
        createdAt: now,
        updatedAt: now,
      };
      return { participant, responses: p.answers.map((a) => ({ ...a, participantId: id, rawRow: p.rawRow })) };
    });
    await this.repo.saveImport(
      { id: batchId, filename: file.name, format: result.format, rowCount: result.rows, importedCount: items.length, skippedNoConsent: result.skippedNoConsent, errors: result.errors, createdAt: now },
      items,
    );
    await this.audit.log(actor, 'participants.import', batchId, { filename: file.name, imported: items.length, skippedNoConsent: result.skippedNoConsent });
    return {
      batchId,
      filename: file.name,
      rows: result.rows,
      imported: items.length,
      skippedNoConsent: result.skippedNoConsent,
      duplicates: result.duplicates + alreadyImported,
      errors: [
        ...result.errors,
        ...result.warnings.map((w) => ({ row: 0, message: w })),
        ...(alreadyImported ? [{ row: 0, message: `${alreadyImported} participant(s) were already imported and were skipped.` }] : []),
      ],
      participants: await Promise.all(items.map((i) => this.summary(i.participant))),
      questions: result.questions,
    };
  }

  /** Identity of an imported person: name plus answers, ignoring case and whitespace. */
  private static fingerprint(alias: string, answers: ReadonlyArray<{ questionNumber: number; answer: string }>): string {
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    return [norm(alias), ...[...answers].sort((a, b) => a.questionNumber - b.questionNumber).map((a) => `${a.questionNumber}:${norm(a.answer)}`)].join('|');
  }

  async summary(p: ParticipantRecord): Promise<ParticipantSummary> {
    const persona = await this.repo.latestPersona(p.id);
    const active = await this.characters.active(p.id);
    return {
      id: p.id,
      alias: p.alias,
      consentGiven: p.consentGiven,
      photoConsent: p.photoConsent,
      status: p.status,
      personaStatus: persona?.status ?? null,
      hasCharacter: !!active,
      spriteUrl: active ? `/api/characters/${active.id}/sprite.png` : null,
    };
  }

  async list(): Promise<ParticipantSummary[]> {
    return Promise.all((await this.repo.listParticipants()).filter((p) => p.status !== 'erased').map((p) => this.summary(p)));
  }

  async require(id: string): Promise<ParticipantRecord> {
    const p = await this.repo.getParticipant(id);
    if (!p || p.status === 'erased') throw notFound('Participant');
    return p;
  }

  async detail(id: string): Promise<ParticipantDetail> {
    const p = await this.require(id);
    const crops = await this.repo.cropsFor(id);
    const active = await this.characters.active(id);
    return {
      participant: { ...(await this.summary(p)), createdAt: p.createdAt },
      responses: (await this.repo.responses(id)).map((r) => ({ questionNumber: r.questionNumber, questionText: r.questionText, answer: r.answer })),
      persona: await this.repo.latestPersona(id),
      character: active ? this.characters.toDto(active) : null,
      photoUrl: crops.length && p.photoConsent ? `/api/participants/${id}/photo` : null,
    };
  }

  async patch(id: string, patch: { alias?: string; photoConsent?: boolean }, actor: string) {
    await this.require(id);
    await this.repo.updateParticipant(id, patch);
    await this.audit.log(actor, 'participants.update', id, patch);
    return this.detail(id);
  }

  private async storePersona(p: ParticipantRecord, r: PersonaResult, status: PersonaRecord['status']): Promise<PersonaRecord> {
    if (!r.ok || !r.persona) throw new ApiError('CONFLICT', `Persona generation failed: ${r.error ?? 'unknown error'}`, 409);
    const prev = await this.repo.latestPersona(p.id);
    const record: PersonaRecord = {
      id: newId('per'),
      participantId: p.id,
      version: (prev?.version ?? 0) + 1,
      status,
      data: r.persona,
      generatedBy: { model: r.model ?? 'unknown', promptVersion: PERSONA_PROMPT_VERSION, mock: !!r.mock },
      evidenceReport: r.report,
      createdAt: new Date().toISOString(),
    };
    await this.repo.savePersona(record);
    await this.repo.updateParticipant(p.id, { status: 'persona_draft' });
    return record;
  }

  async generatePersona(id: string, actor: string, opts: { mode?: GatewayMode; preset?: Preset } = {}): Promise<PersonaRecord> {
    const p = await this.require(id);
    const answers = await this.repo.responses(id);
    const r = await generatePersona(this.gateways.gateway(opts.mode ?? this.gateways.defaultMode()), { participantId: id, alias: p.alias, answers }, { preset: opts.preset, regenerate: `v${Date.now()}` });
    const rec = await this.storePersona(p, r, 'draft');
    await this.audit.log(actor, 'persona.generate', id, { model: rec.generatedBy.model, mock: rec.generatedBy.mock });
    return rec;
  }

  /** Generate personas for every participant without one (Message Batches API in live mode). */
  async generateAll(actor: string, opts: { mode?: GatewayMode; batch?: boolean } = {}): Promise<{ generated: number; failed: number }> {
    const mode = opts.mode ?? this.gateways.defaultMode();
    const pending: ParticipantRecord[] = [];
    for (const p of await this.repo.listParticipants()) if (p.status !== 'erased' && !(await this.repo.latestPersona(p.id))) pending.push(p);
    const inputs = await Promise.all(pending.map(async (p) => ({ participantId: p.id, alias: p.alias, answers: await this.repo.responses(p.id) })));
    const results = opts.batch && mode === 'live' ? await generatePersonasBatch(this.gateways.gateway(mode), inputs) : await Promise.all(inputs.map((i) => generatePersona(this.gateways.gateway(mode), i)));
    let generated = 0;
    for (let i = 0; i < pending.length; i++) {
      if (results[i]?.ok) {
        await this.storePersona(pending[i]!, results[i]!, 'draft');
        generated++;
      }
    }
    await this.audit.log(actor, 'persona.generate_all', null, { generated, failed: pending.length - generated, batch: !!opts.batch });
    return { generated, failed: pending.length - generated };
  }

  /** Save reviewer corrections as a new persona version (evidence is re-verified against the original answers). */
  async correctPersona(id: string, correction: unknown, actor: string): Promise<PersonaRecord> {
    const p = await this.require(id);
    const prev = await this.repo.latestPersona(id);
    if (!prev) throw conflict('Generate a persona first');
    const merged = GeneratedPersonaSchema.parse({ ...prev.data, ...(correction as object) });
    const { persona, report } = verifyEvidence(merged as GeneratedPersona, await this.repo.responses(id));
    const record: PersonaRecord = {
      id: newId('per'),
      participantId: id,
      version: prev.version + 1,
      status: 'reviewed',
      data: { ...persona, alias: p.alias, disclaimer: PERSONA_DISCLAIMER },
      generatedBy: { ...prev.generatedBy },
      evidenceReport: report,
      createdAt: new Date().toISOString(),
    };
    await this.repo.savePersona(record);
    await this.repo.updateParticipant(id, { status: 'persona_review' });
    await this.audit.log(actor, 'persona.correct', id, { version: record.version, rejectedEvidence: report.rejected.length });
    return record;
  }

  async approvePersona(id: string, actor: string): Promise<PersonaRecord> {
    await this.require(id);
    const prev = await this.repo.latestPersona(id);
    if (!prev) throw conflict('Generate a persona first');
    const record: PersonaRecord = { ...prev, id: newId('per'), version: prev.version + 1, status: 'approved', createdAt: new Date().toISOString() };
    await this.repo.savePersona(record);
    await this.repo.updateParticipant(id, { status: 'persona_approved' });
    await this.audit.log(actor, 'persona.approve', id, { version: record.version });
    return record;
  }

  async setActive(id: string, active: boolean, actor: string) {
    const p = await this.require(id);
    if (active) {
      if (!p.consentGiven) throw conflict('Only participants who consented can be activated');
      const persona = await this.repo.latestPersona(id);
      if (persona?.status !== 'approved') throw conflict('Approve the persona before activation');
    }
    await this.repo.updateParticipant(id, { status: active ? 'active' : 'inactive' });
    await this.audit.log(actor, active ? 'participants.activate' : 'participants.deactivate', id);
    return this.detail(id);
  }

  async exportData(id: string, actor: string) {
    const detail = await this.detail(id);
    const raw = await this.repo.responses(id);
    await this.audit.log(actor, 'participants.export', id);
    return { exportedAt: new Date().toISOString(), ...detail, originalRows: raw.length ? raw[0]!.rawRow : null, notice: 'Simulated agents only; not an assessment of the participant.' };
  }

  async erase(id: string, actor: string) {
    await this.require(id);
    const { photoKeys, spriteKeys } = await this.repo.erase(id);
    await this.files.remove('private', photoKeys);
    await this.files.remove('public', spriteKeys);
    await this.audit.log(actor, 'participants.erase', id, { photos: photoKeys.length, sprites: spriteKeys.length });
    return { erased: true };
  }

  /** Participants eligible for a run: consented, approved persona, active. */
  async runtimeParticipants(): Promise<RuntimeParticipant[]> {
    const out: RuntimeParticipant[] = [];
    for (const p of await this.repo.listParticipants()) {
      if (p.status !== 'active' || !p.consentGiven) continue;
      const persona = await this.repo.latestPersona(p.id);
      if (persona?.status !== 'approved') continue;
      const ch = await this.characters.active(p.id);
      out.push({
        agentId: `agt_${p.id.slice(4, 14)}`,
        participantId: p.id,
        displayName: p.alias,
        spriteKey: ch ? ch.id : `participant:${p.id}`,
        persona: { compactSummary: persona.data.compactSummary, publicCapabilitySummary: persona.data.publicCapabilitySummary, workingStyle: persona.data.workingStyle },
      });
    }
    return out;
  }

  /**
   * One-click demo: import the fictional dataset (data/demo/participants.csv), generate mock personas (zero tokens),
   * approve and activate them, and compose their characters.
   */
  async seedDemo(actor: string): Promise<{ imported: number; activated: number; characters: number }> {
    const csvPath = path.join(this.config.repoRoot, 'data', 'demo', 'participants.csv');
    if (!fs.existsSync(csvPath)) throw conflict('Demo dataset not found at data/demo/participants.csv');
    const report = await this.import({ name: 'participants.csv', data: fs.readFileSync(csvPath) }, actor);
    let activated = 0;
    let chars = 0;
    for (const s of report.participants) {
      await this.generatePersona(s.id, actor, { mode: 'mock' });
      await this.approvePersona(s.id, actor);
      if (this.characters.available) {
        await this.characters.create(s.id, this.characters.defaultAppearance(s.id), { activate: true });
        chars++;
      }
      await this.setActive(s.id, true, actor);
      activated++;
    }
    await this.audit.log(actor, 'demo.seed', null, { imported: report.imported, activated, characters: chars });
    return { imported: report.imported, activated, characters: chars };
  }
}
