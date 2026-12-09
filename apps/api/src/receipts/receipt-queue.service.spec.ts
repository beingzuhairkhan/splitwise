import { NotFoundException } from '@nestjs/common';
import { ReceiptQueueService } from './receipt-queue.service';

describe('ReceiptQueueService missing receipt image', () => {
  it('marks the job failed with an actionable reason instead of retrying a missing image', async () => {
    const record = {
      _id: 'job-one',
      id: 'job-one',
      ownerId: 'owner-one',
      billId: 'bill-one',
      receiptKey: 'missing.jpg',
      mimeType: 'image/jpeg',
    };
    const jobs = {
      findOneAndUpdate: jest.fn().mockResolvedValue(record),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    const bills = { setReceiptState: jest.fn().mockResolvedValue({}) };
    const storage = {
      read: jest.fn().mockRejectedValue(new NotFoundException('Receipt image not found')),
    };
    const service = new ReceiptQueueService(
      jobs as any,
      {} as any,
      bills as any,
      storage as any,
    );

    await expect((service as any).process({
      data: { receiptJobId: record.id },
      attemptsMade: 0,
    })).rejects.toThrow('Receipt image not found');

    expect(jobs.updateOne).toHaveBeenCalledWith(
      { _id: record._id },
      { $set: { state: 'FAILED', errorReason: 'Stored receipt image is missing; upload the receipt again' } },
    );
    expect(bills.setReceiptState).toHaveBeenLastCalledWith(
      record.ownerId,
      record.billId,
      'FAILED',
    );
  });
});
