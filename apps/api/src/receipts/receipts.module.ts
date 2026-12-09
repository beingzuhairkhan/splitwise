import { Module } from '@nestjs/common';
import { ReceiptsController } from './receipts.controller';
import { ReceiptsService } from './receipts.service';
import { BillsModule } from '../bills/bills.module';
import { AiModule } from '../ai/ai.module';
import { MongooseModule } from '@nestjs/mongoose';
import { ReceiptJob, ReceiptJobSchema } from './receipt-job.schema';
import { ReceiptQueueService } from './receipt-queue.service';
import { LocalReceiptStorageService, RECEIPT_STORAGE } from './receipt-storage.service';
import { AssignmentPreview, AssignmentPreviewSchema } from './assignment-preview.schema';

@Module({
  imports: [
    BillsModule,
    AiModule,
    MongooseModule.forFeature([
      { name: ReceiptJob.name, schema: ReceiptJobSchema },
      { name: AssignmentPreview.name, schema: AssignmentPreviewSchema },
    ]),
  ],
  controllers: [ReceiptsController],
  providers: [
    ReceiptsService,
    ReceiptQueueService,
    { provide: RECEIPT_STORAGE, useClass: LocalReceiptStorageService },
  ],
})
export class ReceiptsModule {}
