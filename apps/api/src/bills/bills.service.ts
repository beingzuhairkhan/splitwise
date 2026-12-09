import { Injectable, ConflictException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Bill } from './bill.schema';
import { z } from 'zod';

export const BillPatchSchema = z.object({
  version: z.number().int().positive(),
  title: z.string().trim().min(1).max(120).optional(),
  participants: z.array(z.object({
    id: z.string().min(1),
    name: z.string().trim().min(1),
    isCurrentUser: z.boolean().optional(),
  }).strict()).optional(),
  items: z.array(z.object({
    id: z.string().min(1),
    name: z.string().trim().min(1),
    quantity: z.number().positive(),
    unitPricePaise: z.number().int().nonnegative().nullable(),
    totalPricePaise: z.number().int().nonnegative().nullable(),
    confidence: z.number().min(0).max(1).nullable().optional(),
    uncertain: z.boolean().optional(),
    assignedParticipantIds: z.array(z.string()).optional(),
    excludedParticipantIds: z.array(z.string()).optional(),
  }).strict()).optional(),
  subtotalPaise: z.number().int().nonnegative().nullable().optional(),
  taxPaise: z.number().int().nonnegative().nullable().optional(),
  serviceChargePaise: z.number().int().nonnegative().nullable().optional(),
  tipPaise: z.number().int().nonnegative().nullable().optional(),
  discountPaise: z.number().int().nonnegative().nullable().optional(),
  finalTotalPaise: z.number().int().nonnegative().nullable().optional(),
}).strict();

@Injectable()
export class BillsService {
  constructor(@InjectModel(Bill.name) private readonly bills: Model<Bill>) {}

  async create(ownerId: string, title: string) {
    const validTitle = z.string().trim().min(1).max(120).parse(title);
    return this.bills.create({ ownerId, title: validTitle, participants: [] });
  }

  async list(ownerId: string) {
    return this.bills.find({ ownerId }).sort({ createdAt: -1 }).limit(50).lean();
  }

  async get(ownerId: string, id: string) {
    const bill = await this.bills.findById(id).lean();
    if (!bill) throw new NotFoundException('Bill not found');
    if (bill.ownerId !== ownerId) throw new ForbiddenException();
    return bill;
  }

  async patch(ownerId: string, id: string, input: z.infer<typeof BillPatchSchema>) {
    const parsed = BillPatchSchema.parse(input);
    const current = await this.bills.findOne({
      _id: id,
      ownerId,
      version: parsed.version,
      status: 'DRAFT',
    }).lean();
    if (!current) {
      const existing = await this.bills.findById(id).lean();
      if (!existing) throw new NotFoundException('Bill not found');
      if (existing.ownerId !== ownerId) throw new ForbiddenException();
      throw new ConflictException('Bill changed; refresh and retry');
    }

    const effectiveParticipants = parsed.participants || current.participants;
    const effectiveItems = parsed.items || current.items;
    const knownParticipantIds = new Set(effectiveParticipants.map((participant: any) => participant.id));
    if (parsed.participants) {
      const participantIds = parsed.participants.map((participant) => participant.id);
      if (new Set(participantIds).size !== participantIds.length) {
        throw new UnprocessableEntityException('Participant IDs must be unique');
      }
    }
    const itemIds = effectiveItems.map((item: any) => item.id);
    if (new Set(itemIds).size !== itemIds.length) {
      throw new UnprocessableEntityException('Receipt item IDs must be unique');
    }
    for (const item of effectiveItems as any[]) {
      if (new Set(item.assignedParticipantIds || []).size !== (item.assignedParticipantIds || []).length ||
        new Set(item.excludedParticipantIds || []).size !== (item.excludedParticipantIds || []).length) {
        throw new UnprocessableEntityException('An item cannot assign a participant more than once');
      }
      if ((item.assignedParticipantIds || []).some((participantId: string) =>
        (item.excludedParticipantIds || []).includes(participantId))) {
        throw new UnprocessableEntityException('A participant cannot be both assigned and excluded');
      }
      if ([...(item.assignedParticipantIds || []), ...(item.excludedParticipantIds || [])].some((participantId) =>
        !knownParticipantIds.has(participantId))) {
        throw new UnprocessableEntityException('Item assignments must reference bill participants');
      }
    }
    const bill = await this.bills.findOneAndUpdate(
      { _id: id, ownerId, version: parsed.version, status: 'DRAFT' },
      { $set: { ...parsed, version: parsed.version + 1 } },
      { new: true, runValidators: true },
    ).lean();
    if (!bill) {
      const existing = await this.bills.findById(id).lean();
      if (!existing) throw new NotFoundException('Bill not found');
      if (existing.ownerId !== ownerId) throw new ForbiddenException();
      throw new ConflictException('Bill changed; refresh and retry');
    }
    return bill;
  }

