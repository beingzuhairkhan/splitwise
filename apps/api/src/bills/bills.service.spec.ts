import { ForbiddenException } from '@nestjs/common';
import { BillsService } from './bills.service';

describe('BillsService ownership', () => {
  it('does not return another user bill', async () => {
    const query = {
      lean: jest.fn().mockResolvedValue({
        _id: 'bill-one',
        ownerId: 'owner-one',
      }),
    };
    const model = {
      findById: jest.fn().mockReturnValue(query),
    };
    const service = new BillsService(model as any);

    await expect(service.get('attacker-user', 'bill-one')).rejects.toBeInstanceOf(ForbiddenException);
  });
});
