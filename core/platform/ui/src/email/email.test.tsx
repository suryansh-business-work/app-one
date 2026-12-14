import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColorModeProvider } from '../colorMode.tsx';
import { EMAIL_BATCH, EMAIL_STATUS_LABEL, EmailStatusBadge, EmailStatusProvider, createEmailStatusStore, useEmailStatus, type EmailStatus, type EmailStatusStore } from './EmailStatus.tsx';

const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe('email status store', () => {
  it('looks addresses up together, in batches, and remembers them', async () => {
    const lookup = vi.fn(async (emails: string[]) => Object.fromEntries(emails.filter((e) => e.startsWith('a')).map((e) => [e.toUpperCase(), 'verified' as EmailStatus])));
    const store = createEmailStatusStore(lookup);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    expect(store.canVerify).toBe(false);
    store.request(' A@x.com ');
    store.request('b@x.com');
    store.request('a@x.com');
    store.request('  ');
    expect(store.get('a@x.com')).toEqual({ status: null, loading: true });
    await tick();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(['a@x.com', 'b@x.com']);
    expect(store.get('A@X.com')).toEqual({ status: 'verified' });
    expect(store.get('b@x.com')).toEqual({ status: 'not-checked' });
    expect(listener).toHaveBeenCalled();

    for (let i = 0; i < EMAIL_BATCH + 50; i += 1) store.request(`p${i}@x.com`);
    await tick();
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(lookup.mock.calls[1]![0]).toHaveLength(EMAIL_BATCH);
    expect(lookup.mock.calls[2]![0]).toHaveLength(50);

    store.reset();
    expect(store.get('a@x.com')).toBeUndefined();
    stop();
    store.reset();
    expect(listener).toHaveBeenCalledTimes(4);
  });

  it('marks a failed lookup and verifies one address on demand', async () => {
    const store = createEmailStatusStore(() => Promise.reject(new Error('down')), vi.fn().mockResolvedValueOnce('risky').mockRejectedValueOnce(new Error('timeout')));
    store.request('c@x.com');
    await tick();
    expect(store.get('c@x.com')).toEqual({ status: null, failed: true });
    expect(store.canVerify).toBe(true);
    await expect(store.verify('c@x.com')).resolves.toBe('risky');
    expect(store.get('c@x.com')).toEqual({ status: 'risky' });
    await expect(store.verify('c@x.com')).rejects.toThrow('timeout');
    expect(store.get('c@x.com')).toEqual({ status: null, failed: true });
  });
});

function Probe({ email }: Readonly<{ email: string | null }>) {
  const state = useEmailStatus(email);
  return <output aria-label={`state of ${email}`}>{JSON.stringify(state ?? null)}</output>;
}

const withStore = (store: EmailStatusStore, ui: ReactNode) => render(<ColorModeProvider initial="light"><EmailStatusProvider store={store}>{ui}</EmailStatusProvider></ColorModeProvider>);

describe('EmailStatusBadge', () => {
  it('shows each address\'s status, and Check for one not checked yet', async () => {
    const statuses: Record<string, EmailStatus> = { 'ok@x.com': 'verified', 'new@x.com': 'not-checked', 'bad@x.com': 'invalid' };
    const verify = vi.fn().mockResolvedValueOnce('verified').mockRejectedValueOnce(new Error('timeout'));
    const store = createEmailStatusStore(async (emails) => Object.fromEntries(emails.map((e) => [e, statuses[e]!])), verify);
    const onRow = vi.fn();
    withStore(store, (
      <div onClick={onRow}>
        <EmailStatusBadge email="ok@x.com" />
        <EmailStatusBadge email="new@x.com" />
        <EmailStatusBadge email="bad@x.com" />
        <EmailStatusBadge email={null} />
      </div>
    ));
    expect(screen.queryByLabelText(/^Email /)).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Check new@x.com' })).toHaveTextContent('Check');
    expect(screen.getByLabelText('Email Verified')).toHaveTextContent('Verified');
    expect(screen.getByLabelText('Email Invalid')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Check new@x.com' }));
    expect(onRow).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByLabelText('Email Verified')).toHaveLength(2));
    expect(verify).toHaveBeenCalledWith('new@x.com');

    act(() => store.reset());
    statuses['new@x.com'] = 'not-checked';
    await screen.findByRole('button', { name: 'Check new@x.com' });
    fireEvent.click(screen.getByRole('button', { name: 'Check new@x.com' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Check new@x.com' })).not.toBeInTheDocument());
    expect(screen.queryByLabelText('Email Not checked')).not.toBeInTheDocument();
  });

  it('shows "Not checked" when the store cannot verify, and nothing outside a provider', async () => {
    const store = createEmailStatusStore(async () => ({ 'n@x.com': 'not-checked' }));
    const view = withStore(store, <EmailStatusBadge email="n@x.com" />);
    expect(await screen.findByLabelText('Email Not checked')).toHaveTextContent(EMAIL_STATUS_LABEL['not-checked']);
    view.unmount();
    render(<><EmailStatusBadge email="n@x.com" /><Probe email="n@x.com" /></>);
    expect(screen.queryByLabelText(/^Email/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('state of n@x.com')).toHaveTextContent('null');
  });
});
