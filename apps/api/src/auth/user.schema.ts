import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document } from 'mongoose';

@Schema({ timestamps: true })
export class User extends Document {
  @Prop({ required: true, lowercase: true, trim: true, unique: true, index: true }) email!: string;
  @Prop({ required: true }) name!: string;
  @Prop({ required: true, select: false }) passwordHash!: string;
  @Prop({ type: String, default: null, select: false }) refreshTokenHash!: string | null;
}

export const UserSchema = SchemaFactory.createForClass(User);
