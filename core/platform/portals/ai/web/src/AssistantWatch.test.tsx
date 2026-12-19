import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { AuditRow, ChatRow, Cost, Report } from './assistantApi.ts';
import { AT, hidden, logged, to, tools } from './assistantFixtures.ts';
import { AssistantLog } from './AssistantLog.tsx';
import { AssistantReport } from './AssistantReport.tsx';
import { days, group, member, pageOf, show, totals } from './fixtures.ts';

const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const tab = async (name: string) => userEvent.click(await screen.findByRole('tab', { name }));
const choose = async (label: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Reports about the assistant', () => {
  const report = (questions: number): Report => ({
    rangeDays: 30,
    totals: { questions, people: 2, chats: 3, answeredShare: 66.7, missing: 1, blocked: 0, tokens: 2700, averageMs: 1200, liked: 1, disliked: 1, unusedArticles: 4 },
    outcomes: [{ key: 'answered', count: 2 }, { key: 'unresolved', count: 1 }],
    daily: [{ date: '2026-12-01', questions, answered: questions && 2 }],
    byPerson: [{ key: 'asha@acme.com', count: 2, failed: 0 }], byTool: [{ key: 'Your AI usage', count: 5, failed: 1 }], byArticle: [],
  });
  const cost = (unpricedModels: string[]): Cost => ({
    rangeDays: 30, totals: totals({ costUsd: 1.5 }), everything: totals({ costUsd: 9 }), daily: days(), byModel: [group('gpt-4o-mini')], byPerson: [group('asha@acme.com')], byStep: [group('assistant.answer')], unpricedModels,
  });

  it('shows use and outcome for the chosen days', async () => {
    const api = mockApi({ [to('GET', 'report')]: report(3) });
    show(<AssistantReport title="Reports" />);
    expect(await screen.findByText('66.7%')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'How questions ended' })).getByText('Could not answer')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'What it looks up' })).getByText('Did not work')).toBeInTheDocument();
    expect(screen.getByText('Nothing in this period.')).toBeInTheDocument();
    await click('7 days');
    await waitFor(() => expect(api.to(to('GET', 'report')).at(-1)?.query.get('days')).toBe('7'));
  });

  it('says when nobody asked, and what it costs', async () => {
    const api = mockApi({ [to('GET', 'report')]: report(0), [to('GET', 'cost')]: cost(['new-model']) });
    show(<AssistantReport title="Reports" />);
    expect(await screen.findByText('No questions in this period.')).toBeInTheDocument();
    await tab('Cost');
    expect(await screen.findByText('Of $9.00 for all AI')).toBeInTheDocument();
    expect(screen.getByText('Answering')).toBeInTheDocument();
    expect(screen.getByText(/No price is set for new-model/)).toBeInTheDocument();
    api.set(to('GET', 'cost'), cost([]));
    await click('90 days');
    await waitFor(() => expect(screen.queryByText(/No price is set/)).not.toBeInTheDocument());
  });
});

