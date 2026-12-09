import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { basename, extname, join, resolve, sep } from 'path';

export interface ReceiptStorage {
  save(buffer: Buffer, mimeType: string): Promise<string>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  mimeType(key: string): string;
}

export const RECEIPT_STORAGE = Symbol('RECEIPT_STORAGE');

@Injectable()
export class LocalReceiptStorageService implements ReceiptStorage {
  private readonly root = resolve(join(__dirname, '..', '..', 'uploads', 'receipts'));
  private readonly legacyRoots = [...new Set([
    process.env.RECEIPT_STORAGE_DIR ? resolve(process.env.RECEIPT_STORAGE_DIR) : '',
    resolve(join(__dirname, '..', '..', 'storage', 'receipts')),
    resolve(process.cwd(), 'storage', 'receipts'),
  ].filter((path) => path && path !== this.root))];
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
    await writeFile(this.pathsFor(key)[0], buffer, { flag: 'wx', mode: 0o600 });
    return key;
  }

  async read(key: string): Promise<Buffer> {
    for (const path of this.pathsFor(key)) {
      try {
        return await readFile(path);
      } catch (error: any) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }
    throw new NotFoundException('Receipt image not found');
  }

  async remove(key: string) {
    for (const path of this.pathsFor(key)) {
      try {
        await unlink(path);
      } catch (error: any) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }
  }

  mimeType(key: string) {
    const extension = extname(key).toLowerCase();
    return Object.entries(this.extensionByMime).find(([, value]) => value === extension)?.[0]
      || 'application/octet-stream';
  }

  private pathsFor(key: string) {
    const safeKey = basename(key);
    if (safeKey !== key || !/^[0-9a-f-]+\.(jpg|png|heic)$/i.test(safeKey)) {
      throw new NotFoundException('Receipt image not found');
    }
    return [this.root, ...this.legacyRoots].map((root) => {
      const path = resolve(root, safeKey);
      if (!path.startsWith(`${root}${sep}`)) throw new NotFoundException('Receipt image not found');
      return path;
    });
  }
}
