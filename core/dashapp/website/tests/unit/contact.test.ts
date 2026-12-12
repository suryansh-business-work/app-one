// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  ENDPOINT,
  bindContactForm,
  readInput,
  requestBody,
  statusMessage,
  submitContact,
  toOutcome,
  type ContactInput,
} from '../../src/scripts/contact';

const input: ContactInput = { name: 'Asha', email: 'a@example.com', company: null, message: 'Build an app', website: null };
const ok = (body: unknown) => vi.fn(async () => ({ json: async () => body }));
const success = { data: { submitContact: { __typename: 'SubmitContactSuccess', id: 'x' } } };

describe('readInput', () => {
  it('reads values and turns empty optional fields into null', () => {
    const d = new FormData();
    d.set('name', 'Asha');
    d.set('email', 'a@example.com');
    d.set('company', '');
    d.set('message', 'Hi there team');
    expect(readInput(d)).toEqual({ name: 'Asha', email: 'a@example.com', company: null, message: 'Hi there team', website: null });
  });

  it('keeps filled optional fields and ignores files', () => {
    const d = new FormData();
    d.set('company', 'Acme');
    d.set('website', 'http://bot');
    d.set('name', new Blob(['x']));
    expect(readInput(d)).toMatchObject({ name: '', company: 'Acme', website: 'http://bot' });
  });
});

describe('requestBody', () => {
  it('sends the SubmitContact operation with the input as variables', () => {
    const body = JSON.parse(requestBody(input));
    expect(body.operationName).toBe('SubmitContact');
    expect(body.query).toContain('mutation SubmitContact($input: SubmitContactInput!)');
    expect(body.variables).toEqual({ input });
  });
});

describe('toOutcome', () => {
  it('maps each result type', () => {
    expect(toOutcome(success)).toEqual({ kind: 'success' });
    const fields = [{ field: 'email', message: 'Bad' }];
    expect(toOutcome({ data: { submitContact: { __typename: 'ValidationError', fields } } })).toEqual({ kind: 'invalid', fields });
    expect(toOutcome({ data: { submitContact: { __typename: 'RateLimitedError', retryAfterSeconds: 61 } } })).toEqual({ kind: 'rate-limited', minutes: 2 });
    expect(toOutcome({ data: { submitContact: { __typename: 'RateLimitedError', retryAfterSeconds: 0 } } })).toEqual({ kind: 'rate-limited', minutes: 1 });
  });

  it('treats GraphQL errors and odd bodies as errors', () => {
    expect(toOutcome({ errors: [{ message: 'x' }] })).toEqual({ kind: 'error' });
    expect(toOutcome(null)).toEqual({ kind: 'error' });
    expect(toOutcome({ data: { submitContact: { __typename: 'Other' } } })).toEqual({ kind: 'error' });
  });
});

describe('submitContact', () => {
  it('posts JSON to the API', async () => {
    const f = ok(success);
    await expect(submitContact(input, f)).resolves.toEqual({ kind: 'success' });
    expect(f).toHaveBeenCalledWith(ENDPOINT, expect.objectContaining({ method: 'POST', headers: { 'content-type': 'application/json' } }));
  });

  it('reports network and parse failures as errors', async () => {
    await expect(submitContact(input, vi.fn(async () => Promise.reject(new Error('offline'))))).resolves.toEqual({ kind: 'error' });
    const badJson = vi.fn(async () => ({ json: async () => Promise.reject(new SyntaxError('x')) }));
    await expect(submitContact(input, badJson)).resolves.toEqual({ kind: 'error' });
  });
});

describe('statusMessage', () => {
  it('has a message for every outcome', () => {
    expect(statusMessage({ kind: 'success' })).toMatch(/Thanks/);
    expect(statusMessage({ kind: 'invalid', fields: [] })).toMatch(/fix the highlighted/);
    expect(statusMessage({ kind: 'rate-limited', minutes: 1 })).toMatch(/about 1 minute\./);
    expect(statusMessage({ kind: 'rate-limited', minutes: 3 })).toMatch(/about 3 minutes\./);
    expect(statusMessage({ kind: 'error' })).toMatch(/still here/);
  });
});

function renderForm(): HTMLFormElement {
  document.body.innerHTML = `
    <form id="contact-form">
      ${['name', 'email', 'company', 'message']
        .map((f) => `<input id="cf-${f}" name="${f}" /><p id="cf-${f}-error"></p>`)
        .join('')}
      <input id="cf-website" name="website" />
      <button type="submit">Send</button>
      <p id="cf-status"></p>
    </form>`;
  const form = document.querySelector('form') as HTMLFormElement;
  // Typed values (not default attributes), so form.reset() visibly clears them.
  for (const f of ['name', 'email', 'company', 'message']) (form.querySelector(`#cf-${f}`) as HTMLInputElement).value = `v-${f}`;
  return form;
}

const submit = async (form: HTMLFormElement) => {
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(form.querySelector('button')?.disabled).toBe(false));
};

