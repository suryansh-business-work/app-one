// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  API_URL,
  DEFAULT_API_URL,
  MAX_NAME_LENGTH,
  MESSAGES,
  apiUrlFrom,
  bindGreetForm,
  greet,
  requestBody,
  toOutcome,
  validateName,
  type FetchLike,
} from '../../src/lib/greet';

const respond = (body: unknown, ok = true): FetchLike => vi.fn(async () => ({ ok, json: async () => body }));
const greeting = (message: string) => ({ data: { greet: { __typename: 'Greeting', message } } });

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('apiUrlFrom', () => {
  it('uses the configured origin without trailing slashes', () => {
    expect(apiUrlFrom({ PUBLIC_API_URL: ' https://api.example.com// ' })).toBe('https://api.example.com');
  });

  it('falls back to the local server when unset or blank', () => {
    expect(apiUrlFrom({})).toBe(DEFAULT_API_URL);
    expect(apiUrlFrom({ PUBLIC_API_URL: '   ' })).toBe(DEFAULT_API_URL);
    expect(API_URL).toBe(DEFAULT_API_URL);
  });
});

describe('validateName', () => {
  it('trims the name and allows an empty one', () => {
    expect(validateName('  Asha  ')).toEqual({ ok: true, name: 'Asha' });
    expect(validateName('   ')).toEqual({ ok: true, name: '' });
  });

  it('counts characters, not UTF-16 units, up to the limit', () => {
    expect(validateName('😀'.repeat(MAX_NAME_LENGTH))).toEqual({ ok: true, name: '😀'.repeat(MAX_NAME_LENGTH) });
    expect(validateName('a'.repeat(MAX_NAME_LENGTH + 1))).toEqual({ ok: false, message: MESSAGES.tooLong });
  });

  it('rejects control characters inside the name', () => {
    expect(validateName('As\u0007ha')).toEqual({ ok: false, message: MESSAGES.control });
    expect(validateName('As\u0085ha')).toEqual({ ok: false, message: MESSAGES.control });
  });
});

describe('requestBody', () => {
  it('sends the Greet operation with the name, or null for an empty name', () => {
    const body = JSON.parse(requestBody('Asha'));
    expect(body.operationName).toBe('Greet');
    expect(body.query).toContain('query Greet($name: String)');
    expect(body.variables).toEqual({ name: 'Asha' });
    expect(JSON.parse(requestBody('')).variables).toEqual({ name: null });
  });
});

describe('toOutcome', () => {
  it('reads a greeting', () => {
    expect(toOutcome(greeting('Hello, Asha!'))).toEqual({ kind: 'greeting', message: 'Hello, Asha!' });
  });

  it('reads the first validation message, or a default', () => {
    const fields = [{ field: 'name', message: 'Too long' }];
    expect(toOutcome({ data: { greet: { __typename: 'ValidationError', fields } } })).toEqual({ kind: 'invalid', message: 'Too long' });
    expect(toOutcome({ data: { greet: { __typename: 'ValidationError', fields: [] } } })).toEqual({ kind: 'invalid', message: MESSAGES.invalid });
  });

  it('treats GraphQL errors and anything unexpected as a server error', () => {
    const error = { kind: 'error', message: MESSAGES.server };
    expect(toOutcome({ data: null, errors: [{ message: 'boom' }] })).toEqual(error);
    expect(toOutcome({ data: { greet: null } })).toEqual(error);
    expect(toOutcome(null)).toEqual(error);
  });
});

