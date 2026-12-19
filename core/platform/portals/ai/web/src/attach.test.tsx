import { uploadFile } from '@dashapp/platform-ui';
import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Assistant } from './Assistant.tsx';
import { detail, message, start, to } from './assistantFixtures.ts';
import { API, allowance, member, show } from './fixtures.ts';

vi.mock('@dashapp/platform-ui', async (original) => ({ ...(await original<object>()), uploadFile: vi.fn() }));

const upload = vi.mocked(uploadFile);
const LEAVE = detail().chat;
const open = (more: Parameters<typeof mockApi>[0] = {}, over: Parameters<typeof start>[0] = {}) => {
  const api = mockApi({
    [to('GET', 'start')]: start(over), [to('GET', 'alerts')]: { items: [] }, [to('GET', 'chats')]: { items: [LEAVE], kept: true }, [to('GET', 'chats/c1')]: detail(),
    [to('POST', 'questions')]: { status: 201, body: message() }, ...more,
  });
  show(<Assistant title="Ask" />, { session: member });
  return api;
};
const file = (name: string, size = 10) => {
  const f = new File(['a,b'], name);
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
const choose = async (...files: File[]) => fireEvent.change(await screen.findByLabelText('Choose files'), { target: { files } });
const send = async (question: string) => {
  await userEvent.type(screen.getByLabelText('Your question'), question);
  await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
};

beforeEach(() => {
  upload.mockReset();
  upload.mockImplementation((_org, f) => Promise.resolve({ id: `id-${f.name}`, name: f.name } as never));
});

describe('Files with a question', () => {
  it('uploads what is chosen, takes one off, and sends the rest along', async () => {
    const api = open({ [to('GET', 'chats/c1')]: detail({ messages: [message({ files: [{ name: 'sales.csv', kind: 'text', cut: true }, { name: 'shop.png', kind: 'picture', cut: false }] })] }) });
    const picker = await screen.findByLabelText('Choose files');
    const clicked = vi.spyOn(picker, 'click');
    await userEvent.click(screen.getByRole('button', { name: 'Attach files' }));
    expect(clicked).toHaveBeenCalled();
    await choose(file('sales.csv'), file('old.csv'));
    expect(await screen.findByText('old.csv')).toBeInTheDocument();
    expect(upload).toHaveBeenCalledWith('acme', expect.any(File), null);
    fireEvent.keyUp(screen.getByRole('button', { name: 'old.csv' }), { key: 'Delete' });
    await waitFor(() => expect(screen.queryByText('old.csv')).not.toBeInTheDocument());
    await send('What sold best?');
    await waitFor(() => expect(api.to(to('POST', 'questions'))[0]?.body).toEqual({ question: 'What sold best?', chat: '', files: ['id-sales.csv'] }));
    expect(await screen.findByText('Sent along: sales.csv (first part), shop.png')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'sales.csv' })).not.toBeInTheDocument();
  });

  it('refuses too many and too large files, and shows a failed upload', async () => {
    open();
    await choose(...['1', '2', '3', '4', '5'].map((n) => file(`${n}.csv`)));
    expect(await screen.findByRole('alert')).toHaveTextContent('Attach at most 4 files.');
    await choose(file('film.png', 6 * 1024 * 1024));
    expect(screen.getByRole('alert')).toHaveTextContent('film.png is larger than 5 MB.');
    expect(upload).not.toHaveBeenCalled();
    upload.mockRejectedValueOnce(new Error('Too many uploads'));
    await choose(file('a.csv'), file('b.csv'));
    expect(await screen.findByText('a.csv: Too many uploads')).toBeInTheDocument();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('shows why a file was not read, under the files', async () => {
    const api = open({ [to('POST', 'questions')]: { status: 422, body: { error: 'Check the marked fields', fields: { files: 'sales.csv cannot be read.' } } } });
    await choose(file('sales.csv'));
    await screen.findByRole('button', { name: 'sales.csv' });
    await send('Sum it up');
    expect(await screen.findByText('sales.csv cannot be read.')).toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveValue('Sum it up');
    expect(api.to(to('POST', 'questions'))).toHaveLength(1);
  });

  it('keeps the question and its files when nothing answers', async () => {
    open();
    await choose(file('sales.csv'));
    await screen.findByRole('button', { name: 'sales.csv' });
    await userEvent.type(screen.getByLabelText('Your question'), 'Sum it up');
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('You are offline.'));
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('You are offline.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'sales.csv' })).toBeInTheDocument();
    vi.mocked(globalThis.fetch).mockRestore();
  });

  it('has no files when an admin switched them off', async () => {
    open({}, { features: { ...start().features, files: false } });
    await screen.findByLabelText('Your question');
    expect(screen.queryByLabelText('Choose files')).not.toBeInTheDocument();
  });

  it('opens the limit dialog when the allowance is used up', async () => {
    const limit = { scope: 'person', key: 'asha@acme.com', reason: 'usd', limitUsd: 5, limitTokens: null, usedUsd: 5, usedTokens: 1, period: 'month', resetsAt: '2026-12-31T18:30:00Z', message: 'You have used your AI allowance.' };
    open({
      [to('POST', 'questions')]: { status: 422, body: { error: 'You have used your AI allowance.', limit } },
      [`GET ${API}/limits/me`]: { allowance: allowance(), usedText: '', limitText: '', period: '2026-12', resetsAt: '2026-12-31T18:30:00Z', enabled: true, requests: [] },
    });
    await screen.findByLabelText('Your question');
    await send('Again');
    expect(await screen.findByText('The AI limit is reached')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText('The AI limit is reached')).not.toBeInTheDocument());
  });
});
