import { ReceiptsService } from './receipts.service';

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
});
