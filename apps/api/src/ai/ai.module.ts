import { Module } from '@nestjs/common';
import { GeminiReceiptProvider } from './gemini-receipt.provider';
import { GroqAssignmentProvider } from './groq-assignment.provider';
import { SarvamVoiceProvider } from './sarvam-voice.provider';

@Module({
  providers: [GeminiReceiptProvider, GroqAssignmentProvider, SarvamVoiceProvider],
  exports: [GeminiReceiptProvider, GroqAssignmentProvider, SarvamVoiceProvider],
})
export class AiModule {}
