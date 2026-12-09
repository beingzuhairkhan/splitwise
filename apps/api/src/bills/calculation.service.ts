import { Injectable, UnprocessableEntityException } from '@nestjs/common';

type Participant = { id: string; name: string };
type Item = {
  id: string;
  name: string;
  totalPricePaise: number | null;
  assignedParticipantIds?: string[];
  excludedParticipantIds?: string[];
};

@Injectable()
export class CalculationService {
  calculate(
    participants: Participant[],
    items: Item[],
    subtotalPaise: number,
    taxPaise: number,
    serviceChargePaise: number,
    tipPaise: number,
    discountPaise: number,
    finalTotalPaise: number,
  ) {
    if (!participants.length) throw new UnprocessableEntityException('Add at least one participant');
    if (items.some((item) => item.totalPricePaise === null)) {
      throw new UnprocessableEntityException('Correct every receipt item price before calculating');
    }
    const participantIds = new Set(participants.map((participant) => participant.id));
    const balances = new Map(participants.map((participant) => [participant.id, 0]));
    const breakdown: Record<string, Array<{ itemId: string; name: string; amountPaise: number }>> = {};
    participants.forEach((participant) => { breakdown[participant.id] = []; });
    const unassigned: string[] = [];

    for (const item of items) {
      let assigned = [...new Set(item.assignedParticipantIds || [])].filter((id) => participantIds.has(id));
      if (!assigned.length) {
        assigned = item.excludedParticipantIds?.length
          ? participants.map((participant) => participant.id).filter((id) => !item.excludedParticipantIds!.includes(id))
          : [];
      }
      if (!assigned.length) {
        unassigned.push(item.id);
        continue;
      }
      const allocation = this.splitLargestRemainder(item.totalPricePaise!, assigned.length);
      assigned.forEach((participantId, index) => {
        balances.set(participantId, balances.get(participantId)! + allocation[index]);
        breakdown[participantId].push({ itemId: item.id, name: item.name, amountPaise: allocation[index] });
      });
    }

    if (unassigned.length) {
      throw new UnprocessableEntityException(`Unassigned items: ${unassigned.join(', ')}`);
    }

    const assignedItemSubtotal = [...balances.values()].reduce((sum, value) => sum + value, 0);
    if (assignedItemSubtotal !== subtotalPaise) {
      throw new UnprocessableEntityException('Assigned item subtotal does not reconcile with receipt subtotal');
    }
    if (discountPaise > subtotalPaise) throw new UnprocessableEntityException('Receipt discount exceeds subtotal');

    const discountAllocation = this.allocateProportionally(discountPaise, [...balances.values()], subtotalPaise);
    participants.forEach((participant, index) => {
      const afterDiscount = balances.get(participant.id)! - discountAllocation[index];
      balances.set(participant.id, afterDiscount);
      if (discountAllocation[index] > 0) {
        breakdown[participant.id].push({ itemId: 'receipt-discount', name: 'Receipt discount', amountPaise: -discountAllocation[index] });
      }
    });

    const weights = [...balances.values()];
    const taxAllocation = this.allocateProportionally(taxPaise, weights, subtotalPaise - discountPaise);
    const serviceChargeAllocation = this.allocateProportionally(serviceChargePaise, weights, subtotalPaise - discountPaise);
    const tipAllocation = this.allocateProportionally(tipPaise, weights, subtotalPaise - discountPaise);
    participants.forEach((participant, index) => {
      balances.set(participant.id, balances.get(participant.id)! + taxAllocation[index] +
        serviceChargeAllocation[index] + tipAllocation[index]);
      if (taxAllocation[index]) breakdown[participant.id].push({ itemId: 'receipt-tax', name: 'Tax', amountPaise: taxAllocation[index] });
      if (serviceChargeAllocation[index]) {
        breakdown[participant.id].push({ itemId: 'service-charge', name: 'Service charge', amountPaise: serviceChargeAllocation[index] });
      }
      if (tipAllocation[index]) breakdown[participant.id].push({ itemId: 'receipt-tip', name: 'Tip', amountPaise: tipAllocation[index] });
    });

    const total = [...balances.values()].reduce((sum, value) => sum + value, 0);
    if (total !== finalTotalPaise) {
      throw new UnprocessableEntityException(`Calculated total ${total} does not reconcile with final total ${finalTotalPaise}`);
    }

    return {
      participants: participants.map((participant) => ({
        id: participant.id,
        name: participant.name,
        amountPaise: balances.get(participant.id)!,
        breakdown: breakdown[participant.id],
      })),
      reconciliation: {
        subtotalPaise,
        taxPaise,
        serviceChargePaise,
        tipPaise,
        discountPaise,
        finalTotalPaise,
        calculatedTotalPaise: total,
        reconciled: true,
      },
    };
  }

  private splitLargestRemainder(amount: number, count: number): number[] {
    const base = Math.floor(amount / count);
    let remainder = amount - base * count;
    return Array.from({ length: count }, () => {
      const share = base + (remainder > 0 ? 1 : 0);
      remainder--;
      return share;
    });
  }

  private allocateProportionally(amount: number, weights: number[], weightTotal: number): number[] {
    if (weightTotal <= 0) return Array(weights.length).fill(0);
    const exact = weights.map((weight) => amount * weight / weightTotal);
    const floors = exact.map(Math.floor);
    let remainder = amount - floors.reduce((sum, value) => sum + value, 0);
    const order = exact
      .map((value, index) => ({ index, fraction: value - floors[index] }))
      .sort((a, b) => b.fraction - a.fraction);
    for (let i = 0; i < remainder; i++) floors[order[i].index]++;
    return floors;
  }
}
