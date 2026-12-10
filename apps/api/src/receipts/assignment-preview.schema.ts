import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ _id: false })
export class PreviewAssignment {
  @Prop({ required: true }) itemId!: string;
  @Prop({ type: [String], default: [] }) participantIds!: string[];
  @Prop({ type: [String], default: [] }) excludedParticipantIds!: string[];
}

@Schema({ _id: false })
export class PreviewAmbiguity {
  @Prop({ required: true }) itemName!: string;
  @Prop({ required: true }) reason!: string;
  @Prop({ type: [String], default: [] }) candidateItemIds!: string[];
}

@Schema({ timestamps: true })
export class AssignmentPreview extends Document {
  @Prop({ required: true, index: true }) ownerId!: string;
  @Prop({ required: true, index: true }) billId!: string;
  @Prop({ required: true }) billVersion!: number;
  @Prop({ type: [PreviewAssignment], default: [] }) assignments!: PreviewAssignment[];
  @Prop({ type: [PreviewAmbiguity], default: [] }) ambiguous!: PreviewAmbiguity[];
  @Prop({ type: String, default: null }) clarificationQuestion!: string | null;
  @Prop({ required: true }) expiresAt!: Date;
  @Prop({ type: Date, default: null }) usedAt!: Date | null;
}

export const AssignmentPreviewSchema = SchemaFactory.createForClass(AssignmentPreview);
AssignmentPreviewSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
