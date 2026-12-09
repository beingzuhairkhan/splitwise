import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ timestamps: true })
export class ReceiptJob extends Document {
  @Prop({ required: true, index: true }) billId!: string;
  @Prop({ required: true, index: true }) ownerId!: string;
  @Prop({ required: true }) receiptKey!: string;
  @Prop({ required: true }) mimeType!: string;
  @Prop({ required: true, unique: true }) idempotencyKey!: string;
  @Prop({ required: true, default: 'PENDING', index: true, enum: ['STAGING', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] })
  state!: 'STAGING' | 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  @Prop({ default: 0 }) attempts!: number;
  @Prop({ default: 0 }) retryCount!: number;
  @Prop({ type: String, default: null }) errorReason!: string | null;
}

export const ReceiptJobSchema = SchemaFactory.createForClass(ReceiptJob);
ReceiptJobSchema.index({ state: 1, createdAt: 1 });
