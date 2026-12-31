import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config';

/**
 * File storage outside the web root. `private/` holds participant photos and crops (served only to administrators);
 * `public/` holds generated sprites (original pixel art, no photo pixels).
 */
@Injectable()
export class FilesService {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  private dir(kind: 'private' | 'public'): string {
    return path.join(this.config.storageRoot, kind);
  }

  private safeJoin(kind: 'private' | 'public', key: string): string {
    if (!/^[a-zA-Z0-9_\-./]+$/.test(key) || key.includes('..')) throw new Error('Invalid storage key');
    return path.join(this.dir(kind), key);
  }

  async save(kind: 'private' | 'public', data: Buffer, ext: string, prefix = ''): Promise<string> {
    const key = `${prefix}${randomUUID()}.${ext}`;
    await this.write(kind, key, data);
    return key;
  }

  async write(kind: 'private' | 'public', key: string, data: Buffer): Promise<void> {
    const file = this.safeJoin(kind, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
  }

  async read(kind: 'private' | 'public', key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.safeJoin(kind, key));
    } catch {
      return null;
    }
  }

  async remove(kind: 'private' | 'public', keys: string[]): Promise<void> {
    for (const k of keys) await fs.rm(this.safeJoin(kind, k), { force: true });
  }
}

/** Identify an image by its magic bytes (never trust the client's MIME type). */
export function sniffImage(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/** Width/height from PNG or JPEG headers (best effort; null when unknown). */
export function imageSize(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1]!;
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xc3) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}
