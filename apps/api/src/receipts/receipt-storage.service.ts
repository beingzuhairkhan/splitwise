import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';

export interface ReceiptStorage {
  save(buffer: Buffer, mimeType: string): Promise<string>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  mimeType(key: string): string;
}

export const RECEIPT_STORAGE = Symbol('RECEIPT_STORAGE');

@Injectable()
export class LocalReceiptStorageService implements ReceiptStorage {
  private readonly root = resolve(process.env.RECEIPT_STORAGE_DIR || join(process.cwd(), 'storage', 'receipts'));
  private readonly extensionByMime: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/heic': '.heic',
  };

  async save(buffer: Buffer, mimeType: string): Promise<string> {
    const extension = this.extensionByMime[mimeType];
    if (!extension) throw new Error('Unsupported receipt MIME type');
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const key = `${randomUUID()}${extension}`;
    await writeFile(this.pathFor(key), buffer, { flag: 'wx', mode: 0o600 });
    return key;
  }

  async read(key: string): Promise<Buffer> {
    try {
      return await readFile(this.pathFor(key));
    } catch (error: any) {
      if (error?.code === 'ENOENT') throw new NotFoundException('Receipt image not found');
      throw error;
    }
  }

  async remove(key: string) {
    try {
      await unlink(this.pathFor(key));
    } catch (error: any) {
      if (error?.code !== 'ENOENT') throw error;
    }
  }

  mimeType(key: string) {
    const extension = extname(key).toLowerCase();
    return Object.entries(this.extensionByMime).find(([, value]) => value === extension)?.[0]
      || 'application/octet-stream';
  }

  private pathFor(key: string) {
    const safeKey = basename(key);
    if (safeKey !== key || !/^[0-9a-f-]+\.(jpg|png|heic)$/i.test(safeKey)) {
      throw new NotFoundException('Receipt image not found');
    }
    const path = resolve(this.root, safeKey);
    if (!path.startsWith(`${this.root}\\`) && !path.startsWith(`${this.root}/`)) {
      throw new NotFoundException('Receipt image not found');
    }
    return path;
  }
}
