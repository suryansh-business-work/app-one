// Greeting logic for the home page form: validation that mirrors the server, the GraphQL request and the form
// wiring. Kept out of the .astro component so it can be unit-tested (tests/unit/greet.test.ts).
import GREET from './greet.graphql?raw';

/** Longest name the server accepts, counted in characters after trimming. */
export const MAX_NAME_LENGTH = 50;
/** How long to wait for the server before giving up. */
export const TIMEOUT_MS = 10_000;
export const DEFAULT_API_URL = 'http://localhost:8080';

// C0 and C1 control characters, including DEL.
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/u;

export type Validation = { ok: true; name: string } | { ok: false; message: string };

export type GreetOutcome =
  | { kind: 'greeting'; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'error'; message: string };

export type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

interface FieldError {
  field: string;
  message: string;
}

type GreetResult =
  | { __typename: 'Greeting'; message: string }
  | { __typename: 'ValidationError'; fields: FieldError[] };

export const MESSAGES = {
  tooLong: `Use ${MAX_NAME_LENGTH} characters or fewer.`,
  control: 'Remove control characters from the name.',
  invalid: 'Check the name and try again.',
  network: 'Could not reach the server. Check your connection and try again.',
  timeout: 'The server took too long to answer. Try again.',
  server: 'Something went wrong on the server. Try again.',
} as const;

/** The server origin from the build environment; empty or missing means the local server. */
export function apiUrlFrom(env: { PUBLIC_API_URL?: string | undefined }): string {
  const url = env.PUBLIC_API_URL?.trim();
  return (url || DEFAULT_API_URL).replace(/\/+$/, '');
}

export const API_URL = apiUrlFrom(import.meta.env);

/** Same rules as the server: trimmed, may be empty, at most 50 characters, no control characters. */
export function validateName(raw: string): Validation {
  const name = raw.trim();
  if (Array.from(name).length > MAX_NAME_LENGTH) return { ok: false, message: MESSAGES.tooLong };
  if (CONTROL_CHARS.test(name)) return { ok: false, message: MESSAGES.control };
  return { ok: true, name };
}

export function requestBody(name: string): string {
  return JSON.stringify({ operationName: 'Greet', query: GREET, variables: { name: name === '' ? null : name } });
}

/** Turns the API response into what the form shows. Anything unexpected is a server error. */
export function toOutcome(body: unknown): GreetOutcome {
  const result = (body as { data?: { greet?: GreetResult | null } | null } | null)?.data?.greet;
  switch (result?.__typename) {
    case 'Greeting':
      return { kind: 'greeting', message: result.message };
    case 'ValidationError':
      return { kind: 'invalid', message: result.fields[0]?.message ?? MESSAGES.invalid };
    default:
      return { kind: 'error', message: MESSAGES.server };
  }
}

/** Validates `raw`, then asks the server for the greeting. Never throws. */
export async function greet(
  raw: string,
  fetchImpl: FetchLike,
  apiUrl: string = API_URL,
  timeoutMs: number = TIMEOUT_MS,
): Promise<GreetOutcome> {
  const checked = validateName(raw);
  if (!checked.ok) return { kind: 'invalid', message: checked.message };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${apiUrl}/api/graphql`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: requestBody(checked.name),
      signal: controller.signal,
    });
    if (!res.ok) return { kind: 'error', message: MESSAGES.server };
    return toOutcome(await res.json());
  } catch {
    return { kind: 'error', message: controller.signal.aborted ? MESSAGES.timeout : MESSAGES.network };
  } finally {
    clearTimeout(timer);
  }
}

/** Wires the form: inline validation, one request at a time, the greeting announced in the live region. */
export function bindGreetForm(form: HTMLFormElement, fetchImpl: FetchLike): void {
  const input = form.querySelector<HTMLInputElement>('#greet-name');
  const error = form.querySelector<HTMLElement>('#greet-name-error');
  const result = form.querySelector<HTMLElement>('#greet-result');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!input || !error || !result || !button) return;

  const showError = (message: string) => {
    error.textContent = message;
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  };

  input.addEventListener('input', () => {
    const checked = validateName(input.value);
    showError(checked.ok ? '' : checked.message);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    result.dataset['state'] = 'loading';
    result.textContent = 'Greeting…';
    const outcome = await greet(input.value, fetchImpl);
    button.disabled = false;
    form.removeAttribute('aria-busy');
    if (outcome.kind === 'invalid') {
      showError(outcome.message);
      result.dataset['state'] = '';
      result.textContent = '';
      input.focus();
      return;
    }
    showError('');
    result.dataset['state'] = outcome.kind === 'greeting' ? 'ok' : 'error';
    result.textContent = outcome.message;
  });
}
