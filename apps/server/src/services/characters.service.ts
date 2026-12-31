import { Inject, Injectable, Logger } from '@nestjs/common';
import { PNG } from 'pngjs';
import * as assets from '@pixel/character-assets';
import { AppearanceDescriptorSchema, DEFAULT_APPEARANCE, newId, spriteSheetLayout, stableStringify, contentHash, fnv1a, type AppearanceDescriptor, type CharacterAssetDto } from '@pixel/shared';
import { APP_CONFIG, type AppConfig } from '../config';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';
import type { CharacterRecord } from '../storage/types';
import { FilesService } from './files.service';
import { ApiError, notFound } from '../common/errors';

type PixelBufferLike = { width: number; height: number; data: Uint8ClampedArray };
interface Composer {
  composeCharacter(d: AppearanceDescriptor): { sheet: PixelBufferLike };
  composePortrait?(d: AppearanceDescriptor): PixelBufferLike;
  appearanceFromSeed?(seed: number): AppearanceDescriptor;
}

/** Characters are original pixel art composed from an editable appearance descriptor (never inferred behaviour). */
@Injectable()
export class CharactersService {
  private readonly logger = new Logger('Characters');

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORAGE) private readonly storage: StorageHolder,
    private readonly files: FilesService,
  ) {}

  private composer(): Composer | null {
    const c = assets as unknown as Partial<Composer>;
    return typeof c.composeCharacter === 'function' ? (c as Composer) : null;
  }

  get available(): boolean {
    return this.composer() !== null;
  }

  static encodePng(buf: PixelBufferLike): Buffer {
    const png = new PNG({ width: buf.width, height: buf.height });
    png.data = Buffer.from(buf.data.buffer, buf.data.byteOffset, buf.data.byteLength);
    return PNG.sync.write(png);
  }

  toDto(c: CharacterRecord): CharacterAssetDto {
    return {
      id: c.id,
      participantId: c.participantId,
      version: c.version,
      descriptor: c.descriptor,
      provider: c.provider,
      spriteUrl: `/api/characters/${c.id}/sprite.png`,
      portraitUrl: c.portraitKey ? `/api/characters/${c.id}/portrait.png` : null,
      active: c.active,
    };
  }

  defaultAppearance(participantId: string): AppearanceDescriptor {
    const c = this.composer();
    return c?.appearanceFromSeed ? c.appearanceFromSeed(fnv1a(participantId)) : DEFAULT_APPEARANCE;
  }

  /**
   * Compose (or reuse) a character for a descriptor. Assets are cached by descriptor hash and never regenerated
   * during simulation.
   */
  async create(participantId: string, descriptorInput: unknown, opts: { activate?: boolean; provider?: string } = {}): Promise<CharacterAssetDto> {
    const descriptor = AppearanceDescriptorSchema.parse(descriptorInput);
    const composer = this.composer();
    if (!composer) throw new ApiError('CONFLICT', 'The character composer is not available in this build yet', 409);
    const repo = this.storage.current.repo;
    const hash = contentHash(stableStringify(descriptor));
    const existing = (await repo.characters(participantId)).find((c) => c.descriptorHash === hash);
    if (existing) {
      if (opts.activate) await repo.setActiveCharacter(participantId, existing.id);
      return this.toDto({ ...existing, active: opts.activate ? true : existing.active });
    }
    const { sheet } = composer.composeCharacter(descriptor);
    const id = newId('chr');
    const spriteKey = `sprites/${id}.png`;
    await this.files.write('public', spriteKey, CharactersService.encodePng(sheet));
    let portraitKey: string | null = null;
    if (composer.composePortrait) {
      portraitKey = `sprites/${id}-portrait.png`;
      await this.files.write('public', portraitKey, CharactersService.encodePng(composer.composePortrait(descriptor)));
    }
    const versions = await repo.characters(participantId);
    const layout = spriteSheetLayout();
    const record: CharacterRecord = {
      id,
      participantId,
      version: versions.length + 1,
      descriptor,
      descriptorHash: hash,
      provider: opts.provider ?? 'procedural',
      spriteKey,
      sheetMeta: { frameWidth: 32, frameHeight: 32, columns: layout.columns, rows: layout.rows, width: layout.width, height: layout.height },
      portraitKey,
      active: false,
      createdAt: new Date().toISOString(),
    };
    await repo.saveCharacter(record);
    if (opts.activate || versions.every((v) => !v.active)) await repo.setActiveCharacter(participantId, id);
    return this.toDto({ ...record, active: opts.activate || versions.every((v) => !v.active) });
  }

  /**
   * Optional external image-generation provider (never Claude): sends the consented portrait crop and receives a
   * suggested appearance descriptor. The administrator reviews it before a character is composed.
   */
  async suggestFromPhoto(png: Buffer): Promise<AppearanceDescriptor | null> {
    if (this.config.IMAGE_PROVIDER !== 'http' || !this.config.IMAGE_PROVIDER_URL) return null;
    const form = new FormData();
    form.append('image', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'portrait.png');
    form.append('style', 'cute chibi 32px pixel-art character; describe visible appearance only');
    const res = await fetch(this.config.IMAGE_PROVIDER_URL, {
      method: 'POST',
      headers: this.config.IMAGE_PROVIDER_API_KEY ? { Authorization: `Bearer ${this.config.IMAGE_PROVIDER_API_KEY}` } : {},
      body: form,
    });
    if (!res.ok) {
      this.logger.warn(`Image provider returned ${res.status}`);
      return null;
    }
    const body = (await res.json()) as { descriptor?: unknown };
    const parsed = AppearanceDescriptorSchema.safeParse(body.descriptor);
    return parsed.success ? parsed.data : null;
  }

  async activate(participantId: string, assetId: string): Promise<CharacterAssetDto> {
    const c = await this.storage.current.repo.getCharacter(assetId);
    if (!c || c.participantId !== participantId) throw notFound('Character');
    await this.storage.current.repo.setActiveCharacter(participantId, assetId);
    return this.toDto({ ...c, active: true });
  }

  async active(participantId: string): Promise<CharacterRecord | null> {
    return (await this.storage.current.repo.characters(participantId)).find((c) => c.active) ?? null;
  }

  async file(assetId: string, kind: 'sprite' | 'portrait'): Promise<Buffer> {
    const c = await this.storage.current.repo.getCharacter(assetId);
    const key = kind === 'sprite' ? c?.spriteKey : c?.portraitKey;
    if (!c || !key) throw notFound('Character image');
    const data = await this.files.read('public', key);
    if (!data) throw notFound('Character image');
    return data;
  }

  async meta(assetId: string) {
    const c = await this.storage.current.repo.getCharacter(assetId);
    if (!c) throw notFound('Character');
    return { ...c.sheetMeta, descriptor: c.descriptor };
  }
}
