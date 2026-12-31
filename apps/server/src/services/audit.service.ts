import { Inject, Injectable } from '@nestjs/common';
import { newId } from '@pixel/shared';
import { STORAGE, type StorageHolder } from '../storage/storage.provider';

/** Audit log for every administrative action, export, erasure, budget change and private-message inspection. */
@Injectable()
export class AuditService {
  constructor(@Inject(STORAGE) private readonly storage: StorageHolder) {}

  async log(actor: string, action: string, target: string | null, details: Record<string, unknown> = {}, ip: string | null = null): Promise<void> {
    await this.storage.current.repo.audit({ id: newId('aud'), actor, action, target, details, ip, createdAt: new Date().toISOString() });
  }

  list(limit = 100, before?: string) {
    return this.storage.current.repo.listAudit(Math.min(500, Math.max(1, limit)), before);
  }
}
