import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AppearanceRequestSchema, newId, PatchParticipantRequestSchema, PresetSchema } from '@pixel/shared';
import { AdminGuard } from '../common/auth';
import { ApiError, notFound, parseBody } from '../common/errors';
import { ParticipantsService } from '../services/participants.service';
import { CharactersService } from '../services/characters.service';
import { FilesService, imageSize, sniffImage } from '../services/files.service';
import { AuditService } from '../services/audit.service';
import { Inject } from '@nestjs/common';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';

const MAX_UPLOAD = 15 * 1024 * 1024;
const GenerateSchema = z.object({ mode: z.enum(['mock', 'live']).optional(), preset: PresetSchema.optional() });
const GenerateAllSchema = z.object({ mode: z.enum(['mock', 'live']).optional(), batch: z.boolean().optional() });
const CropSchema = z.object({ participantId: z.string(), rect: z.string() });

@Controller()
@UseGuards(AdminGuard)
export class ParticipantsController {
  constructor(
    private readonly participants: ParticipantsService,
    private readonly characters: CharactersService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    @Inject(STORAGE) private readonly storage: StorageHolder,
  ) {}

  @Post('participants/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  import(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new ApiError('VALIDATION_FAILED', 'Upload a CSV or XLSX file in the "file" field', 400);
    if (!/\.(csv|xlsx)$/i.test(file.originalname)) throw new ApiError('VALIDATION_FAILED', 'Only .csv and .xlsx files are supported', 400);
    return this.participants.import({ name: file.originalname, data: file.buffer }, 'admin');
  }

  @Post('demo/seed')
  seedDemo() {
    return this.participants.seedDemo('admin');
  }

  @Get('participants')
  list() {
    return this.participants.list();
  }

  @Get('participants/:id')
  detail(@Param('id') id: string) {
    return this.participants.detail(id);
  }

  @Patch('participants/:id')
  patch(@Param('id') id: string, @Body() body: unknown) {
    return this.participants.patch(id, parseBody(PatchParticipantRequestSchema, body), 'admin');
  }

  @Post('participants/:id/persona/generate')
  generate(@Param('id') id: string, @Body() body: unknown) {
    const b = parseBody(GenerateSchema, body ?? {});
    return this.participants.generatePersona(id, 'admin', { mode: b.mode, preset: b.preset });
  }

  @Post('personas/generate-all')
  generateAll(@Body() body: unknown) {
    const b = parseBody(GenerateAllSchema, body ?? {});
    return this.participants.generateAll('admin', b);
  }

  @Get('participants/:id/persona')
  async persona(@Param('id') id: string) {
    return (await this.participants.detail(id)).persona;
  }

  @Put('participants/:id/persona')
  correct(@Param('id') id: string, @Body() body: unknown) {
    return this.participants.correctPersona(id, body, 'admin');
  }

  @Post('participants/:id/persona/approve')
  approve(@Param('id') id: string) {
    return this.participants.approvePersona(id, 'admin');
  }

  @Post('participants/:id/activate')
  activate(@Param('id') id: string) {
    return this.participants.setActive(id, true, 'admin');
  }

  @Post('participants/:id/deactivate')
  deactivate(@Param('id') id: string) {
    return this.participants.setActive(id, false, 'admin');
  }

  @Get('participants/:id/export')
  export(@Param('id') id: string) {
    return this.participants.exportData(id, 'admin');
  }

  @Delete('participants/:id')
  erase(@Param('id') id: string, @Query('confirm') confirm?: string) {
    if (confirm !== 'true') throw new ApiError('VALIDATION_FAILED', 'Erasure is irreversible: repeat with ?confirm=true', 400);
    return this.participants.erase(id, 'admin');
  }

  // ───────────── Photos (private, consent-gated) ─────────────

