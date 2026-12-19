/** Ready-made templates, the AI writer, saving while typing, and which templates use a fragment. */
import { mockApi, record, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { EmailTemplates } from './EmailTemplates.tsx';
import { API, definition, M, member, page } from './fixtures.ts';
import { Fragments } from './Fragments.tsx';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), CodeEditor: (await import('./test/stubs.tsx')).CodeEditor }));

const admin = sessionAs('communications', 'admin');
const welcome = record({ name: 'welcome', channel: 'email', category: 'transactional', subject: 'Welcome', body: '<p>Hi</p>', fragment: 'f1', active: true }, { id: 't1', version: 3, updatedAt: '2026-12-01T10:00:00Z' });
const receipt = record({ name: 'receipt', channel: 'email', category: 'billing', subject: 'Your receipt', body: '<p>Paid</p>', description: 'After a payment', fragment: 'f2', active: true }, { id: 't2', version: 1, updatedAt: '2026-12-09T10:00:00Z' });
const alert = record({ name: 'alert', channel: 'email', category: 'service', subject: 'Alert', body: '<p>!</p>', fragment: 'f9', active: true }, { id: 't3', version: 1, updatedAt: '2026-12-05T10:00:00Z' });
const general = record({ name: 'General', key: 'general', header: '<p>Acme</p>', footer: '', active: true }, { id: 'f1', version: 2 });
const plain = record({ name: 'Plain', key: 'plain', header: '', footer: '', active: true }, { id: 'f2', version: 1 });
const library = {
  items: [
    { name: 'welcome', channel: 'email', category: 'transactional', description: 'For a new person.', id: 't1', changed: true },
    { name: 'reset', channel: 'email', category: 'authentication', description: 'A new password.', id: 't9', changed: false },
    { name: 'invoice', channel: 'email', category: 'billing', description: 'An invoice.', id: null, changed: false },
    { name: 'visit', channel: 'whatsapp', category: 'utility', description: 'Before a visit.', id: null, changed: false },
  ],
  fragment: { key: 'general', id: 'f1', changed: true },
};
const usage = { items: [{ slug: 'receipt', sent: 9, skipped: 0, failed: 0, total: 9, last_sent_at: null, last_attempt_at: null }] };
const routes = {
  [`GET ${M}/templates`]: page([welcome, receipt, alert]), [`GET ${M}/fragments`]: page([general, plain]), [`GET ${API}/email/usage`]: usage, [`GET ${API}/library`]: library,
  [`POST ${API}/email/render`]: { html: '<p>Hi</p>', subject: 'Welcome', errors: [], warnings: [], variables: [], wrapped: true },
};
const SAVE = `PUT ${M}/templates/t1`;
const templates = (session = member) => renderPage(<EmailTemplates title="Email templates" />, { definition, session });
const fragments = (session = member) => renderPage(<Fragments title="Fragments" />, { definition, session });
const answer = async (button: string) => {
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: button }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
};

describe('the template list', () => {
  it('searches and sorts', async () => {
    mockApi(routes);
    templates();
    const names = async () => within(await screen.findByRole('list', { name: 'Email templates' })).getAllByRole('button').map((b) => b.textContent!.split(/[A-Z]/)[0]);
    expect(await names()).toEqual(['alert', 'receipt', 'welcome']);
    const sort = async (by: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: 'Sort by' }));
      await userEvent.click(await screen.findByRole('option', { name: by }));
    };
    await sort('Most used');
    expect((await names())[0]).toBe('receipt');
    await sort('Changed last');
    expect(await names()).toEqual(['receipt', 'alert', 'welcome']);
    await userEvent.type(screen.getByLabelText('Search'), 'payment');
    expect(await names()).toEqual(['receipt']);
    await userEvent.type(screen.getByLabelText('Search'), 'zzz');
    expect(screen.getByText('No template matches.')).toBeInTheDocument();
  });

  it('adds the ready-made templates that are missing', async () => {
    const api = mockApi({ ...routes, [`POST ${API}/library`]: { added: ['visit'] } });
    templates();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ready-made templates' })).toBeEnabled());
    await userEvent.click(screen.getByRole('button', { name: 'Ready-made templates' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: /welcome.*Added, changed since/ })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: /reset.*Added\./ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /visit \(WhatsApp\)/ }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /invoice/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Choose a template to add')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /visit/ }));
    await answer('Add');
    expect(screen.getByText('1 template added.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/library`)[0]!.body).toEqual({ names: ['visit'] });
    await waitFor(() => expect(api.to(`GET ${API}/library`).length).toBeGreaterThan(1));
    api.set(`POST ${API}/library`, { added: ['invoice', 'visit'] });
    await userEvent.click(screen.getByRole('button', { name: 'Ready-made templates' }));
    await answer('Cancel');
    await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'Ready-made templates' }));
    await answer('Add');
    expect(await screen.findByText('2 templates added.')).toBeInTheDocument();
  });
});