describe('Log of the assistant', () => {
  const chat: ChatRow = { id: 'c1', person: 'asha@acme.com', createdAt: AT, updatedAt: AT, questions: 2, tokens: 1800, last: 'answered', live: true };
  const row = (over: Partial<AuditRow> = {}): AuditRow => ({
    id: 'a1', seq: 12, at: AT, kind: 'blocked', person: 'asha@acme.com', role: 'member', note: 'Asks to ignore the rules', tool: '', chat: 'c1', message: 'm1', level: 'serious', violation: 'orders', intact: true, ...over,
  });

  it('is for admins', () => {
    show(<AssistantLog title="Log" />, { session: member });
    expect(screen.getByText('Only owners and admins see the log of the assistant')).toBeInTheDocument();
  });

  it('shows questions, with the words only where they may be read', async () => {
    const answered = logged({
      flags: ['claims-role'], doubt: 'Not backed up.', sources: [{ id: 'k1', title: 'Leave rules' }], tools: [{ name: 'my-usage', label: 'Your AI usage', ok: true, note: '' }], rating: 1,
    });
    const api = mockApi({ [to('GET', 'log/questions')]: pageOf([answered, hidden({ model: '' })]), [to('GET', 'tools')]: tools });
    show(<AssistantLog title="Log" />);
    expect(await screen.findByText('Private')).toBeInTheDocument();
    await userEvent.click(screen.getByText('How do I ask for leave?'));
    const drawer = await screen.findByRole('dialog', { name: 'Question' });
    expect(within(drawer).getByText('Write to your manager.')).toBeInTheDocument();
    expect(within(drawer).getByText('claims role')).toBeInTheDocument();
    expect(within(drawer).getByText('90%')).toBeInTheDocument();
    expect(within(drawer).getByText('Leave rules')).toBeInTheDocument();
    await click('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await choose('Result', 'Not about work');
    await choose('Period', 'Last 7 days');
    await choose('Looked up', 'Your AI usage');
    await userEvent.type(screen.getByLabelText('Email of a person'), 'Asha@acme.com');
    await userEvent.type(screen.getByLabelText('Words'), 'leave');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'log/questions')).at(-1)!.query)).toEqual({
      status: 'off-topic', days: '7', tool: 'my-usage', person: 'asha@acme.com', q: 'leave', page: '0', pageSize: '25',
    }));
    await choose('Result', 'Every result');
    await waitFor(() => expect(api.to(to('GET', 'log/questions')).at(-1)!.query.get('status')).toBeNull());
  });

  it('goes through the pages, and starts again with another filter', async () => {
    const api = mockApi({ [to('GET', 'log/questions')]: { ...pageOf([hidden()]), total: 60 } });
    show(<AssistantLog title="Log" />);
    await click('Go to page 2');
    await waitFor(() => expect(api.to(to('GET', 'log/questions')).at(-1)!.query.get('page')).toBe('1'));
    await userEvent.type(screen.getByLabelText('Words'), 'pay');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'log/questions')).at(-1)!.query)).toMatchObject({ page: '0', q: 'pay' }));
  });

  it('shows the chats going on now, and opens one', async () => {
    const api = mockApi({
      [to('GET', 'tools')]: { items: [] }, [to('GET', 'log/questions')]: pageOf([]), [to('GET', 'log/chats')]: { ...pageOf([chat, { ...chat, id: 'c2', person: 'ravi@acme.com', last: null, live: false }]), live: 1 },
      [to('GET', 'log/chats/c1')]: { person: 'asha@acme.com', createdAt: AT, messages: [hidden()] },
    });
    show(<AssistantLog title="Log" />);
    await tab('Chats');
    expect(await screen.findByText('1 going on in the last five minutes')).toBeInTheDocument();
    expect(screen.getByText('Going on now')).toBeInTheDocument();
    await userEvent.click(screen.getByText('asha@acme.com'));
    expect(await screen.findByText(/The words are private to/)).toBeInTheDocument();
    expect(screen.getByText('That you opened it is written into the audit.')).toBeInTheDocument();
    await click('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByLabelText('Only chats going on now'));
    await userEvent.type(screen.getByLabelText('Email of a person'), 'asha@acme.com');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'log/chats')).at(-1)!.query)).toMatchObject({ live: 'true', person: 'asha@acme.com' }));
    const before = api.to(to('GET', 'log/chats')).length;
    await click('Refresh');
    await waitFor(() => expect(api.to(to('GET', 'log/chats')).length).toBeGreaterThan(before));
  });

  it('shows the warnings and checks the seals of the audit', async () => {
    const api = mockApi({
      [to('GET', 'tools')]: { items: [] }, [to('GET', 'log/questions')]: pageOf([]),
      [to('GET', 'audit')]: pageOf([row(), row({ id: 'a2', seq: 11, kind: 'settings', level: 'info', violation: '', note: '', intact: false })]), [to('GET', 'audit/verify')]: { checked: 12, intact: true, broken: [], brokenCount: 0 },
    });
    show(<AssistantLog title="Log" />);
    await tab('Warnings');
    expect(await screen.findByText('Orders to the assistant: Asks to ignore the rules')).toBeInTheDocument();
    expect(screen.getByText('Broken')).toBeInTheDocument();
    await choose('What', 'Another role');
    await userEvent.type(screen.getByLabelText('Email of a person'), 'asha@acme.com');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'audit')).at(-1)!.query)).toMatchObject({ show: 'violations', violation: 'role', person: 'asha@acme.com' }));

    await tab('Audit');
    await choose('What', 'Stop button');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'audit')).at(-1)!.query)).toEqual({ kind: 'stop', page: '0', pageSize: '25' }));
    await click('Check it now');
    expect(await screen.findByText('All 12 entries are whole.')).toBeInTheDocument();
    api.set(to('GET', 'audit/verify'), { checked: 12, intact: false, broken: [4, 5], brokenCount: 2 });
    await click('Check it now');
    expect(await screen.findByText('4, 5')).toBeInTheDocument();
  });
});