  @Post('photos')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD } }))
  async uploadPhoto(@UploadedFile() file: Express.Multer.File | undefined, @Body('kind') kind?: string) {
    if (!file) throw new ApiError('VALIDATION_FAILED', 'Upload an image in the "file" field', 400);
    const type = sniffImage(file.buffer);
    if (!type) throw new ApiError('VALIDATION_FAILED', 'Only PNG, JPEG or WebP images are accepted', 400);
    const storageKey = await this.files.save('private', file.buffer, type.ext, 'photos/');
    const size = imageSize(file.buffer, type.mime);
    const photo = { id: newId('pho'), kind: kind === 'individual' ? ('individual' as const) : ('group' as const), storageKey, mimeType: type.mime, width: size?.width ?? null, height: size?.height ?? null, uploadedBy: 'admin', createdAt: new Date().toISOString() };
    await this.storage.current.repo.savePhoto(photo);
    await this.audit.log('admin', 'photos.upload', photo.id, { kind: photo.kind });
    return { id: photo.id, kind: photo.kind, width: photo.width, height: photo.height, url: `/api/photos/${photo.id}/file` };
  }

  @Get('photos/:id/file')
  async photoFile(@Param('id') id: string, @Res() res: Response) {
    const photo = await this.storage.current.repo.getPhoto(id);
    if (!photo) throw notFound('Photo');
    const data = await this.files.read('private', photo.storageKey);
    if (!data) throw notFound('Photo');
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(data);
  }

  /** Assign a manually cropped portrait (cropped client-side to PNG) to a participant who gave photo consent. */
  @Post('photos/:id/crops')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD } }))
  async crop(@Param('id') photoId: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown) {
    const b = parseBody(CropSchema, body);
    const photo = await this.storage.current.repo.getPhoto(photoId);
    if (!photo) throw notFound('Photo');
    const p = await this.participants.require(b.participantId);
    if (!p.photoConsent) throw new ApiError('FORBIDDEN', 'This participant has not consented to photo use', 403);
    if (!file || sniffImage(file.buffer)?.mime !== 'image/png') throw new ApiError('VALIDATION_FAILED', 'Upload the cropped portrait as PNG', 400);
    const rect = z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).parse(JSON.parse(b.rect));
    const key = await this.files.save('private', file.buffer, 'png', 'crops/');
    const crop = { id: newId('crp'), photoId, participantId: p.id, rect, croppedStorageKey: key, createdAt: new Date().toISOString() };
    await this.storage.current.repo.saveCrop(crop);
    await this.audit.log('admin', 'photos.crop_assign', p.id, { photoId });
    const suggestion = await this.characters.suggestFromPhoto(file.buffer).catch(() => null);
    return { id: crop.id, participantId: p.id, suggestedAppearance: suggestion };
  }

  @Get('participants/:id/photo')
  async participantPhoto(@Param('id') id: string, @Res() res: Response) {
    const p = await this.participants.require(id);
    if (!p.photoConsent) throw new ApiError('FORBIDDEN', 'No photo consent', 403);
    const crops = await this.storage.current.repo.cropsFor(id);
    const last = crops[crops.length - 1];
    const data = last ? await this.files.read('private', last.croppedStorageKey) : null;
    if (!data) throw notFound('Photo');
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(data);
  }

  // ───────────── Characters ─────────────

  @Put('participants/:id/appearance')
  async appearance(@Param('id') id: string, @Body() body: unknown, @Req() _req: Request) {
    await this.participants.require(id);
    return this.characters.create(id, parseBody(AppearanceRequestSchema, body), { activate: false });
  }

  @Post('participants/:id/character/generate')
  async generateCharacter(@Param('id') id: string, @Body() body: unknown) {
    await this.participants.require(id);
    const b = parseBody(z.object({ descriptor: AppearanceRequestSchema.optional(), activate: z.boolean().optional() }), body ?? {});
    const active = await this.characters.active(id);
    return this.characters.create(id, b.descriptor ?? active?.descriptor ?? this.characters.defaultAppearance(id), { activate: b.activate ?? true });
  }

  @Post('participants/:id/character/activate')
  activateCharacter(@Param('id') id: string, @Body() body: unknown) {
    return this.characters.activate(id, parseBody(z.object({ assetId: z.string() }), body).assetId);
  }
}
