import { UnprocessableEntityException } from '@nestjs/common';
import { CalculationService } from './calculation.service';

describe('CalculationService', () => {
  const service = new CalculationService();

  it('splits shared items and reconciles tax and tip', () => {
    const result = service.calculate(
      [
        { id: 'a', name: 'Asha' },
        { id: 'b', name: 'Ben' },
      ],
      [
        { id: 'i1', name: 'Pizza', totalPricePaise: 1000, assignedParticipantIds: ['a', 'b'] },
      ],
      1000,
      100,
      0,
      100,
      0,
      1200,
    );
    expect(result.reconciliation.reconciled).toBe(true);
    expect(result.reconciliation.calculatedTotalPaise).toBe(1200);
    expect(result.participants.reduce((sum, participant) => sum + participant.amountPaise, 0)).toBe(1200);
  });

  it('rejects unassigned items', () => {
    expect(() => service.calculate(
      [{ id: 'a', name: 'Asha' }],
      [{ id: 'i1', name: 'Pizza', totalPricePaise: 1000 }],
      1000,
      0,
      0,
      0,
      0,
      1000,
    )).toThrow(UnprocessableEntityException);
  });

  it('rejects an unreconciled final total', () => {
    expect(() => service.calculate(
      [{ id: 'a', name: 'Asha' }],
      [{ id: 'i1', name: 'Pizza', totalPricePaise: 1000, assignedParticipantIds: ['a'] }],
      1000,
      100,
      0,
      0,
      0,
      1200,
    )).toThrow(UnprocessableEntityException);
  });

  it('allocates discounts, tax, service charge, and tip in integer paise', () => {
    const result = service.calculate(
      [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ben' }],
      [
        { id: 'i1', name: 'Meal A', totalPricePaise: 1200, assignedParticipantIds: ['a'] },
        { id: 'i2', name: 'Meal B', totalPricePaise: 800, assignedParticipantIds: ['b'] },
      ],
      2000,
      180,
      20,
      100,
      200,
      2100,
    );
    expect(result.participants.map((participant) => participant.amountPaise)).toEqual([1260, 840]);
    expect(result.reconciliation.calculatedTotalPaise).toBe(2100);
  });
});
