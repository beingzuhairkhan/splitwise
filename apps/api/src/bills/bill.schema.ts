import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ _id: false })
export class Participant {
  @Prop({ required: true }) id!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ default: false }) isCurrentUser!: boolean;
}

@Schema({ _id: false })
export class ReceiptItem {
  @Prop({ required: true }) id!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ default: 1 }) quantity!: number;
  @Prop({ type: Number, default: null }) unitPricePaise!: number | null;
  @Prop({ type: Number, default: null }) totalPricePaise!: number | null;
  @Prop({ type: Number, default: null }) confidence!: number | null;
  @Prop({ default: false }) uncertain!: boolean;
  @Prop({ type: [String], default: [] }) assignedParticipantIds!: string[];
  @Prop({ type: [String], default: [] }) excludedParticipantIds!: string[];
}

@Schema({ timestamps: true })
export class Bill extends Document {
  @Prop({ required: true }) title!: string;
  @Prop({ type: [Participant], default: [] }) participants!: Participant[];
  @Prop({ type: [String], default: [] }) settledParticipantIds!: string[];
  @Prop({ type: [ReceiptItem], default: [] }) items!: ReceiptItem[];
  @Prop({ type: Number, default: null }) subtotalPaise!: number | null;
  @Prop({ type: Number, default: null }) taxPaise!: number | null;
  @Prop({ type: Number, default: null }) serviceChargePaise!: number | null;
  @Prop({ type: Number, default: null }) tipPaise!: number | null;
  @Prop({ type: Number, default: null }) discountPaise!: number | null;
  @Prop({ type: Number, default: null }) finalTotalPaise!: number | null;
  @Prop({ default: 1 }) version!: number;
  @Prop({ default: 'DRAFT' }) status!: 'DRAFT' | 'FINAL';
  @Prop({ required: true }) ownerId!: string;
  @Prop({ type: String, default: null }) receiptKey!: string | null;
  @Prop({ type: String, default: null }) latestReceiptJobId!: string | null;
  @Prop({ default: 'NONE', enum: ['NONE', 'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'] })
  receiptState!: 'NONE' | 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  @Prop({ type: Object, default: null }) extraction!: any;
  @Prop({ type: Object, default: null }) finalShares!: any;
  @Prop({ type: Date, default: null }) finalizedAt!: Date | null;
}

export const BillSchema = SchemaFactory.createForClass(Bill);
BillSchema.index({ ownerId: 1, createdAt: -1 });
