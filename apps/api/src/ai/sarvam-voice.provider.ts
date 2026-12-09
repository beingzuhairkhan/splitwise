import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

const SarvamResponseSchema = z.object({
  request_id: z.string().optional(),
  transcript: z.string().min(1),
  language_code: z.string().nullable().optional(),
  language_probability: z.number().min(0).max(1).optional(),
});

@Injectable()
export class SarvamVoiceProvider {
  async transcribe(buffer: Buffer, mimeType: string, filename: string) {
    const key = process.env.SARVAM_API_KEY;
    if (!key) throw new ServiceUnavailableException('Sarvam is not configured');
    let response: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const form = new FormData();
        form.append('file', new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
        form.append('model', process.env.SARVAM_MODEL || 'saaras:v4');
        form.append('mode', 'transcribe');
        response = await fetch('https://api.sarvam.ai/speech-to-text', {
          method: 'POST',
          headers: { 'api-subscription-key': key },
          body: form,
          signal: AbortSignal.timeout(30_000),
        });
        if (response.status !== 429 && response.status < 500) break;
      } catch {
        if (attempt === 1) throw new ServiceUnavailableException('Sarvam speech recognition timed out or is unavailable');
      }
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 350 + Math.random() * 200));
    }
    if (!response) throw new ServiceUnavailableException('Sarvam speech recognition is unavailable');
    if (!response.ok) {
      const status = response.status;
      if (status === 401 || status === 403) throw new ServiceUnavailableException('Sarvam authentication failed');
      if (status === 429 || status >= 500) throw new ServiceUnavailableException(`Sarvam temporarily unavailable (${status})`);
      throw new ServiceUnavailableException(`Sarvam rejected the audio (${status})`);
    }
    try {
      return SarvamResponseSchema.parse(await response.json());
    } catch {
      throw new ServiceUnavailableException('Sarvam returned an invalid transcript response');
    }
  }
}
