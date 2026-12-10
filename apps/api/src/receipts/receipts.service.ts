import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import sharp = require('sharp');
import { z } from 'zod';
import { BillsService } from '../bills/bills.service';
import { GroqAssignmentProvider } from '../ai/groq-assignment.provider';
import { SarvamVoiceProvider } from '../ai/sarvam-voice.provider';
import { ReceiptJob } from './receipt-job.schema';
import { ReceiptQueueService } from './receipt-queue.service';
import { RECEIPT_STORAGE, ReceiptStorage } from './receipt-storage.service';
import { AssignmentPreview } from './assignment-preview.schema';

const ConfirmSchema = z.object({
  version: z.number().int().positive(),
  previewId: z.string(),
  clarifications: z.array(z.object({
    itemId: z.string(),
    participantIds: z.array(z.string()),
  }).strict()),
}).strict();

@Injectable()
export class ReceiptsService {
  private readonly logger = new Logger(ReceiptsService.name);
  private readonly imageTypes = ['image/jpeg', 'image/png', 'image/heic'];
  private readonly audioTypes = ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/webm'];

  constructor(
    @InjectModel(ReceiptJob.name) private readonly jobs: Model<ReceiptJob>,
    @InjectModel(AssignmentPreview.name) private readonly previews: Model<AssignmentPreview>,
    private readonly groq: GroqAssignmentProvider,
    private readonly sarvam: SarvamVoiceProvider,
    private readonly bills: BillsService,
    private readonly queue: ReceiptQueueService,
    @Inject(RECEIPT_STORAGE) private readonly storage: ReceiptStorage,
  ) {}

