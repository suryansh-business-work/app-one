import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PromptAnalytics, PromptDetail as Detail, PromptVersion, Review, Share } from './api.ts';
import { API, clipboard, FAILED, feature, member, promptDetail, show } from './fixtures.ts';
import { PromptDetail } from './PromptDetail.tsx';

const P1 = `${API}/prompts/p1`;
const review: Review = { score: 64, summary: 'Clear, but long.', strengths: ['Says who it is for'], improvements: [], at: '2026-12-02T10:00:00Z', by: 'dev@acme.com', stale: true };

/** Opens the prompt; `routes` add to the calls it makes. */
const open = async (over: Partial<Detail> = {}, routes: Record<string, unknown> = {}, options: Parameters<typeof show>[1] = {}) => {
  const api = mockApi({ [`GET ${P1}`]: promptDetail(over), [`POST ${P1}/events`]: {}, ...routes });
  const onOpen = vi.fn();
  show(<PromptDetail id="p1" onOpen={onOpen} />, options);
  await screen.findByRole('heading', { name: 'Cold email' });
  return { api, onOpen };
};
const press = async (name: string) => userEvent.click(screen.getByRole('button', { name }));
/** Answers the question a button asks. */
const answer = async (title: string, name: string) => {
  await userEvent.click(within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
};

describe('one prompt', () => {
  it('shows its figures, its text and what sends it, and fills in its placeholders', async () => {
    const { api } = await open(
      { review: { ...review, stale: false }, features: [feature()], key: 'sales.cold', edited: true },
      { [`POST ${P1}/preview`]: { variables: ['name'], missing: ['name'], rendered: 'Write to ', tokens: 3 } },
    );
    expect(screen.getByText('Library prompt · Sales · sales.cold')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Quality: 64 out of 100' })).toBeInTheDocument();
    expect(screen.getByText('$1.50')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Prompt' })).toHaveTextContent('Write to {{name}}');
    expect(screen.getByRole('link', { name: 'Support reply' })).toHaveAttribute('href', '/o/acme/features-dashboard?feature=f1');
    await press('Fill in the prompt');
    expect(await screen.findByText('Still empty: name.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('name'), 'Ravi');
    api.set(`POST ${P1}/preview`, { variables: ['name'], missing: [], rendered: 'Write to Ravi', tokens: 4 });
    await press('Fill in the prompt');
    await waitFor(() => expect(screen.getByRole('region', { name: 'Filled-in prompt' })).toHaveTextContent('Write to Ravi'));
    expect(screen.queryByText(/Still empty/)).not.toBeInTheDocument();
    expect(api.to(`POST ${P1}/preview`)[1]?.body).toEqual({ vars: { name: 'Ravi' } });
  });

  it('keeps costs, sharing and other people to admins, and shows little of a bare prompt', async () => {
    await open(
      { canEdit: false, kind: 'feature', description: '', model: '', variables: [], prompt: 'Be kind.', features: undefined, totals: undefined, usage: undefined, archived: true, status: 'deprecated' },
      { [`GET ${P1}/analytics`]: { rangeDays: 30, total: 0, people: 0, daily: [], byAction: [], byTarget: [], byPerson: [] } },
      { session: member },
    );
    expect(screen.getByText('Feature prompt · Sales')).toBeInTheDocument();
    expect(screen.queryByText('Cost in 30 days')).not.toBeInTheDocument();
    for (const name of ['Edit', 'Archive', 'Bring back', 'Delete', 'Use the default text']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Share' })).not.toBeInTheDocument();
    expect(screen.queryByText('Try it with your own values')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Use' }));
    expect(await screen.findByText('Nobody used this prompt in this period.')).toBeInTheDocument();
    expect(screen.queryByText('Who used it')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Quality' }));
    expect(screen.getByText(/The AI can score this prompt/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review with AI' })).not.toBeInTheDocument();
  });

  it('still opens when the view cannot be counted', async () => {
    const { api } = await open({}, { [`POST ${P1}/events`]: FAILED });
    expect(api.to(`POST ${P1}/events`)).toHaveLength(1);
  });

  it('edits the prompt and keeps what the page does not show', async () => {
    const saved = record({ title: 'Cold email', kind: 'library', role: 'user', category: 'sales', status: 'approved', prompt: 'Write to {{name}}', hits: 12 }, { id: 'p1', version: 3 });
    const { api } = await open({}, { [`GET ${API}/m/prompts/p1`]: saved, [`PUT ${API}/m/prompts/p1`]: saved });
    await press('Edit');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Change Cold email' })).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await press('Edit');
    const dialog = await screen.findByRole('dialog', { name: 'Change Cold email' });
    await userEvent.type(within(dialog).getByLabelText(/^Title/), ' 2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`GET ${P1}`)).toHaveLength(2));
    expect(api.to(`PUT ${API}/m/prompts/p1`)[0]?.body).toMatchObject({ version: 3, values: { title: 'Cold email 2', hits: 12 } });
  });

  it('copies, archives and deletes the prompt', async () => {
    const { api, onOpen } = await open({}, {
      [`POST ${P1}/duplicate`]: record({}, { id: 'p2' }), [`POST ${P1}/archive`]: {}, [`DELETE ${API}/m/prompts/p1`]: {},
    });
    await press('Duplicate');
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('p2'));
    api.set(`GET ${P1}`, promptDetail({ archived: true }));
    await press('Archive');
    expect(await screen.findByRole('button', { name: 'Bring back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await press('Bring back');
    await waitFor(() => expect(api.to(`POST ${P1}/archive`).map((c) => c.body)).toEqual([{ archived: true }, { archived: false }]));
    await press('Delete');
    await answer('Delete Cold email?', 'Cancel');
    expect(api.to(`DELETE ${API}/m/prompts/p1`)).toHaveLength(0);
    await press('Delete');
    await answer('Delete Cold email?', 'Delete');
    await waitFor(() => expect(onOpen).toHaveBeenLastCalledWith(null));
  });

  it('brings the default text back, and stays as it is when that fails', async () => {
    const { api } = await open({ edited: true, kind: 'feature' }, { [`POST ${P1}/reset`]: FAILED });
    await press('Use the default text');
    await answer('Back to the default text?', 'Cancel');
    expect(api.to(`POST ${P1}/reset`)).toHaveLength(0);
    await press('Use the default text');
    await answer('Back to the default text?', 'Use the default text');
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    expect(api.to(`GET ${P1}`)).toHaveLength(1);
    api.set(`POST ${P1}/reset`, {});
    await press('Use the default text');
    await answer('Back to the default text?', 'Use the default text');
    await waitFor(() => expect(api.to(`GET ${P1}`)).toHaveLength(2));
  });

  it('copies the text, counting it only when it worked', async () => {
    const { api } = await open({}, { [`POST ${P1}/events`]: FAILED });
    const write = clipboard();
    write.mockRejectedValueOnce(new Error('Not allowed'));
    await press('Copy');
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
    expect(api.to(`POST ${P1}/events`)).toHaveLength(1);
    await press('Copy');
    await waitFor(() => expect(api.to(`POST ${P1}/events`)[1]?.body).toEqual({ action: 'copy', target: '' }));
    expect(write).toHaveBeenLastCalledWith('Write to {{name}}');
  });

  it('opens the text in an AI app, by way of the clipboard where the app needs it', async () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    const write = clipboard();
    const { api } = await open();
    for (const app of ['ChatGPT', 'Claude', 'Perplexity', 'Gemini']) {
      await press('Open in an AI app');
      await userEvent.click(screen.getByRole('menuitem', { name: app }));
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    }
    expect(opened.mock.calls.map(([url]) => url)).toEqual([
      'https://chatgpt.com/?q=Write%20to%20%7B%7Bname%7D%7D', 'https://claude.ai/new?q=Write%20to%20%7B%7Bname%7D%7D',
      'https://www.perplexity.ai/search?q=Write%20to%20%7B%7Bname%7D%7D', 'https://gemini.google.com/app',
    ]);
    expect(await screen.findByText('The prompt is copied: paste it into Gemini.')).toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(1);
    expect(api.to(`POST ${P1}/events`).map((c) => (c.body as { target?: string }).target)).toEqual([undefined, 'chatgpt', 'claude', 'perplexity', 'gemini']);
    await press('Open in an AI app');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });
});

describe('the quality of a prompt', () => {
  it('asks the AI for a review, and for another one', async () => {
    const { api } = await open({}, { [`POST ${P1}/review`]: FAILED }, { query: '?selectedtab=quality' });
    await press('Review with AI');
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
    api.set(`POST ${P1}/review`, review);
    api.set(`GET ${P1}`, promptDetail({ review }));
    await press('Review with AI');
    expect(await screen.findByText('The prompt has changed since this review.')).toBeInTheDocument();
    expect(screen.getByText('Says who it is for')).toBeInTheDocument();
    expect(screen.getByText('Nothing to add.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Review again' }));
    await waitFor(() => expect(api.to(`POST ${P1}/review`).map((c) => c.body)).toEqual([{ again: false }, { again: false }, { again: true }]));
  });
});

describe('the history of a prompt', () => {
  const version = (n: number, over: Partial<PromptVersion> = {}): PromptVersion => ({
    version: n, current: false, at: '2026-12-01T10:00:00Z', by: 'asha@acme.com', changed: ['prompt'], title: 'Cold email', prompt: `Hello\nversion ${n}`, model: '', role: 'user', ...over,
  });

  it('shows what changed in each version and brings one back', async () => {
    const { api } = await open({}, {
      [`GET ${P1}/versions`]: { items: [version(3, { current: true, changed: ['title', 'model'] }), version(2), version(1, { changed: [] })] },
      [`POST ${P1}/restore`]: {},
    }, { query: '?selectedtab=history' });
    expect(await screen.findByText(/changed the title, model$/)).toBeInTheDocument();
    expect(screen.getByText(/the oldest version kept$/)).toBeInTheDocument();
    await press('Show version 3');
    expect(screen.getByRole('region', { name: 'Text of version 3' })).toHaveTextContent('version 3');
    expect(screen.queryByRole('button', { name: 'Bring this version back' })).not.toBeInTheDocument();
    await press('Close version 3');
    await press('Show version 2');
    const lines = within(screen.getByRole('list', { name: 'What changed in the text' })).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([' Hello', '-version 1', '+version 2']);
    await press('Bring this version back');
    await answer('Bring back version 2?', 'Cancel');
    expect(api.to(`POST ${P1}/restore`)).toHaveLength(0);
    await press('Bring this version back');
    await answer('Bring back version 2?', 'Bring back');
    await waitFor(() => expect(api.to(`GET ${P1}`)).toHaveLength(2));
    expect(api.to(`POST ${P1}/restore`)[0]?.body).toEqual({ version: 2 });
  });
});

describe('the use of a prompt', () => {
  it('shows who used it, how, and where it was opened', async () => {
    const analytics: PromptAnalytics = {
      rangeDays: 30, total: 5, people: 2, daily: [{ date: '2026-12-01', count: 5 }],
      byAction: [{ key: 'copy', count: 3 }, { key: 'print', count: 2 }], byTarget: [{ key: 'claude', count: 1 }, { key: 'other-app', count: 1 }], byPerson: [{ key: 'asha@acme.com', count: 5 }],
    };
    const { api } = await open({}, { [`GET ${P1}/analytics`]: analytics }, { query: '?selectedtab=use' });
    expect(await screen.findByRole('table', { name: 'What people did' })).toHaveTextContent('Copied');
    expect(screen.getByRole('table', { name: 'What people did' })).toHaveTextContent('print');
    expect(screen.getByRole('table', { name: 'Where it was opened' })).toHaveTextContent('Another app');
    expect(screen.getByRole('table', { name: 'Who used it' })).toHaveTextContent('asha@acme.com');
    expect(screen.getByText('2026-12-01: 5')).toBeInTheDocument();
    await press('7 days');
    await waitFor(() => expect(api.to(`GET ${P1}/analytics`).at(-1)?.query.get('days')).toBe('7'));
  });
});

describe('the public links of a prompt', () => {
  const link = (over: Partial<Share> = {}): Share => ({ id: 'l1', status: 'active', uses: 4, createdBy: 'dev@acme.com', createdAt: '2026-12-01T10:00:00Z', expiresAt: '2026-12-31T10:00:00Z', ...over });

  it('makes a link, shows it once and closes it', async () => {
    const { api } = await open({}, {
      [`GET ${API}/links`]: { items: [] }, [`POST ${P1}/share`]: link({ url: 'https://ai.example.com/s/abc' }), [`POST ${API}/links/l1/revoke`]: link({ status: 'revoked' }),
    }, { query: '?selectedtab=share' });
    expect(await screen.findByText('No public links yet.')).toBeInTheDocument();
    api.set(`GET ${API}/links`, { items: [link(), link({ id: 'l2', status: 'revoked', expiresAt: null })] });
    await userEvent.click(screen.getByRole('combobox', { name: 'The link works for' }));
    await userEvent.click(screen.getByRole('option', { name: 'Until it is closed' }));
    await press('Make a public link');
    expect(await screen.findByText('Copy it now, it is shown only once: https://ai.example.com/s/abc')).toBeInTheDocument();
    expect(api.to(`POST ${P1}/share`)[0]?.body).toEqual({ days: 0 });
    const write = clipboard();
    await press('Copy link');
    await waitFor(() => expect(write).toHaveBeenCalledWith('https://ai.example.com/s/abc'));
    const rows = within(await screen.findByRole('table', { name: 'Public links' })).getAllByRole('row');
    expect(rows[2]).toHaveTextContent('It is closed');
    const close = within(rows[1]!).getByRole('button', { name: 'Close' });
    await userEvent.click(close);
    await answer('Close this link?', 'Cancel');
    await userEvent.click(within(screen.getByRole('table', { name: 'Public links' })).getByRole('button', { name: 'Close' }));
    await answer('Close this link?', 'Close the link');
    await waitFor(() => expect(api.to(`GET ${API}/links`)).toHaveLength(3));
    expect(api.to(`GET ${API}/links`)[0]?.query.toString()).toBe('kind=prompt&subject=p1');
    expect(api.to(`POST ${API}/links/l1/revoke`)).toHaveLength(1);
  });
});
