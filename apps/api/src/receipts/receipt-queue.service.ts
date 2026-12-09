import { Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Job, Queue, Worker } from 'bullmq';
import { Model } from 'mongoose';
import { BillsService } from '../bills/bills.service';
import { GeminiReceiptProvider } from '../ai/gemini-receipt.provider';
import { ReceiptJob } from './receipt-job.schema';
import { RECEIPT_STORAGE, ReceiptStorage } from './receipt-storage.service';
import { AiProviderError } from '../ai/provider-error';
import { createHash } from 'crypto';

const QUEUE_NAME = 'receipt-processing';
const MAX_ATTEMPTS = 5;

@Injectable()
export class ReceiptQueueService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReceiptQueueService.name);
  private queue?: Queue;
  private worker?: Worker;
  private recoveryTimer?: NodeJS.Timeout;
  private recovering = false;

  constructor(
    @InjectModel(ReceiptJob.name) private readonly jobs: Model<ReceiptJob>,
    private readonly gemini: GeminiReceiptProvider,
    private readonly bills: BillsService,
    @Inject(RECEIPT_STORAGE) private readonly storage: ReceiptStorage,
  ) {}

  onModuleInit() {
    this.recoveryTimer = setInterval(() => { void this.recoverPending(); }, 10_000);
    this.recoveryTimer.unref();
    void this.recoverPending();
  }

  async onModuleDestroy() {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    if (this.worker) await this.worker.close();
    if (this.queue) await this.queue.close();
  }

  async enqueue(job: ReceiptJob) {
    const queue = await this.getQueue();
    await queue.add(
      'extract-receipt',
      { receiptJobId: job.id },
      {
        jobId: `${job.id}-r${job.retryCount}`,
        attempts: MAX_ATTEMPTS,
        backoff: { type: 'exponential', delay: 1_000, jitter: 0.25 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    );
    await this.ensureWorker();
  }

  private async recoverPending() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      const staging = await this.jobs.find({ state: 'STAGING' }).sort({ createdAt: 1 }).limit(25);
      for (const job of staging) {
        const bill = await this.bills.get(job.ownerId, job.billId);
        if (bill.status !== 'DRAFT') {
          await this.jobs.updateOne(
            { _id: job._id, state: 'STAGING' },
            { $set: { state: 'FAILED', errorReason: 'Bill was finalized before receipt processing started' } },
          );
          continue;
        }
        if (bill.receiptState === 'PENDING' || bill.receiptState === 'PROCESSING') {
          if (bill.latestReceiptJobId !== job.id) {
            await this.jobs.updateOne(
              { _id: job._id, state: 'STAGING' },
              { $set: { state: 'FAILED', errorReason: 'Another receipt is processing for this bill' } },
            );
            continue;
          }
        } else {
          await this.bills.beginReceipt(job.ownerId, job.billId, bill.version, job.id);
        }
        await this.jobs.updateOne({ _id: job._id, state: 'STAGING' }, { $set: { state: 'PENDING' } });
      }
      await this.jobs.updateMany(
        { state: 'PROCESSING', updatedAt: { $lt: new Date(Date.now() - 10 * 60_000) } },
        {
          $set: { state: 'PENDING', errorReason: 'Worker interruption recovered from MongoDB' },
          $inc: { retryCount: 1 },
        },
      );
      const pending = await this.jobs.find({ state: 'PENDING' }).sort({ createdAt: 1 }).limit(25);
      if (!pending.length) return;
      const queue = await this.getQueue();
      await this.ensureWorker();
      for (const job of pending) {
        await queue.add('extract-receipt', { receiptJobId: job.id }, {
          jobId: `${job.id}-r${job.retryCount}`,
          attempts: MAX_ATTEMPTS,
          backoff: { type: 'exponential', delay: 1_000, jitter: 0.25 },
          removeOnComplete: 100,
          removeOnFail: 500,
        });
      }
    } catch (error: any) {
      this.logger.warn(`Receipt recovery deferred: ${error?.name || 'queue unavailable'}`);
    } finally {
      this.recovering = false;
    }
  }

  private async getQueue() {
    if (this.queue) return this.queue;
    const candidate = new Queue(QUEUE_NAME, {
      connection: this.redisOptions(1),
    });
    try {
      await candidate.waitUntilReady();
      this.queue = candidate;
      return candidate;
    } catch (error) {
      await candidate.close().catch(() => undefined);
      throw error;
    }
  }

  private async ensureWorker() {
    if (this.worker) return;
    const worker = new Worker(
      QUEUE_NAME,
      (job) => this.process(job),
      { connection: this.redisOptions(null), concurrency: 3 },
    );
    worker.on('error', (error) => this.logger.error(`Receipt worker connection error: ${error.name}`));
    worker.on('failed', (job, error) => {
      this.logger.warn(`Receipt job ${job?.id || 'unknown'} failed: ${error.name}`);
    });
    this.worker = worker;
    await worker.waitUntilReady();
  }

  private async process(queueJob: Job<{ receiptJobId: string }>) {
    const record = await this.jobs.findOneAndUpdate(
      { _id: queueJob.data.receiptJobId, state: 'PENDING' },
      { $set: { state: 'PROCESSING', errorReason: null }, $inc: { attempts: 1 } },
      { new: true },
    );
    if (!record) return;

    let stage = 'marking bill as processing';
    try {
      await this.bills.setReceiptState(record.ownerId, record.billId, 'PROCESSING');
      stage = 'reading stored receipt image';
      const image = await this.storage.read(record.receiptKey);
      stage = 'requesting Gemini extraction';
      const extraction = await this.gemini.extract(image, record.mimeType);
      extraction.items = extraction.items.map((item, index) => ({
        ...item,
        id: createHash('sha256').update(image).update(`:${index}`).digest('hex').slice(0, 24),
        uncertain: item.uncertain || item.totalPricePaise === null ||
          item.confidence === null || item.confidence < 0.7,
      }));
      const itemSubtotal = extraction.items.every((item) => item.totalPricePaise !== null)
        ? extraction.items.reduce((sum, item) => sum + (item.totalPricePaise || 0), 0)
        : null;
      if (itemSubtotal !== null && extraction.subtotalPaise !== null && itemSubtotal !== extraction.subtotalPaise) {
        extraction.warnings.push('Line item totals do not match the extracted subtotal; review the receipt.');
      }
      if (extraction.subtotalPaise !== null && extraction.discountPaise !== null &&
        extraction.taxPaise !== null && extraction.serviceChargePaise !== null &&
        extraction.tipPaise !== null && extraction.finalTotalPaise !== null) {
        const calculatedReceiptTotal = extraction.subtotalPaise - extraction.discountPaise +
          extraction.taxPaise + extraction.serviceChargePaise + extraction.tipPaise;
        if (calculatedReceiptTotal !== extraction.finalTotalPaise) {
          extraction.warnings.push('Subtotal, discount, tax, service charge, and tip do not match the extracted final total.');
        }
      }
      stage = 'saving extracted receipt';
      await this.bills.setReceipt(record.ownerId, record.billId, record.receiptKey, extraction);
      stage = 'marking receipt job complete';
      await this.jobs.updateOne({ _id: record._id }, { $set: { state: 'COMPLETED', errorReason: null } });
    } catch (error: any) {
      const exhausted = (error instanceof AiProviderError && !error.retryable) ||
        error instanceof NotFoundException ||
        queueJob.attemptsMade + 1 >= MAX_ATTEMPTS;
      const errorReason = this.safeErrorReason(error);
      this.logger.warn(`Receipt job ${record.id} failed at ${stage}: ${error?.name || 'Error'} (${errorReason})`);
      await this.jobs.updateOne(
        { _id: record._id },
        { $set: { state: exhausted ? 'FAILED' : 'PENDING', errorReason } },
      );
      try {
        await this.bills.setReceiptState(record.ownerId, record.billId, exhausted ? 'FAILED' : 'PENDING');
      } catch {
        this.logger.warn(`Could not update bill receipt state for job ${record.id}`);
      }
      throw error;
    }
  }

  private safeErrorReason(error: any) {
    if (error instanceof NotFoundException) {
      return error.message === 'Receipt image not found'
        ? 'Stored receipt image is missing; upload the receipt again'
        : 'Bill for receipt job was not found';
    }
    if (error instanceof AiProviderError) {
      if (error.code === 'missing_api_key') return 'Gemini is not configured';
      if (error.code === 401 || error.code === 403) return 'AI provider authentication failed';
      if (error.code === 429) return 'AI provider rate limit reached';
      if (error.code === 404) return 'Gemini model not found; check GEMINI_MODEL';
    }
    const code = error?.status || error?.code;
    if (code === 401 || code === 403) return 'AI provider authentication failed';
    if (code === 429) return 'AI provider rate limit reached';
    if (error?.name === 'ZodError') return 'AI provider returned invalid receipt data';
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') return 'AI provider timed out';
    return 'Receipt extraction failed; edit the receipt manually or retry';
  }

  private redisOptions(maxRetriesPerRequest: number | null) {
    const url = new URL(process.env.REDIS_URL || 'redis://127.0.0.1:6379');
    return {
      host: url.hostname,
      port: Number(url.port || 6379),
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      tls: url.protocol === 'rediss:' ? {} : undefined,
      maxRetriesPerRequest,
      connectTimeout: 2_000,
      retryStrategy: (times: number) => maxRetriesPerRequest === null
        ? Math.min(times * 500, 5_000)
        : times > 3 ? null : times * 250,
    };
  }
}
