// Contact form logic: builds the GraphQL request, interprets the result and updates the form.
// Kept out of the .astro component so it can be unit-tested (tests/unit/contact.test.ts).
import SUBMIT_CONTACT from './submit-contact.graphql?raw';

export const FIELDS = ['name', 'email', 'company', 'message'] as const;
export type Field = (typeof FIELDS)[number];

export interface ContactInput {
  name: string;
  email: string;
  company: string | null;
  message: string;
  website: string | null;
}

export interface FieldError {
  field: string;
  message: string;
}

export type SubmitResult =
  | { __typename: 'SubmitContactSuccess'; id: string }
  | { __typename: 'ValidationError'; fields: FieldError[] }
  | { __typename: 'RateLimitedError'; retryAfterSeconds: number };

export type Outcome =
  | { kind: 'success' }
  | { kind: 'invalid'; fields: FieldError[] }
  | { kind: 'rate-limited'; minutes: number }
  | { kind: 'error' };

type FetchLike = (url: string, init: RequestInit) => Promise<{ json(): Promise<unknown> }>;

export const ENDPOINT = '/api/graphql';

/** Reads the form values; empty optional fields become null. */
export function readInput(data: FormData): ContactInput {
  const value = (k: string) => {
    const v = data.get(k);
    return typeof v === 'string' ? v : '';
  };
  return {
    name: value('name'),
    email: value('email'),
    company: value('company') || null,
    message: value('message'),
    website: value('website') || null,
  };
}

export function requestBody(input: ContactInput): string {
  return JSON.stringify({ operationName: 'SubmitContact', query: SUBMIT_CONTACT, variables: { input } });
}

/** Turns the API response into what the form should show. Anything unexpected is an error. */
export function toOutcome(body: unknown): Outcome {
  const result = (body as { data?: { submitContact?: SubmitResult } } | null)?.data?.submitContact;
  switch (result?.__typename) {
    case 'SubmitContactSuccess':
      return { kind: 'success' };
    case 'ValidationError':
      return { kind: 'invalid', fields: result.fields };
    case 'RateLimitedError':
      return { kind: 'rate-limited', minutes: Math.max(1, Math.ceil(result.retryAfterSeconds / 60)) };
    default:
      return { kind: 'error' };
  }
}

export async function submitContact(input: ContactInput, fetchImpl: FetchLike): Promise<Outcome> {
  try {
    const res = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: requestBody(input),
    });
    return toOutcome(await res.json());
  } catch {
    return { kind: 'error' };
  }
}

export function statusMessage(outcome: Outcome): string {
  switch (outcome.kind) {
    case 'success':
      return 'Thanks! We got your message and will reply by email.';
    case 'invalid':
      return 'Please fix the highlighted fields.';
    case 'rate-limited':
      return `Too many messages from your network. Try again in about ${outcome.minutes} minute${outcome.minutes === 1 ? '' : 's'}.`;
    case 'error':
      return 'We could not send your message. Check your connection and try again; your text is still here.';
  }
}

function setError(form: HTMLFormElement, prefix: string, field: string, message: string): void {
  const error = form.querySelector(`#${prefix}-${field}-error`);
  const input = form.querySelector(`#${prefix}-${field}`);
  if (error) error.textContent = message;
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}

export interface BindOptions {
  /** Id prefix of the form's fields: `#<prefix>-email`, `#<prefix>-email-error` and `#<prefix>-status`. */
  prefix?: string;
  /** Builds the API input. Forms other than the contact form compose their message here. */
  toInput?: (data: FormData) => ContactInput;
  /** Runs after a successful send, before the form is reset. */
  onSuccess?: () => void;
}

/** Wires the form: validation messages beside fields, one submission at a time, input kept on failure. */
export function bindContactForm(form: HTMLFormElement, fetchImpl: FetchLike, options: BindOptions = {}): void {
  const { prefix = 'cf', toInput = readInput, onSuccess } = options;
  const status = form.querySelector<HTMLElement>(`#${prefix}-status`);
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!status || !button || button.disabled) return;
    FIELDS.forEach((f) => setError(form, prefix, f, ''));
    button.disabled = true;
    status.textContent = 'Sending…';
    status.dataset['state'] = '';
    const outcome = await submitContact(toInput(new FormData(form)), fetchImpl);
    status.textContent = statusMessage(outcome);
    status.dataset['state'] = outcome.kind === 'success' ? 'ok' : 'error';
    if (outcome.kind === 'success') {
      onSuccess?.();
      form.reset();
    }
    if (outcome.kind === 'invalid') {
      outcome.fields.forEach((f) => setError(form, prefix, f.field, f.message));
      form.querySelector<HTMLElement>(`#${prefix}-${outcome.fields[0]?.field ?? 'name'}`)?.focus();
    }
    button.disabled = false;
  });
}