describe('greet', () => {
  it('posts the request to the API and returns the greeting', async () => {
    const fetchImpl = respond(greeting('Hello, Asha!'));
    await expect(greet(' Asha ', fetchImpl, 'https://api.example.com')).resolves.toEqual({ kind: 'greeting', message: 'Hello, Asha!' });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0]!;
    expect(url).toBe('https://api.example.com/api/graphql');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string).variables).toEqual({ name: 'Asha' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('uses the default API URL', async () => {
    const fetchImpl = respond(greeting('Hello, World!'));
    await greet('', fetchImpl);
    expect(vi.mocked(fetchImpl).mock.calls[0]![0]).toBe(`${DEFAULT_API_URL}/api/graphql`);
  });

  it('does not call the server for an invalid name', async () => {
    const fetchImpl = respond(greeting('x'));
    await expect(greet('a'.repeat(51), fetchImpl)).resolves.toEqual({ kind: 'invalid', message: MESSAGES.tooLong });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports a failed HTTP status as a server error', async () => {
    await expect(greet('Asha', respond({}, false))).resolves.toEqual({ kind: 'error', message: MESSAGES.server });
  });

  it('reports a network failure', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(greet('Asha', fetchImpl)).resolves.toEqual({ kind: 'error', message: MESSAGES.network });
  });

  it('gives up after the timeout', async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn<FetchLike>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const pending = greet('Asha', fetchImpl, DEFAULT_API_URL, 50);
    await vi.advanceTimersByTimeAsync(50);
    await expect(pending).resolves.toEqual({ kind: 'error', message: MESSAGES.timeout });
  });
});

function renderForm(): HTMLFormElement {
  document.body.innerHTML = `
    <form id="greet-form">
      <input id="greet-name" name="name" />
      <p id="greet-name-error"></p>
      <button type="submit">Greet</button>
      <p id="greet-result"></p>
    </form>`;
  return document.querySelector('form')!;
}

const el = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const input = () => document.querySelector<HTMLInputElement>('#greet-name')!;
const button = () => document.querySelector<HTMLButtonElement>('button')!;

async function submit(form: HTMLFormElement): Promise<void> {
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(button().disabled).toBe(false));
}

describe('bindGreetForm', () => {
  it('does nothing when the form is missing its parts', () => {
    document.body.innerHTML = '<form></form>';
    const fetchImpl = respond(greeting('x'));
    const form = document.querySelector('form')!;
    bindGreetForm(form, fetchImpl);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('validates while typing and clears the error when fixed', () => {
    const form = renderForm();
    bindGreetForm(form, respond(greeting('x')));
    input().value = 'a'.repeat(51);
    input().dispatchEvent(new Event('input'));
    expect(el('#greet-name-error').textContent).toBe(MESSAGES.tooLong);
    expect(input().getAttribute('aria-invalid')).toBe('true');
    input().value = 'Asha';
    input().dispatchEvent(new Event('input'));
    expect(el('#greet-name-error').textContent).toBe('');
    expect(input().getAttribute('aria-invalid')).toBe('false');
  });

  it('shows the greeting and a loading state while waiting', async () => {
    const form = renderForm();
    let release: () => void = () => {};
    const fetchImpl = vi.fn<FetchLike>(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true, json: async () => greeting('Hello, Asha!') });
        }),
    );
    bindGreetForm(form, fetchImpl);
    input().value = 'Asha';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(button().disabled).toBe(true);
    expect(form.getAttribute('aria-busy')).toBe('true');
    expect(el('#greet-result').dataset['state']).toBe('loading');
    // A second submit while waiting is ignored.
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    release();
    await vi.waitFor(() => expect(button().disabled).toBe(false));
    expect(form.hasAttribute('aria-busy')).toBe(false);
    expect(el('#greet-result').textContent).toBe('Hello, Asha!');
    expect(el('#greet-result').dataset['state']).toBe('ok');
  });

  it('shows a validation error beside the field and focuses it', async () => {
    const form = renderForm();
    bindGreetForm(form, respond(greeting('x')));
    input().value = 'a'.repeat(51);
    await submit(form);
    expect(el('#greet-name-error').textContent).toBe(MESSAGES.tooLong);
    expect(el('#greet-result').textContent).toBe('');
    expect(document.activeElement).toBe(input());
  });

  it('shows a server error in the result area and keeps the name', async () => {
    const form = renderForm();
    bindGreetForm(form, respond({}, false));
    input().value = 'Asha';
    await submit(form);
    expect(el('#greet-result').textContent).toBe(MESSAGES.server);
    expect(el('#greet-result').dataset['state']).toBe('error');
    expect(input().value).toBe('Asha');
  });
});
