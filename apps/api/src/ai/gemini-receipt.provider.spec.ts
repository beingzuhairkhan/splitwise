import { Logger } from '@nestjs/common';
import { GeminiReceiptProvider } from './gemini-receipt.provider';

describe('GeminiReceiptProvider model fallback', () => {
  it('uses the supported default model when the configured model returns 404', async () => {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousModel = process.env.GEMINI_MODEL;
    const previousFetch = global.fetch;
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-2.8-flash';

    const extraction = {
      merchantName: 'Test Cafe',
      items: [{
        id: 'item-1',
        name: 'Coffee',
        quantity: 1,
        unitPricePaise: 450,
        totalPricePaise: 450,
        confidence: 0.95,
        uncertain: false,
      }],
      subtotalPaise: 450,
      taxPaise: 0,
      serviceChargePaise: 0,
      tipPaise: 0,
      discountPaise: 0,
      finalTotalPaise: 450,
      warnings: [],
    };
    const mockFetch = jest.fn()
      .mockResolvedValueOnce({ ok: false, status: 404 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(extraction) }] } }] }),
      } as Response);
    global.fetch = mockFetch;
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation();

    try {
      const result = await new GeminiReceiptProvider().extract(Buffer.from('synthetic image'), 'image/jpeg');

      expect(result.items).toHaveLength(1);
      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(String(mockFetch.mock.calls[0][0])).toContain('gemini-2.8-flash:generateContent');
      expect(String(mockFetch.mock.calls[1][0])).toContain('gemini-3.8-flash:generateContent');
      expect(warning).toHaveBeenCalledWith(
        'Gemini model gemini-2.8-flash was not found; retrying with gemini-3.8-flash',
      );
    } finally {
      if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
      else process.env.GEMINI_API_KEY = previousKey;
      if (previousModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = previousModel;
      global.fetch = previousFetch;
      warning.mockRestore();
    }
  });
});
