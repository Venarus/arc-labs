/**
 * Error and validation types shared by all engine subsystems.
 *
 * Errors carry a stable machine readable code plus parameters. User visible text is
 * produced by the localization layer (`error.<CODE>` message keys), Turkish by default.
 */

export const ENGINE_ERROR_CODES = [
  'PROJECT_INVALID',
  'SCHEMA_VERSION_UNSUPPORTED',
  'ID_INVALID',
  'ID_DUPLICATE',
  'COMPONENT_NOT_FOUND',
  'DEFINITION_NOT_FOUND',
  'DEFINITION_INVALID',
  'PIN_NOT_FOUND',
  'WIRE_NOT_FOUND',
  'NET_NOT_FOUND',
  'CONTACT_NOT_FOUND',
  'CONNECTION_SAME_PIN',
  'CONNECTION_SAME_COMPONENT',
  'CONNECTION_INCOMPATIBLE',
  'CONNECTION_OCCUPIED',
  'CONNECTION_DUPLICATE',
  'CONNECTION_MISALIGNED',
  'WIRE_ENDPOINT_INVALID',
  'WIRE_ROUTE_INVALID',
  'WIRE_COLOR_INVALID',
  'TRANSFORM_INVALID',
  'COMMAND_INVALID',
  'COMPONENT_LOCKED',
  'PLACEMENT_COLLISION',
  'PLACEMENT_REQUIRES_HOST',
  'PLACEMENT_TILT_NOT_ALLOWED',
  'ASSET_PATH_UNSAFE',
  'ASSET_LOAD_FAILED',
  'ASSET_FORMAT_UNSUPPORTED',
  'ASSET_UNITS_UNSUPPORTED',
  'ASSET_EMPTY',
  'ASSET_SCALE_MISMATCH',
  'ASSET_METADATA_MISSING',
  'ASSET_DEFINITION_MISMATCH',
  'ASSET_PIN_ANCHOR_MISSING',
  'ASSET_PIN_ANCHOR_MISMATCH',
  'ASSET_PIN_ANCHOR_UNKNOWN',
  'ASSET_BINDING_NODE_MISSING',
  'ENGINE_DISPOSED',
  'ENGINE_NOT_MOUNTED',
  'WEBGL_UNAVAILABLE',
  'SIMULATION_UNAVAILABLE',
  'SIMULATION_STATE_INVALID',
  'HISTORY_UNAVAILABLE',
] as const;

export type EngineErrorCode = (typeof ENGINE_ERROR_CODES)[number];

export type MessageParams = Record<string, string | number>;

export type IssueSeverity = 'error' | 'warning';

export interface ValidationIssue {
  code: EngineErrorCode;
  severity: IssueSeverity;
  /** Parameters for the localized message. */
  params: MessageParams;
  /** JSON-pointer-like location of the problem, when known. */
  path?: string;
}

export function issue(
  code: EngineErrorCode,
  params: MessageParams = {},
  options: { severity?: IssueSeverity; path?: string } = {},
): ValidationIssue {
  const result: ValidationIssue = {
    code,
    severity: options.severity ?? 'error',
    params,
  };
  if (options.path !== undefined) {
    result.path = options.path;
  }
  return result;
}

export function hasErrors(issues: readonly ValidationIssue[]): boolean {
  return issues.some((entry) => entry.severity === 'error');
}

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  readonly params: MessageParams;
  readonly issues: readonly ValidationIssue[];

  constructor(code: EngineErrorCode, params: MessageParams = {}, issues: readonly ValidationIssue[] = []) {
    const detail = Object.entries(params)
      .map(([key, value]) => `${key}=${String(value)}`)
      .join(', ');
    super(detail ? `${code} (${detail})` : code);
    this.name = 'EngineError';
    this.code = code;
    this.params = params;
    this.issues = issues;
  }

  static fromIssues(issues: readonly ValidationIssue[]): EngineError {
    const first = issues.find((entry) => entry.severity === 'error') ?? issues[0];
    if (!first) {
      return new EngineError('COMMAND_INVALID');
    }
    return new EngineError(first.code, first.params, issues);
  }
}

export function isEngineError(value: unknown): value is EngineError {
  return value instanceof EngineError;
}