describe('the template editor', () => {
  it('saves after a pause in typing, once for each text, and keeps the editor open', async () => {
    let version = 3;
    const api = mockApi({ ...routes, [SAVE]: ({ body }: { body: unknown }) => ({ ...welcome, values: (body as { values: object }).values, version: ++version }) });
    templates();
    await userEvent.click(await screen.findByText('welcome'));
    await userEvent.click(screen.getByRole('switch', { name: 'Save as I type' }));
    const body = screen.getByLabelText('Body (HTML)');
    fireEvent.change(body, { target: { value: '<p>Hi {{name}}</p>' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(await screen.findByText('All changes saved', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(body).toBeInTheDocument();
    expect(api.to(SAVE)).toHaveLength(1);
    api.set(SAVE, { status: 409, body: { error: 'Someone saved this template first.' } });
    fireEvent.change(body, { target: { value: '<p>Bye</p>' } });
    expect(await screen.findByText('Someone saved this template first.', {}, { timeout: 3000 })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 1500));
    expect(api.to(SAVE)).toHaveLength(2);
    expect((api.to(SAVE)[1]!.body as { version: number }).version).toBe(4);
    fireEvent.change(body, { target: { value: ' ' } });
    expect(await screen.findByText('Write the email body', {}, { timeout: 3000 })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 1500));
    expect(api.to(SAVE)).toHaveLength(2);
  });

  it('puts the AI’s text in the editor and saves nothing by itself', async () => {
    const DRAFT = `POST ${API}/library/draft`;
    const api = mockApi({ ...routes, [DRAFT]: { status: 422, body: { error: 'Check the highlighted fields', fields: { instruction: 'Say what the email is about' } } } });
    templates();
    await userEvent.click(await screen.findByText('welcome'));
    await userEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    await answer('Cancel');
    await userEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/What should the email say/), 'Friendlier');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Write' }));
    expect(await within(dialog).findByText('Say what the email is about')).toBeInTheDocument();
    api.set(DRAFT, { subject: 'Hello {{name}}', body: '<p>Nice to meet you, {{name}} from {{city}}</p>', variables: [{ key: 'name', sample: 'Asha' }, { key: 'city' }] });
    await answer('Write');
    expect(screen.getByLabelText(/^Subject/)).toHaveValue('Hello {{name}}');
    expect(screen.getByLabelText('{{name}}')).toHaveValue('Asha');
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(api.to(DRAFT)[0]!.body).toEqual({ instruction: 'Friendlier', category: 'transactional', subject: 'Welcome', body: '<p>Hi</p>' });
    expect(api.to(SAVE)).toHaveLength(0);
  });

  it('puts a changed ready-made template back, after a question', async () => {
    const RESET = `POST ${API}/library/templates/t1/reset`;
    const api = mockApi({ ...routes, [RESET]: { ...welcome, version: 4, values: { ...welcome.values, body: '<p>The first text</p>' } } });
    templates();
    await userEvent.click(await screen.findByText('receipt'));
    expect(screen.queryByRole('button', { name: 'Put back as it was' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('welcome'));
    await userEvent.click(screen.getByRole('button', { name: 'Put back as it was' }));
    await answer('Cancel');
    expect(api.to(RESET)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Put back as it was' }));
    await answer('Put back');
    await waitFor(() => expect(screen.getByLabelText('Body (HTML)')).toHaveValue('<p>The first text</p>'));
  });

  it('lets a manager delete one, and says when that is refused', async () => {
    const DELETE = `DELETE ${M}/templates/t1`;
    const api = mockApi({ ...routes, [DELETE]: { status: 409, body: { error: 'Someone saved this template first.' } } });
    templates(admin);
    await userEvent.click(await screen.findByText('welcome'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByText('Someone saved this template first.')).toBeInTheDocument();
    api.set(DELETE, { ok: true });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByText('Select a template from the left.')).toBeInTheDocument();
    expect(screen.queryByText('welcome')).not.toBeInTheDocument();
    expect(api.to(DELETE)[0]!.query.get('version')).toBe('3');
  });
});

describe('when the ready-made list does not load', () => {
  it('still edits templates, and offers no reset', async () => {
    mockApi({ ...routes, [`GET ${API}/library`]: { status: 500, body: { error: 'down' } } });
    templates();
    await userEvent.click(await screen.findByText('welcome'));
    expect(screen.getByRole('button', { name: 'Ready-made templates' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Put back as it was' })).not.toBeInTheDocument();
  });
});

describe('fragments', () => {
  const CONNECT = `POST ${API}/library/fragments/f1/connect`;

  it('chooses which templates use one', async () => {
    const api = mockApi({ ...routes, [CONNECT]: { added: ['receipt'], removed: ['welcome'], failed: [] } });
    fragments();
    await userEvent.click(await screen.findByText('General'));
    await userEvent.click(screen.getByRole('button', { name: 'Choose templates' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'welcome' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'alert (uses another fragment now)' })).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'welcome' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'receipt (uses Plain now)' }));
    await answer('Save');
    expect(await screen.findByText('Connected 1 · disconnected 1.')).toBeInTheDocument();
    expect(api.to(CONNECT)[0]!.body).toEqual({ templates: ['t2'] });
    expect(api.to(`GET ${M}/templates`)).toHaveLength(2);
    await userEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Close' }));
    api.set(CONNECT, { added: [], removed: [], failed: ['receipt'] });
    await userEvent.click(screen.getByRole('button', { name: 'Choose templates' }));
    await answer('Save');
    expect(await screen.findByText('Connected 0 · disconnected 0 · not saved: receipt.')).toBeInTheDocument();
  });

  it.each([['none', page([])], ['a list that failed', { status: 500, body: { error: 'down' } }]])('says when there is no template to choose: %s', async (_, answered) => {
    mockApi({ ...routes, [`GET ${M}/templates`]: answered });
    fragments();
    await userEvent.click(await screen.findByText('General'));
    await userEvent.click(screen.getByRole('button', { name: 'Choose templates' }));
    expect(within(screen.getByRole('dialog')).getByText('No email templates yet.')).toBeInTheDocument();
    await answer('Cancel');
  });

  it('puts the general one back, edits its HTML, and deletes one nobody uses', async () => {
    const RESET = `POST ${API}/library/fragments/f1/reset`;
    const DELETE = `DELETE ${M}/fragments/f1`;
    const api = mockApi({
      ...routes, [RESET]: { ...general, version: 3, values: { ...general.values, header: '<p>First</p>' } },
      [DELETE]: { status: 422, body: { error: '1 template uses this fragment. Connect them to another one first.' } },
    });
    fragments(admin);
    await userEvent.click(await screen.findByText('Plain'));
    expect(screen.queryByRole('button', { name: 'Put back as it was' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByText('General'));
    await userEvent.click(screen.getByRole('button', { name: 'Put back as it was' }));
    await answer('Cancel');
    await userEvent.click(screen.getByRole('button', { name: 'Put back as it was' }));
    await answer('Put back');
    await waitFor(() => expect(screen.getByLabelText('Header (HTML)')).toHaveValue('<p>First</p>'));
    fireEvent.change(screen.getByLabelText('Header (HTML)'), { target: { value: '<p>Mine</p>' } });
    expect(screen.getByTitle('Fragment preview').getAttribute('srcdoc')).toContain('<p>Mine</p>');
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Cancel');
    expect(api.to(DELETE)).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByText(/uses this fragment/, { selector: '.MuiAlert-message' })).toBeInTheDocument();
    api.set(DELETE, { ok: true });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await answer('Delete');
    expect(await screen.findByText('Select a fragment from the left.')).toBeInTheDocument();
  });
});