  async setReceipt(ownerId: string, id: string, receiptKey: string, extraction: unknown) {
    const extracted = extraction as any;
    const items = (extracted?.items || []).map((item: any) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      totalPricePaise: item.totalPricePaise,
      confidence: item.confidence ?? null,
      uncertain: item.uncertain ?? false,
      assignedParticipantIds: [],
      excludedParticipantIds: [],
    }));
    const bill = await this.bills.findOneAndUpdate(
      { _id: id, ownerId, status: 'DRAFT' },
      {
        $set: {
          receiptKey,
          receiptState: 'COMPLETED',
          extraction,
          items,
          subtotalPaise: extracted?.subtotalPaise,
          taxPaise: extracted?.taxPaise,
          serviceChargePaise: extracted?.serviceChargePaise,
          tipPaise: extracted?.tipPaise,
          discountPaise: extracted?.discountPaise,
          finalTotalPaise: extracted?.finalTotalPaise,
        },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean();
    if (!bill) throw new NotFoundException('Bill not found');
    return bill;
  }

  async setReceiptState(
    ownerId: string,
    id: string,
    receiptState: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED',
    latestReceiptJobId?: string,
  ) {
    const set: Record<string, unknown> = { receiptState };
    if (latestReceiptJobId) set.latestReceiptJobId = latestReceiptJobId;
    const bill = await this.bills.findOneAndUpdate(
      { _id: id, ownerId, status: 'DRAFT' },
      { $set: set, $inc: { version: 1 } },
      { new: true },
    ).lean();
    if (!bill) throw new NotFoundException('Bill not found');
    return bill;
  }

  async beginReceipt(ownerId: string, id: string, version: number, jobId: string) {
    const bill = await this.bills.findOneAndUpdate(
      {
        _id: id,
        ownerId,
        version,
        status: 'DRAFT',
        receiptState: { $in: ['NONE', 'COMPLETED', 'FAILED'] },
      },
      {
        $set: { receiptState: 'PENDING', latestReceiptJobId: jobId },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean();
    if (!bill) throw new ConflictException('Receipt processing already started or bill changed');
    return bill;
  }

  async finalize(ownerId: string, id: string, version: number, finalShares: unknown) {
    const updated = await this.bills.findOneAndUpdate(
      { _id: id, ownerId, version, status: 'DRAFT' },
      {
        $set: { finalShares, status: 'FINAL', finalizedAt: new Date() },
        $inc: { version: 1 },
      },
      { new: true },
    ).lean();
    if (updated) return updated;
    const existing = await this.bills.findById(id).lean();
    if (!existing) throw new NotFoundException('Bill not found');
    if (existing.ownerId !== ownerId) throw new ForbiddenException();
    if (existing.status === 'FINAL') return existing;
    throw new ConflictException('Bill changed; refresh and retry');
  }

  async setParticipantSettled(ownerId: string, id: string, participantId: string, settled: boolean) {
    const filter: Record<string, unknown> = {
      _id: id,
      ownerId,
      status: 'FINAL',
      'participants.id': participantId,
      settledParticipantIds: settled ? { $ne: participantId } : participantId,
    };
    const update = settled
      ? { $addToSet: { settledParticipantIds: participantId } }
      : { $pull: { settledParticipantIds: participantId } };
    const updated = await this.bills.findOneAndUpdate(filter, update, { new: true }).lean();
    if (updated) return updated;

    const existing = await this.bills.findById(id).lean();
    if (!existing) throw new NotFoundException('Bill not found');
    if (existing.ownerId !== ownerId) throw new ForbiddenException();
    if (!existing.participants.some((participant) => participant.id === participantId)) {
      throw new NotFoundException('Participant not found');
    }
    if (existing.status !== 'FINAL') throw new ConflictException('Finalize the bill before tracking settlement');
    return existing;
  }
}
