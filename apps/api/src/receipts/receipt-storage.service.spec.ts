import { mkdir, readFile, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { LocalReceiptStorageService } from './receipt-storage.service';

describe('LocalReceiptStorageService', () => {
  const storage = new LocalReceiptStorageService();
  const legacyRoot = resolve(__dirname, '..', '..', 'storage', 'receipts');

  it('saves new receipts under the backend uploads directory and reads them back', async () => {
    const contents = Buffer.from('receipt image');
    let key: string | undefined;

    try {
      key = await storage.save(contents, 'image/jpeg');

      expect(await readFile(resolve(__dirname, '..', '..', 'uploads', 'receipts', key))).toEqual(contents);
      expect(await storage.read(key)).toEqual(contents);
    } finally {
      if (key) await storage.remove(key);
    }
  });

  it('reads and removes receipts from the legacy storage directory', async () => {
    const key = `${Date.now().toString(16)}-1a.jpg`;
    const contents = Buffer.from('legacy receipt image');
    await mkdir(legacyRoot, { recursive: true });

    try {
      await writeFile(join(legacyRoot, key), contents);

      expect(await storage.read(key)).toEqual(contents);

      await storage.remove(key);
      await expect(storage.read(key)).rejects.toThrow('Receipt image not found');
    } finally {
      await storage.remove(key);
    }
  });
});
