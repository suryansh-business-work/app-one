import type { Failure } from '../../shared/commands.ts';
import { t, type TextKey } from '../../shared/texts.ts';

/** An answer that is not a success. `status` 0 means that there was no answer at all. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;

  constructor(status: number, code: string, message = '', fields: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }

  /** The same call may work later: the item stays in the queue. */
  get passing(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  get signedOut(): boolean {
    return this.status === 401;
  }
}

const own: Readonly<Record<string, TextKey>> = {
  offline: 'error.offline', 'slow-down': 'error.slow', 'server-error': 'error.server', 'bad-request': 'error.input', 'api-version': 'error.input',
  'typed-content': 'error.input', 'not-found': 'error.notFound', link: 'error.link', download: 'error.download', checksum: 'error.checksum',
};

/** A failure for a window: the app's own words for what it knows, else the server's sentence. */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return { code: 'unknown', message: t('error.unknown'), fields: {} };
  const key = own[error.code];
  return { code: error.code, message: key ? t(key) : error.message || t('error.unknown'), fields: error.fields };
}
