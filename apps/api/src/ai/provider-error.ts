export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code: number | string,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
