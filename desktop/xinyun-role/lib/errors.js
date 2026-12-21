/**
 * lib/errors.js —— 统一错误信封（设计文档 §3.3）
 *
 * 形状：{ code, stage, archiveId, sessionId, message, retryable, detail?, fix? }
 * 所有模块只抛 XinyunError（或把底层错误包成它），不吞错、不静默降级。
 */

export class XinyunError extends Error {
  /**
   * @param {string} code 业务错误码（例如 ARCHIVE_BUSY / INIT_WRITE_FAILED / FILE_CORRUPT）
   * @param {string} message 人话说明
   * @param {{stage?: string, archiveId?: string|null, sessionId?: string|null, retryable?: boolean, detail?: unknown, fix?: string, cause?: unknown}} [options]
   */
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'XinyunError';
    this.code = code;
    this.stage = options.stage ?? 'archive';
    this.archiveId = options.archiveId ?? null;
    this.sessionId = options.sessionId ?? null;
    this.retryable = options.retryable === true;
    if (options.detail !== undefined) this.detail = options.detail;
    if (options.fix !== undefined) this.fix = options.fix;
  }

  toJSON() {
    return {
      code: this.code,
      stage: this.stage,
      archiveId: this.archiveId,
      sessionId: this.sessionId,
      message: this.message,
      retryable: this.retryable,
      ...(this.detail === undefined ? {} : { detail: this.detail }),
      ...(this.fix === undefined ? {} : { fix: this.fix }),
    };
  }
}

export function isXinyunError(error) {
  return error instanceof XinyunError;
}

export function asXinyunError(error, fallbackCode, message, options = {}) {
  if (error instanceof XinyunError) return error;
  const causeMessage = error instanceof Error ? error.message : String(error);
  return new XinyunError(fallbackCode, `${message}：${causeMessage}`, { ...options, cause: error });
}
