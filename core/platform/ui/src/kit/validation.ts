import type { ZodType } from 'zod';
import { t } from '../i18n/texts.ts';

/** Messages by field path ("lines.0.label") from a failed zod parse: the first message of each path. */
export function zodErrors(error: { issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.map(String).join('.') || '_';
    out[key] ??= t(issue.message);
  }
  return out;
}

export type Checked<T> = { ok: true; value: T; errors: Record<string, never> } | { ok: false; value: null; errors: Record<string, string> };

/** Parses `input` with `schema`: the parsed value, or the messages by field path. */
export function check<T>(schema: ZodType<T>, input: unknown): Checked<T> {
  const result = schema.safeParse(input);
  return result.success ? { ok: true, value: result.data, errors: {} } : { ok: false, value: null, errors: zodErrors(result.error) };
}
