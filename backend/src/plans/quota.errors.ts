export type QuotaErrorCode =
  | 'PROJECT_LIMIT_EXCEEDED'
  | 'STORAGE_LIMIT_EXCEEDED'
  | 'UPLOAD_SIZE_LIMIT_EXCEEDED';

export class QuotaExceededError extends Error {
  readonly statusCode: number;
  readonly code: QuotaErrorCode;
  readonly payload: Record<string, number>;

  constructor(
    code: QuotaErrorCode,
    message: string,
    payload: Record<string, number>,
    statusCode = 403,
  ) {
    super(message);
    this.name = 'QuotaExceededError';
    this.code = code;
    this.payload = payload;
    this.statusCode = statusCode;
  }
}

export function toQuotaResponse(error: QuotaExceededError): Record<string, unknown> {
  return {
    success: false,
    code: error.code,
    error: error.message,
    ...error.payload,
  };
}
