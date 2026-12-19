import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Ci } from './Ci.tsx';
import { API, definition, member, owner, PROJECTS, tokens } from './fixtures.ts';
import { githubActions } from './snippets.ts';

const open = (session = owner) => renderPage(<Ci title="Connect your CI" />, { definition, session, path: '/o/acme/ci' });
const LIST = `GET ${API}/ci/tokens`;
const clipboard = (writeText: () => Promise<void>) => {
  const write = vi.fn(writeText);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
  return write;
};

describe('Connect your CI', () => {
  it('never puts a token into a snippet', () => {
    const text = githubActions('https://tests.example.com/api/ci', 250_000);
    expect(text).toContain('TESTS_TOKEN: ${{ secrets.TESTS_TOKEN }}');
    expect(text).toContain('TESTS_ADDRESS: https://tests.example.com/api/ci');
    expect(text).toContain('split -b 250000');
    expect(text).not.toContain('dtt_');
  });

  it('makes a token and shows it once', async () => {
    const write = clipboard(() => Promise.resolve());
    const api = mockApi({ ...PROJECTS, [LIST]: tokens(), [`POST ${API}/ci/tokens`]: { status: 422, body: { error: 'Check the form.', fields: { name: 'This name is taken.' } } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New token' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Make token' }));
    expect(await within(dialog).findByText('Say what it is for, in at most 80 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('What it is for'), 'CI');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Make token' }));
    expect(await within(dialog).findByText('This name is taken.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/ci/tokens`)[0]?.body).toEqual({ project: 'p1', name: 'CI', expiresInDays: null });
    await userEvent.clear(within(dialog).getByLabelText('What it is for'));
    api.set(`POST ${API}/ci/tokens`, { ...tokens().items[0], secret: 'dtt_t1_secret' });
    await userEvent.type(within(dialog).getByLabelText('What it is for'), 'GitHub');
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: 'Works for' }));
    await userEvent.click(await screen.findByRole('option', { name: '90 days' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Make token' }));
    expect(await screen.findByText('dtt_t1_secret')).toBeInTheDocument();
    expect(api.to(`POST ${API}/ci/tokens`)[1]?.body).toEqual({ project: 'p1', name: 'GitHub', expiresInDays: 90 });
    await userEvent.click(screen.getByRole('button', { name: 'Copy: Token' }));
    expect(write).toHaveBeenCalledWith('dtt_t1_secret');
    expect(await screen.findByText('Copied.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I have copied it' }));
    await waitFor(() => expect(screen.queryByText('dtt_t1_secret')).not.toBeInTheDocument());
    expect(api.to(LIST)).toHaveLength(2);
  });

  it('closes the form without making one', async () => {
    mockApi({ ...PROJECTS, [LIST]: tokens() });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New token' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('revokes a token after asking', async () => {
    const api = mockApi({ ...PROJECTS, [LIST]: tokens(), [`DELETE ${API}/ci/tokens/t1`]: { status: 'revoked', id: 't1' } });
    open();
    expect(await screen.findByText('Never')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke Old CI' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Revoke GitHub Actions' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke GitHub Actions' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('Token revoked.')).toBeInTheDocument();
    expect(api.to(`DELETE ${API}/ci/tokens/t1`)).toHaveLength(1);
  });

  it('shows members the tokens and the snippets, but not the keys to change them', async () => {
    const write = clipboard(() => Promise.reject(new Error('denied')));
    mockApi({ ...PROJECTS, [LIST]: tokens({ manages: false }) });
    open(member);
    expect(await screen.findByText(/Only an owner or an admin can make/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New token' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Revoke/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Any other CI' }));
    expect(await screen.findByText(/holds up to 250 KB/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Copy: Send JUnit XML' }));
    expect(write.mock.calls[0]).toEqual([expect.stringContaining('https://tests.dashapp.cloud/api/ci/results')]);
    expect(await screen.findByText(/did not allow copying/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'What to send' }));
    expect(await screen.findByText('chunk, chunks')).toBeInTheDocument();
  });

  it('says when the tokens cannot be read', async () => {
    mockApi({ ...PROJECTS, [LIST]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
  });
});
