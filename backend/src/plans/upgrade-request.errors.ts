export type UpgradeRequestErrorCode =
  | 'UPGRADE_REQUEST_ALREADY_PENDING'
  | 'INVALID_REQUESTED_PLAN'
  | 'CANNOT_REQUEST_CURRENT_PLAN'
  | 'PLAN_DOWNGRADE_NOT_ALLOWED_FOR_REQUEST'
  | 'UPGRADE_REQUEST_NOT_FOUND'
  | 'UPGRADE_REQUEST_NOT_PENDING'
  | 'PLAN_NOT_FOUND';

export class UpgradeRequestError extends Error {
  readonly statusCode: number;
  readonly code: UpgradeRequestErrorCode;

  constructor(
    code: UpgradeRequestErrorCode,
    message: string,
    statusCode: number,
  ) {
    super(message);
    this.name = 'UpgradeRequestError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function toUpgradeRequestResponse(
  error: UpgradeRequestError,
): Record<string, unknown> {
  return {
    success: false,
    code: error.code,
    error: error.message,
  };
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: string }).code === '23505'
  );
}