  async upload(ownerId: string, billId: string, file: Express.Multer.File, clientKey: string) {
    if (!/^[\w.-]{8,128}$/.test(clientKey)) {
      throw new UnprocessableEntityException('A valid Idempotency-Key header is required');
    }
    const bill = await this.bills.get(ownerId, billId);
    const idempotencyKey = `${ownerId}:${billId}:${clientKey}`;
    const existing = await this.jobs.findOne({ idempotencyKey }).lean();
    if (existing) return this.publicJob(existing);
    if (bill.status !== 'DRAFT') throw new ConflictException('Finalized bills cannot receive new receipts');
    if (bill.receiptState === 'PENDING' || bill.receiptState === 'PROCESSING') {
      throw new ConflictException('Wait for the current receipt to finish before uploading another');
    }
    if (!file || !this.imageTypes.includes(file.mimetype)) {
      throw new UnprocessableEntityException('Receipt must be a JPEG, PNG, or HEIC image');
    }
    if (file.size < 1 || file.size > 10 * 1024 * 1024) {
      throw new UnprocessableEntityException('Receipt image must be between 1 byte and 10 MB');
    }

    let normalizedImage: Buffer;
    try {
      const image = sharp(file.buffer, { limitInputPixels: 40_000_000 });
      const metadata = await image.metadata();
      if (!metadata.format || !['jpeg', 'png', 'heif'].includes(metadata.format)) {
        throw new UnprocessableEntityException('Image content does not match a supported receipt format');
      }
      normalizedImage = await image.rotate().resize({ width: 2000, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    } catch (error) {
      if (error instanceof UnprocessableEntityException) throw error;
      this.logger.warn(`Receipt image decoding failed: ${error instanceof Error ? error.message : 'unknown decoder error'}`);
      throw new UnprocessableEntityException('Receipt image could not be decoded');
    }
    const receiptKey = await this.storage.save(normalizedImage, 'image/jpeg');
    let job: ReceiptJob;
    try {
      job = await this.jobs.create({
        billId,
        ownerId,
        receiptKey,
        mimeType: 'image/jpeg',
        idempotencyKey,
        state: 'STAGING',
      });
    } catch (error: any) {
      await this.storage.remove(receiptKey);
      if (error?.code === 11000) {
        const duplicate = await this.jobs.findOne({ idempotencyKey }).lean();
        if (duplicate) return this.publicJob(duplicate);
      }
      throw error;
    }

    try {
      await this.bills.beginReceipt(ownerId, billId, bill.version, job.id);
    } catch (error) {
      const alreadyStarted = error instanceof ConflictException &&
        await this.isReceiptStarted(ownerId, billId, job.id);
      if (!alreadyStarted && error instanceof ConflictException) {
        await this.jobs.deleteOne({ _id: job._id, state: 'STAGING' });
        await this.storage.remove(receiptKey);
      }
      if (!alreadyStarted) throw error;
    }
    await this.jobs.updateOne({ _id: job._id, state: 'STAGING' }, { $set: { state: 'PENDING' } });
    try {
      await this.queue.enqueue(job);
    } catch {
      await this.jobs.updateOne(
        { _id: job._id, state: 'PENDING' },
        { $set: { errorReason: 'Queue unavailable; saved for automatic recovery' } },
      );
    }
    const saved = await this.jobs.findById(job._id).lean();
    return this.publicJob(saved);
  }

  async status(ownerId: string, jobId: string) {
    const job = await this.jobs.findOne({ _id: jobId, ownerId }).lean();
    if (!job) throw new NotFoundException('Receipt processing job not found');
    return this.publicJob(job);
  }

  async retry(ownerId: string, jobId: string) {
    const existing = await this.jobs.findOne({ _id: jobId, ownerId, state: 'FAILED' }).lean();
    if (!existing) throw new ConflictException('Only failed receipt jobs can be retried');
    const bill = await this.bills.get(ownerId, existing.billId);
    if (bill.status !== 'DRAFT') throw new ConflictException('Finalized bills cannot retry receipt processing');
    const job = await this.jobs.findOneAndUpdate(
      { _id: jobId, ownerId, state: 'FAILED' },
      { $set: { state: 'STAGING', errorReason: null }, $inc: { retryCount: 1 } },
      { new: true },
    );
    if (!job) throw new ConflictException('Only failed receipt jobs can be retried');
    try {
      await this.bills.beginReceipt(ownerId, job.billId, bill.version, job.id);
    } catch (error) {
      const alreadyStarted = error instanceof ConflictException &&
        await this.isReceiptStarted(ownerId, job.billId, job.id);
      if (!alreadyStarted && error instanceof ConflictException) {
        await this.jobs.updateOne(
          { _id: job._id, state: 'STAGING' },
          { $set: { state: 'FAILED', errorReason: 'Bill changed before this retry started' } },
        );
      }
      if (!alreadyStarted) throw error;
    }
    await this.jobs.updateOne({ _id: job._id, state: 'STAGING' }, { $set: { state: 'PENDING' } });
    try {
      await this.queue.enqueue(job);
    } catch {
      await this.jobs.updateOne(
        { _id: job._id, state: 'PENDING' },
        { $set: { errorReason: 'Queue unavailable; saved for automatic recovery' } },
      );
    }
    return this.status(ownerId, job.id);
  }

  async receiptImage(ownerId: string, jobId: string) {
    const job = await this.jobs.findOne({ _id: jobId, ownerId }).lean();
    if (!job) throw new NotFoundException('Receipt image not found');
    return { buffer: await this.storage.read(job.receiptKey), mimeType: job.mimeType };
  }

  async previewAssignment(ownerId: string, billId: string, instruction: string) {
    const bill = await this.bills.get(ownerId, billId);
    if (bill.status !== 'DRAFT') throw new ConflictException('Finalized bills cannot be reassigned');
    const items = bill.items.map((item: any) => ({ id: item.id, name: item.name }));
    const participants = bill.participants.map((participant: any) => ({ id: participant.id, name: participant.name }));
    const result = await this.groq.parse(instruction, items, participants);
    const ambiguousGroups = new Map<string, { reason: string; ids: Set<string> }>();
    const duplicateItemNames = new Map<string, string[]>();
    for (const item of items) {
      const name = item.name.trim().toLocaleLowerCase();
      duplicateItemNames.set(name, [...(duplicateItemNames.get(name) || []), item.id]);
    }
    const relevantDuplicates = [...duplicateItemNames.entries()]
      .filter(([name, ids]) => ids.length > 1 && instruction.toLocaleLowerCase().includes(name));
    for (const [name, ids] of relevantDuplicates) {
      ambiguousGroups.set(name, { reason: 'More than one receipt line has this item name', ids: new Set(ids) });
    }

    const wordsByItem = items.map((item) => ({
      item,
      words: item.name.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word: string) => word.length > 2),
    }));
    const instructionWords = new Set(instruction.toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u));
    const sharedWords = new Map<string, Set<string>>();
    for (const entry of wordsByItem) {
      for (const word of entry.words) {
        const ids = sharedWords.get(word) || new Set<string>();
        ids.add(entry.item.id);
        sharedWords.set(word, ids);
      }
    }
    for (const [word, ids] of sharedWords) {
      if (ids.size > 1 && instructionWords.has(word)) {
        ambiguousGroups.set(word, {
          reason: `“${word}” matches more than one receipt item`,
          ids,
        });
      }
    }
    for (const entry of result.ambiguous) {
      const name = entry.itemName.toLocaleLowerCase();
      const candidates = items.filter((item) => item.name.toLocaleLowerCase().includes(name) ||
        name.split(/[^\p{L}\p{N}]+/u).some((word) => word.length > 2 && item.name.toLocaleLowerCase().includes(word)));
      ambiguousGroups.set(name, {
        reason: entry.reason,
        ids: new Set(candidates.map((item) => item.id)),
      });
    }
    const ambiguousIds = new Set([...ambiguousGroups.values()].flatMap((group) => [...group.ids]));
    const assignments = result.assignments.filter((assignment) => !ambiguousIds.has(assignment.itemId));
    const uniqueAmbiguities = new Map<string, { itemName: string; reason: string; candidateItemIds: string[] }>();
    for (const [itemName, group] of ambiguousGroups) {
      const candidateItemIds = [...group.ids];
      if (!candidateItemIds.length) candidateItemIds.push(...items.map((item) => item.id));
      const signature = [...candidateItemIds].sort().join('|');
      if (!uniqueAmbiguities.has(signature)) {
        uniqueAmbiguities.set(signature, { itemName, reason: group.reason, candidateItemIds });
      }
    }
    const ambiguous = [...uniqueAmbiguities.values()].map(({ itemName, reason, candidateItemIds }) => ({
      itemName,
      reason,
      candidateItemIds,
    }));
    const clarificationQuestion = result.clarificationQuestion ||
      (assignments.length === 0 && ambiguous.length === 0
        ? "I couldn't match that instruction to a receipt item and person. Which item should be split, and among whom?"
        : null);
    const preview = await this.previews.create({
      ownerId,
      billId,
      billVersion: bill.version,
      assignments,
      ambiguous,
      clarificationQuestion,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
    return {
      previewId: preview.id,
      version: bill.version,
      assignments,
      ambiguous,
      clarificationQuestion,
      participants,
      itemChoices: ambiguous.map((entry) => ({
        itemName: entry.itemName,
        items: items.filter((item) => entry.candidateItemIds.includes(item.id)),
      })),
    };
  }

  async confirmAssignment(ownerId: string, billId: string, input: unknown) {
    const parsed = ConfirmSchema.parse(input);
    const bill = await this.bills.get(ownerId, billId);
    if (bill.status !== 'DRAFT') throw new ConflictException('Finalized bills cannot be reassigned');
    const preview = await this.previews.findOne({
      _id: parsed.previewId,
      ownerId,
      billId,
      billVersion: parsed.version,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    }).lean();
    if (!preview || bill.version !== parsed.version) {
      throw new ConflictException('Assignment preview expired or bill changed; preview again');
    }
    if (preview.clarificationQuestion || (!preview.assignments.length && !preview.ambiguous.length)) {
      throw new UnprocessableEntityException(
        preview.clarificationQuestion || 'There are no assignments to confirm; clarify the instruction first',
      );
    }
    if (parsed.clarifications.length !== preview.ambiguous.length) {
      throw new UnprocessableEntityException('Clarify every ambiguous assignment before confirming');
    }
    const resolved = new Map<string, string[]>();
    for (const clarification of parsed.clarifications) {
      if (!clarification.participantIds.length ||
        !preview.ambiguous.some((ambiguity) => ambiguity.candidateItemIds.includes(clarification.itemId))) {
        throw new UnprocessableEntityException('Clarification must select a candidate item and participant');
      }
      if (resolved.has(clarification.itemId)) {
        throw new UnprocessableEntityException('A clarified item can only be selected once');
      }
      resolved.set(clarification.itemId, clarification.participantIds);
    }
    for (const ambiguity of preview.ambiguous) {
      const selections = ambiguity.candidateItemIds.filter((itemId) => resolved.has(itemId));
      if (selections.length !== 1) {
        throw new UnprocessableEntityException(`Select exactly one item for “${ambiguity.itemName}”`);
      }
    }
    const allAssignments = [
      ...preview.assignments,
      ...[...resolved.entries()].map(([itemId, participantIds]) => ({
        itemId,
        participantIds,
        excludedParticipantIds: [],
      })),
    ];
    if (new Set(allAssignments.map((assignment) => assignment.itemId)).size !== allAssignments.length) {
      throw new UnprocessableEntityException('An item can only be assigned once per confirmation');
    }
    const itemIds = new Set(bill.items.map((item: any) => item.id));
    const participantIds = new Set(bill.participants.map((participant: any) => participant.id));
    for (const assignment of allAssignments) {
      if (assignment.participantIds.length === 0) {
        throw new UnprocessableEntityException('Every assignment needs at least one participant');
      }
      if (!itemIds.has(assignment.itemId) ||
        [...assignment.participantIds, ...assignment.excludedParticipantIds].some((id) => !participantIds.has(id))) {
        throw new UnprocessableEntityException('Assignment references an unknown item or participant');
      }
    }
    const assignments = new Map(allAssignments.map((assignment) => [assignment.itemId, assignment]));
    const items = bill.items.map((item: any) => {
      const assignment = assignments.get(item.id);
      return assignment ? {
        ...item,
        assignedParticipantIds: [...new Set(assignment.participantIds)],
        excludedParticipantIds: [...new Set(assignment.excludedParticipantIds)],
      } : item;
    });
    const saved = await this.bills.patch(ownerId, billId, { version: parsed.version, items });
    await this.previews.updateOne({ _id: preview._id, usedAt: null }, { $set: { usedAt: new Date() } });
    return saved;
  }

  async transcribe(ownerId: string, file: Express.Multer.File) {
    if (!file || !this.audioTypes.includes(file.mimetype)) {
      throw new UnprocessableEntityException('Upload a supported audio recording');
    }
    if (file.size < 1 || file.size > 15 * 1024 * 1024) {
      throw new UnprocessableEntityException('Audio file must be between 1 byte and 15 MB');
    }
    if (!process.env.SARVAM_API_KEY) throw new ServiceUnavailableException('Voice transcription is unavailable; type instructions instead');
    const transcription = await this.sarvam.transcribe(
      file.buffer,
      file.mimetype,
      file.originalname || 'voice-note.wav',
    );
    return {
      transcript: transcription.transcript,
      requestId: transcription.request_id,
      languageCode: transcription.language_code,
      languageProbability: transcription.language_probability,
    };
  }

  private publicJob(job: any) {
    return {
      id: job._id.toString(),
      billId: job.billId,
      state: job.state === 'STAGING' ? 'PENDING' : job.state,
      attempts: job.attempts,
      errorReason: job.errorReason,
    };
  }

  private async isReceiptStarted(ownerId: string, billId: string, jobId: string) {
    const bill = await this.bills.get(ownerId, billId);
    return bill.status === 'DRAFT' &&
      bill.latestReceiptJobId === jobId &&
      ['PENDING', 'PROCESSING', 'COMPLETED'].includes(bill.receiptState);
  }
}
