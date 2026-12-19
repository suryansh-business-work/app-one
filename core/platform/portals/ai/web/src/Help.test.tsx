import { mockApi } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { HelpAnswer, HelpPage } from './assistantApi.ts';
import { to } from './assistantFixtures.ts';
import { member, show } from './fixtures.ts';
import { Help } from './Help.tsx';

const invoices: HelpPage = { portal: 'finance', portalName: 'Finance', label: 'Invoices', about: 'Bills to clients.', url: 'https://finance.test/o/acme/invoices' };
const crm: HelpPage = { portal: 'crm', portalName: 'CRM', label: 'CRM', about: '', url: 'https://crm.test/o/acme' };
const found = (over: Partial<HelpAnswer> = {}): HelpAnswer => ({ answer: 'Open Invoices and press New.', note: null, closed: null, pages: [invoices], articles: [], ...over });
const open = (answer: unknown = found(), query = '') => {
  const api = mockApi({ [to('GET', 'pages')]: { items: [invoices, crm], total: 2 }, [to('POST', 'help')]: answer });
  show(<Help title="Find a page" />, { session: member, query });
  return api;
};
const askFor = async (question: string) => {
  await userEvent.type(screen.getByLabelText(/What do you want to do/), question);
  await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
};

describe('Find a page', () => {
  it('lists every page the person may open, and searches them', async () => {
    const api = open();
    const list = within(await screen.findByRole('list', { name: 'All pages' }));
    expect(screen.getByText('2 pages you may open')).toBeInTheDocument();
    expect(list.getByRole('link', { name: 'Finance: Invoices' })).toHaveAttribute('href', invoices.url);
    expect(list.getByRole('link', { name: 'CRM' })).toHaveAttribute('href', crm.url);
    api.set(to('GET', 'pages'), { items: [], total: 2 });
    await userEvent.type(screen.getByLabelText('Search pages'), 'payslip');
    expect(await screen.findByText('No page fits these words.')).toBeInTheDocument();
    expect(screen.getByText('0 of 2 pages you may open')).toBeInTheDocument();
    expect(api.to(to('GET', 'pages')).at(-1)!.query.get('q')).toBe('payslip');
  });

  it('answers a question with the pages that fit and articles about it', async () => {
    const api = open(found({ articles: [{ id: 'k1', title: 'How we bill' }] }));
    await askFor('send a bill');
    expect(await screen.findByText('Open Invoices and press New.')).toBeInTheDocument();
    expect(api.to(to('POST', 'help'))[0]?.body).toEqual({ question: 'send a bill' });
    expect(within(screen.getByRole('list', { name: 'Pages that fit' })).getByRole('link', { name: 'Finance: Invoices' })).toBeInTheDocument();
    expect(screen.getByText('How we bill')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask the assistant about them' })).toHaveAttribute('href', '/o/acme/assistant');
  });

  it('takes the question of the address, and says what it could not do', async () => {
    open(found({ answer: '', note: 'Found by the words only.', closed: 'This page belongs to a portal you cannot open.', pages: [] }), '?q=payroll');
    expect(screen.getByLabelText(/What do you want to do/)).toHaveValue('payroll');
    await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
    expect(await screen.findByText('Found by the words only.')).toBeInTheDocument();
    expect(screen.getByText('This page belongs to a portal you cannot open.')).toBeInTheDocument();
    expect(screen.getByText('No page fits. Try other words, or look through the list.')).toBeInTheDocument();
  });

  it('answers in words when no page is needed, and shows what went wrong', async () => {
    const api = open(found({ pages: [] }));
    await askFor('bill');
    expect(await screen.findByText('Open Invoices and press New.')).toBeInTheDocument();
    expect(screen.queryByText(/No page fits\./)).not.toBeInTheDocument();
    api.set(to('POST', 'help'), { status: 429, body: { error: 'Too many questions.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Show me' }));
    expect(await screen.findByText('Too many questions.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Open Invoices and press New.')).not.toBeInTheDocument());
  });
});
