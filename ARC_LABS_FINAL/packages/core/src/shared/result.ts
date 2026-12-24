/**
 * Structured results and error codes shared by the main process, the preload
 * bridge and the renderer. Errors cross the IPC boundary as plain data.
 */
export const APP_ERROR_CODES = [
  'UNKNOWN',
  'INVALID_ARGUMENT',
  'IPC_FORBIDDEN',
  'IO_READ_FAILED',
  'IO_WRITE_FAILED',
  'FILE_NOT_FOUND',
  'FILE_TOO_LARGE',
  'FILE_TYPE_UNSUPPORTED',
  'PROJECT_PARSE_ERROR',
  'PROJECT_NOT_AN_OBJECT',
  'PROJECT_VERSION_MISSING',
  'PROJECT_VERSION_UNSUPPORTED',
  'PROJECT_SCHEMA_INVALID',
  'PROJECT_INTEGRITY_ERROR',
  'PROJECT_HANDLE_UNKNOWN',
  'RECENT_NOT_FOUND',
  'RECOVERY_NOT_FOUND',
  'RECOVERY_INVALID',
  'SAMPLE_NOT_FOUND',
  'CIRCUIT_NOT_FOUND',
  'CIRCUIT_LIBRARY_INVALID',
  'SETTINGS_INVALID',
  'COMMAND_INVALID',
  'MODULE_ERROR',
  /** `details[0]` says why (see AssistantProblem in ipc.ts). */
  'ASSISTANT_FAILED',
  /** `details[0]` says why (see SharingProblem in ipc.ts). */
  'SHARING_FAILED',
] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export interface ErrorInfo {
  code: AppErrorCode;
  /** Technical, non-localized description (for logs and detail views). */
  message: string;
  /** Optional detail lines, e.g. schema violations with JSON pointers. */
  details?: string[];
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorInfo };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = <T = never>(code: AppErrorCode, message: string, details?: string[]): Result<T> => ({
  ok: false,
  error: details && details.length > 0 ? { code, message, details } : { code, message },
});

/** Error type used inside one process; converted to `ErrorInfo` at boundaries. */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: string[];

  constructor(code: AppErrorCode, message: string, details?: string[]) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    if (details && details.length > 0) this.details = details;
  }
}

export function toErrorInfo(error: unknown): ErrorInfo {
  if (error instanceof AppError) {
    return error.details ? { code: error.code, message: error.message, details: error.details } : { code: error.code, message: error.message };
  }
  if (error instanceof Error) return { code: 'UNKNOWN', message: error.message };
  return { code: 'UNKNOWN', message: String(error) };
}

export function isErrorCode(value: unknown): value is AppErrorCode {
  return typeof value === 'string' && (APP_ERROR_CODES as readonly string[]).includes(value);
}
