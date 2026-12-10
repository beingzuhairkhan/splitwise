import { ReceiptsService } from './receipts.service';
import sharp = require('sharp');

describe('ReceiptsService assignment preview', () => {
  it('flags a generic item reference when two receipt items match', async () => {
    const bill = {
      _id: 'bill-one',
      version: 3,
      status: 'DRAFT',
      items: [
        { id: 'pizza-margherita', name: 'Pizza Margherita' },
        { id: 'pizza-pepperoni', name: 'Pizza Pepperoni' },
      ],
      participants: [{ id: 'person-one', name: 'Asha' }],
    };
    const bills = { get: jest.fn().mockResolvedValue(bill) };
    const groq = {
      parse: jest.fn().mockResolvedValue({
        assignments: [{ itemId: 'pizza-margherita', participantIds: ['person-one'], excludedParticipantIds: [] }],
        ambiguous: [],
        clarificationQuestion: null,
      }),
    };
    const previews = { create: jest.fn().mockResolvedValue({ id: 'preview-one' }) };
    const service = new ReceiptsService(
      {} as any,
      previews as any,
      groq as any,
      {} as any,
      bills as any,
      {} as any,
      {} as any,
    );

    const result = await service.previewAssignment('owner-one', 'bill-one', 'Asha and I shared the pizza');

    expect(result.ambiguous).toEqual([
      expect.objectContaining({ itemName: 'pizza', candidateItemIds: ['pizza-margherita', 'pizza-pepperoni'] }),
    ]);
    expect(result.assignments).toEqual([]);
    expect(previews.create).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'owner-one', billId: 'bill-one' }));
  });

  it('asks for clarification instead of returning an empty confirmable preview', async () => {
    const bill = {
      _id: 'bill-one',
      version: 3,
      status: 'DRAFT',
      items: [{ id: 'item-one', name: 'Pasta' }],
      participants: [{ id: 'person-one', name: 'Asha' }],
    };
    const bills = { get: jest.fn().mockResolvedValue(bill) };
    const groq = {
      parse: jest.fn().mockResolvedValue({
        assignments: [],
        ambiguous: [],
        clarificationQuestion: null,
      }),
    };
    const previews = { create: jest.fn().mockResolvedValue({ id: 'preview-one' }) };
    const service = new ReceiptsService(
      {} as any,
      previews as any,
      groq as any,
      {} as any,
      bills as any,
      {} as any,
      {} as any,
    );

    const result = await service.previewAssignment('owner-one', 'bill-one', 'Sounds good');

    expect(result.clarificationQuestion).toMatch(/Which item should be split/);
    expect(previews.create).toHaveBeenCalledWith(expect.objectContaining({
      assignments: [],
      clarificationQuestion: result.clarificationQuestion,
    }));
  });

  it('rejects confirmation while the preview still has a clarification question', async () => {
    const bills = {
      get: jest.fn().mockResolvedValue({ version: 3, status: 'DRAFT' }),
    };
    const previews = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          assignments: [],
          ambiguous: [],
          clarificationQuestion: 'Which item should be split?',
        }),
      }),
    };
    const service = new ReceiptsService(
      {} as any,
      previews as any,
      {} as any,
      {} as any,
      bills as any,
      {} as any,
      {} as any,
    );

    await expect(service.confirmAssignment('owner-one', 'bill-one', {
      version: 3,
      previewId: 'preview-one',
      clarifications: [],
    })).rejects.toThrow('Which item should be split?');
  });
});

describe('ReceiptsService receipt upload', () => {
  it('decodes a JPEG, stores a normalized image, and keeps the job pending if Redis is unavailable', async () => {
    const sourceImage = await sharp({
      create: { width: 900, height: 1200, channels: 3, background: '#ffffff' },
    }).jpeg().toBuffer();
    const savedImages: Buffer[] = [];
    const job = { _id: 'job-one', id: 'job-one' };
    const jobs = {
      findOne: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(null) }),
      create: jest.fn().mockResolvedValue(job),
      updateOne: jest.fn().mockResolvedValue({}),
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          ...job,
          billId: 'bill-one',
          state: 'PENDING',
          attempts: 0,
          errorReason: 'Queue unavailable; saved for automatic recovery',
        }),
      }),
    };
    const storage = {
      save: jest.fn().mockImplementation(async (buffer: Buffer) => {
        savedImages.push(buffer);
        return 'receipt.jpg';
      }),
    };
    const queue = { enqueue: jest.fn().mockRejectedValue(new Error('Redis unavailable')) };
    const bills = {
      get: jest.fn().mockResolvedValue({ version: 1, status: 'DRAFT', receiptState: 'NONE' }),
      beginReceipt: jest.fn().mockResolvedValue(undefined),
    };
    const service = new ReceiptsService(
      jobs as any,
      {} as any,
      {} as any,
      {} as any,
      bills as any,
      queue as any,
      storage as any,
    );

    const result = await service.upload('owner-one', 'bill-one', {
      buffer: sourceImage,
      mimetype: 'image/jpeg',
      size: sourceImage.length,
    } as Express.Multer.File, 'upload-key-123');
    const metadata = await sharp(savedImages[0]).metadata();

    expect(result.state).toBe('PENDING');
    expect(metadata.format).toBe('jpeg');
    expect(storage.save).toHaveBeenCalledWith(expect.any(Buffer), 'image/jpeg');
    expect(queue.enqueue).toHaveBeenCalledWith(job);
    expect(jobs.updateOne).toHaveBeenCalledWith(
      { _id: job._id, state: 'PENDING' },
      { $set: { errorReason: 'Queue unavailable; saved for automatic recovery' } },
    );
  });
});