describe('bindContactForm', () => {
  it('shows success and clears the form', async () => {
    const form = renderForm();
    bindContactForm(form, ok(success));
    await submit(form);
    expect(form.querySelector('#cf-status')?.textContent).toMatch(/Thanks/);
    expect(form.querySelector<HTMLElement>('#cf-status')?.dataset['state']).toBe('ok');
    expect(form.querySelector<HTMLInputElement>('#cf-name')?.value).toBe('');
  });

  it('shows field errors, focuses the first one and keeps the input', async () => {
    const form = renderForm();
    const fields = [{ field: 'email', message: 'Enter a valid email address.' }];
    bindContactForm(form, ok({ data: { submitContact: { __typename: 'ValidationError', fields } } }));
    await submit(form);
    expect(form.querySelector('#cf-email-error')?.textContent).toBe('Enter a valid email address.');
    expect(form.querySelector('#cf-email')?.getAttribute('aria-invalid')).toBe('true');
    expect(form.querySelector('#cf-name')?.getAttribute('aria-invalid')).toBe('false');
    expect(document.activeElement?.id).toBe('cf-email');
    expect(form.querySelector<HTMLInputElement>('#cf-message')?.value).toBe('v-message');
  });

  it('focuses the name field when the error list is empty', async () => {
    const form = renderForm();
    bindContactForm(form, ok({ data: { submitContact: { __typename: 'ValidationError', fields: [] } } }));
    await submit(form);
    expect(document.activeElement?.id).toBe('cf-name');
  });

  it('shows an error state and keeps the input when sending fails', async () => {
    const form = renderForm();
    bindContactForm(form, vi.fn(async () => Promise.reject(new Error('offline'))));
    await submit(form);
    expect(form.querySelector<HTMLElement>('#cf-status')?.dataset['state']).toBe('error');
    expect(form.querySelector<HTMLInputElement>('#cf-email')?.value).toBe('v-email');
  });

  it('ignores a second submit while one is pending', async () => {
    const form = renderForm();
    let release: (v: { json(): Promise<unknown> }) => void = () => {};
    const f = vi.fn(() => new Promise<{ json(): Promise<unknown> }>((r) => (release = r)));
    bindContactForm(form, f);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(f).toHaveBeenCalledTimes(1);
    expect(form.querySelector('#cf-status')?.textContent).toBe('Sending…');
    release({ json: async () => success });
    await vi.waitFor(() => expect(form.querySelector('button')?.disabled).toBe(false));
  });

  it('does nothing without a status element or button', async () => {
    document.body.innerHTML = '<form id="contact-form"><input id="cf-name" name="name" /></form>';
    const form = document.querySelector('form') as HTMLFormElement;
    const f = ok(success);
    bindContactForm(form, f);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(f).not.toHaveBeenCalled();
  });

  it('tolerates missing error elements for a field', async () => {
    document.body.innerHTML = '<form><input name="name" value="x" /><button type="submit">S</button><p id="cf-status"></p></form>';
    const form = document.querySelector('form') as HTMLFormElement;
    bindContactForm(form, ok({ data: { submitContact: { __typename: 'ValidationError', fields: [{ field: 'zzz', message: 'm' }] } } }));
    await submit(form);
    expect(form.querySelector('#cf-status')?.textContent).toMatch(/fix the highlighted/);
  });

  it('uses another id prefix, a custom input builder and a success hook', async () => {
    document.body.innerHTML = `
      <form>
        <input id="bk-name" name="name" /><p id="bk-name-error"></p>
        <input id="bk-message" name="message" /><p id="bk-message-error"></p>
        <button type="submit">Send</button><p id="bk-status"></p>
      </form>`;
    const form = document.querySelector('form') as HTMLFormElement;
    (form.querySelector('#bk-name') as HTMLInputElement).value = 'Asha';
    const order: string[] = [];
    const toInput = vi.fn((d: FormData) => ({ ...readInput(d), message: 'composed message' }));
    const f = ok(success);
    bindContactForm(form, f, {
      prefix: 'bk',
      toInput,
      onSuccess: () => order.push(`hook:${(form.querySelector('#bk-name') as HTMLInputElement).value}`),
    });
    await submit(form);
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).variables.input.message).toBe('composed message');
    expect(form.querySelector('#bk-status')?.textContent).toMatch(/Thanks/);
    // The hook sees the values before the form is reset.
    expect(order).toEqual(['hook:Asha']);
    expect((form.querySelector('#bk-name') as HTMLInputElement).value).toBe('');
  });

  it('shows errors and focus under the custom prefix', async () => {
    document.body.innerHTML = `
      <form>
        <textarea id="mb-message" name="message"></textarea><p id="mb-message-error"></p>
        <button type="submit">Send</button><p id="mb-status"></p>
      </form>`;
    const form = document.querySelector('form') as HTMLFormElement;
    const fields = [{ field: 'message', message: 'Too short.' }];
    bindContactForm(form, ok({ data: { submitContact: { __typename: 'ValidationError', fields } } }), { prefix: 'mb' });
    await submit(form);
    expect(form.querySelector('#mb-message-error')?.textContent).toBe('Too short.');
    expect(document.activeElement?.id).toBe('mb-message');
  });
});
