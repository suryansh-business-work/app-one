import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampaignCheck, CampaignDetail, CampaignValues } from './campaignApi.ts';
import { listLine } from './CampaignForm.tsx';
import { reached } from './CampaignPage.tsx';
import { Campaigns } from './Campaigns.tsx';
import { API, definition, member, page } from './fixtures.ts';

const ALL = `GET ${API}/campaigns`;
const NEW = `POST ${API}/campaigns`;
const ONE = `GET ${API}/campaigns/c1`;
const SAVE = `PUT ${API}/campaigns/c1`;
const CHECK = `GET ${API}/campaigns/c1/check`;
const TEST = `POST ${API}/campaigns/c1/test`;
const DELETE = `DELETE ${API}/campaigns/c1`;
const DO = (action: string) => `POST ${API}/campaigns/c1/do/${action}`;
const LOG = `GET ${API}/logs/messages`;
const down = { status: 500, body: { error: 'The database is not answering.' } };

const values: CampaignValues = { name: 'Spring', channel: 'email', status: 'draft', category: 'marketing', template: null, people: 2, sendAt: null, repeatDays: 0, run: 0, error: '' };
const campaign = (v: Partial<CampaignValues> = {}, more: Partial<CampaignDetail> = {}): CampaignDetail => ({
  id: 'c1', version: 3, values: { ...values, ...v }, createdBy: 'asha@acme.com', createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z', counts: {}, cost: 0,
  message: { channel: 'email', to: '', subject: 'Hello {{name}}', body: 'Hi', category: 'marketing' },
  people: { total: 2, left: 0, columns: { name: 2, city: 1 }, some: [{ to: 'a@x.com', values: { name: 'Asha', city: 'Pune' } }, { to: 'b@x.com', values: { name: 'Ben' } }] },
  ...more,
});
const check = (more: Partial<CampaignCheck> = {}): CampaignCheck => ({
  ready: true, errors: {}, warnings: [], people: 2, reach: 2, optedOut: { count: 0, some: [] }, missing: { count: 0, some: [] }, uses: ['name'], category: 'marketing', cost: null, room: null, days: 1,
  needsAdmin: false, preview: { subject: 'Hello Asha', html: '<p>Hi</p>' }, sample: { to: 'a@x.com', values: { name: 'Asha' } }, ...more,
});
const sources = {
  [`GET ${API}/compose`]: { templates: [{ id: 't1', name: 'welcome', channel: 'email', language: 'en', category: 'utility', header: '', variables: [{ key: 'name', sample: 'Asha', description: '' }] }], fragments: [] },
  [`GET ${API}/whatsapp/catalogue`]: { items: [], counts: {} },
};
const base = { ...sources, [ALL]: { items: [campaign()] }, [ONE]: campaign(), [CHECK]: check(), [LOG]: { ...page(), counts: {} } };
const open = (path = '') => renderPage(<Campaigns title="Campaigns" />, { definition, session: member, path: `/o/acme/campaigns${path}` });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const sure = async (name: string) => userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));
const choose = async (label: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: label }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

afterEach(() => vi.useRealTimers());

describe('The list of campaigns', () => {
  it('shows how far each one is and opens it', async () => {
    const api = mockApi({ ...base, [ALL]: { items: [campaign({ status: 'sent', people: 12 }, { counts: { sent: 1, delivered: 2, read: 4, failed: 3 }, cost: 5 })] } });
    open();
    const row = (await screen.findByText('Spring')).closest('tr')!;
    expect(within(row).getAllByRole('cell').map((c) => c.textContent).slice(0, 7)).toEqual(['Spring', 'Email', 'Sent', '12', '7', '4', '3']);
    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Cost' }));
    await userEvent.keyboard('{Escape}');
    expect(await within(screen.getByText('Spring').closest('tr')!).findByText('5')).toBeInTheDocument();
    await userEvent.click(screen.getByText('Spring'));
    expect(await screen.findByRole('heading', { name: 'About it' })).toBeInTheDocument();
    await press('All campaigns');
    expect(await screen.findByRole('button', { name: 'New campaign' })).toBeInTheDocument();
    expect(api.to(ALL)).toHaveLength(2);
  });

  it('says when there are none, and when they do not load', async () => {
    const api = mockApi({ ...base, [ALL]: down });
    open();
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    api.set(ALL, { items: [] });
    await press('Try again');
    expect(await screen.findByText(/^No campaigns yet/)).toBeInTheDocument();
  });

  it('sorts by status', async () => {
    mockApi({ ...base, [ALL]: { items: [campaign({ name: 'Autumn', status: 'sent' }, { id: 'c2' }), campaign()] } });
    open();
    await press('Status');
    const names = () => screen.getAllByText(/^(Spring|Autumn)$/).map((n) => n.textContent);
    await waitFor(() => expect(names()).toEqual(['Spring', 'Autumn']));
    await press('Status');
    await waitFor(() => expect(names()).toEqual(['Autumn', 'Spring']));
  });

  it('counts a read message as delivered and sent', () => {
    expect(reached({ sent: 1, delivered: 2, read: 3, queued: 4, held: 1, skipped: 2, cancelled: 1, failed: 5 })).toEqual({ written: 19, sent: 6, delivered: 5, read: 3, waiting: 5, skipped: 3, failed: 5 });
  });
});

describe('Writing a campaign', () => {
  it('saves a new one with people from a file', async () => {
    const list = { read: 2, duplicates: 1, wrongCount: 1, wrong: ['nobody'] };
    const api = mockApi({ ...base, [NEW]: { status: 201, body: campaign({}, { list }) } });
    open();
    await press('New campaign');
    await screen.findByLabelText('Name');
    expect(screen.getByText(/Write {{city}} to fill in/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Kind of message' })).toHaveTextContent('Marketing');
    expect(screen.queryByLabelText('Copy to (optional)')).not.toBeInTheDocument();
    type('Name', 'Spring');
    type('Subject', 'Hello {{name}}');
    type('Text', 'Hi');
    const file = new File(['email,name\na@x.com,Asha'], 'people.csv', { type: 'text/csv' });
    file.text = () => Promise.resolve('email,name\na@x.com,Asha');
    fireEvent.change(screen.getByLabelText('Read a CSV file'), { target: { files: [file] } });
    fireEvent.change(screen.getByLabelText('Read a CSV file'), { target: { files: [] } });
    await waitFor(() => expect(screen.getByLabelText('List')).toHaveValue('email,name\na@x.com,Asha'));
    type('Starts at (optional)', '2027-01-05T09:30');
    await choose('Again', 'Every week');
    await press('Save');
    expect(await screen.findByText('Saved. 2 people read · 1 there already · 1 cannot be used: nobody')).toBeInTheDocument();
    expect(api.to(NEW)[0]!.body).toEqual({
      name: 'Spring', people: 'email,name\na@x.com,Asha', addPeople: false, sendAt: new Date('2027-01-05T09:30').toISOString(), repeatDays: 7,
      message: { channel: 'email', to: '', body: 'Hi', category: 'marketing', subject: 'Hello {{name}}', fragment: '', cc: '', bcc: '', replyTo: '', files: [] },
    });
    expect(await screen.findByRole('heading', { name: 'Before it goes' })).toBeInTheDocument();
    expect(listLine({ read: 0, duplicates: 0, wrongCount: 0, wrong: [] })).toBe('');
    expect(listLine({ read: 1, duplicates: 0, wrongCount: 0, wrong: [] })).toBe('1 person read');
  });

  it('changes a planned one, and says what is wrong', async () => {
    const at = new Date('2027-01-05T09:30').toISOString();
    const files = [{ id: 'f1', name: 'menu.pdf', size: 10, mime: 'application/pdf' }];
    const planned = campaign({ status: 'scheduled', sendAt: at, repeatDays: 3 }, { message: { channel: 'email', to: '', files, template: 't1', vars: { name: '{{first_name}}' } } });
    const errors = { name: 'Give it a name', people: 'Nobody in this list', sendAt: 'Choose a date', repeatDays: '0 to 90 days' };
    const api = mockApi({ ...base, [ONE]: planned, [SAVE]: { status: 422, body: { error: 'Please correct the fields.', fields: errors } } });
    open('?campaign=c1');
    await press('Change');
    expect(await screen.findByLabelText('Value of name')).toHaveValue('{{first_name}}');
    expect(screen.getByText(/A value left empty takes the column with its name/)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Again' })).toHaveTextContent('Every 3 days');
    expect(screen.getByLabelText('Starts at (optional)')).toHaveValue('2027-01-05T09:30');
    await choose('The list below', 'Is added to them');
    type('List', 'c@x.com');
    await press('Save');
    expect(await screen.findByText('Please correct the fields.')).toBeInTheDocument();
    for (const text of Object.values(errors)) expect(screen.getByText(text)).toBeInTheDocument();
    expect(api.to(SAVE)[0]!.body).toMatchObject({ version: 3, campaign: { name: 'Spring', people: 'c@x.com', addPeople: true, sendAt: at, repeatDays: 3, message: { template: 't1', vars: { name: '{{first_name}}' } } } });

    api.set(SAVE, () => { throw new Error('The connection was lost.'); });
    await press('Save');
    expect(await screen.findByText(/connection/i)).toBeInTheDocument();
    expect(screen.queryByText('Give it a name')).not.toBeInTheDocument();
    api.set(SAVE, campaign({}, { list: { read: 0, duplicates: 0, wrongCount: 0, wrong: [] } }));
    api.set(ONE, campaign());
    await press('Save');
    expect(await screen.findByText('Saved.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Copy' })).toBeInTheDocument();
    await press('Change');
    expect(await screen.findByLabelText('Subject')).toHaveValue('Hello {{name}}');
    await press('Back');
    expect(await screen.findByRole('button', { name: 'Copy' })).toBeInTheDocument();
  });

  it('offers numbers for a text message, and says when a template is gone', async () => {
    const api = mockApi({ ...base, [`GET ${API}/compose`]: down });
    open('?campaign=new');
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    api.set(`GET ${API}/compose`, sources[`GET ${API}/compose`]);
    await press('Try again');
    await press('SMS');
    expect(screen.getByText(/^Numbers with their country code, one per line/)).toBeInTheDocument();
    await press('Back');
    expect(await screen.findByRole('button', { name: 'New campaign' })).toBeInTheDocument();
  });

  it('keeps a campaign whose template was switched off open for another text', async () => {
    mockApi({ ...base, [ONE]: campaign({}, { message: { channel: 'email', to: '', template: 'gone' } }) });
    open('?campaign=c1');
    await press('Change');
    expect(await screen.findByText('That template is not in use any more. Choose another.')).toBeInTheDocument();
  });

  it('opens one made from an approved WhatsApp template', async () => {
    mockApi({ ...base, [ONE]: campaign({ channel: 'whatsapp' }, { message: { channel: 'whatsapp', to: '', approved: 'p9' } }), [CHECK]: check({ preview: { text: 'Hi', header: '', headerText: '', footer: '', buttons: [], mediaUrl: '' } }) });
    open('?campaign=c1');
    expect(await screen.findByText(/^WhatsApp to 2 people/)).toBeInTheDocument();
    await press('Change');
    expect(await screen.findByText('That template is not approved any more. Choose another.')).toBeInTheDocument();
  });
});

describe('One campaign', () => {
  it('shows the check, sends a test and starts', async () => {
    const names = ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com', 'e@x.com', 'f@x.com'];
    const api = mockApi({
      ...base, [CHECK]: check({ warnings: ['Email sending is paused.'], optedOut: { count: 8, some: names }, missing: { count: 1, some: ['m@x.com'] }, cost: 1.5, days: 3, reach: 1 }),
      [TEST]: { status: 422, body: { error: 'Please correct the fields.', fields: { to: 'Enter one valid email address' } } }, [DO('start')]: campaign({ status: 'sending' }),
    });
    open('?campaign=c1');
    expect(await screen.findByText('Ready for 1 person of 2')).toBeInTheDocument();
    expect(screen.getByText('Email sending is paused.')).toBeInTheDocument();
    expect(screen.getByText('8 people opted out and will not get it: a@x.com, b@x.com, c@x.com, d@x.com, e@x.com and 3 more')).toBeInTheDocument();
    expect(screen.getByText('A value is missing for m@x.com')).toBeInTheDocument();
    expect(screen.getByText(/Costs about .* · Takes about 3 days with the daily limit/)).toBeInTheDocument();
    expect(screen.getByText('As a@x.com sees it')).toBeInTheDocument();
    expect(within(screen.getByRole('table', { name: 'People' })).getAllByRole('cell').map((c) => c.textContent)).toEqual(['a@x.com', 'Asha', 'Pune', 'b@x.com', 'Ben', '—']);

    await press('Send a test');
    type('Your address', 'me');
    await sure('Send');
    expect(await screen.findByText('Enter one valid email address')).toBeInTheDocument();
    api.set(TEST, { id: 'm1', status: 'queued', error: '' });
    type('Your address', 'me@acme.com');
    await sure('Send');
    expect(await screen.findByText('The test is on its way.')).toBeInTheDocument();
    expect(api.to(TEST).at(-1)!.body).toEqual({ to: 'me@acme.com' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await press('Start');
    expect(await screen.findByText('Send to 1 person now?')).toBeInTheDocument();
    await sure('Cancel');
    expect(api.to(DO('start'))).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(ONE, campaign({ status: 'sending' }, { people: { total: 4, left: 1, columns: {}, some: [] } }));
    await press('Start');
    await sure('Send');
    expect(await screen.findByText('3 of 4 written. This updates by itself.')).toBeInTheDocument();
    expect(await screen.findByRole('progressbar', { name: 'How far it is' })).toHaveAttribute('aria-valuenow', '75');
    expect(screen.queryByRole('heading', { name: 'Before it goes' })).not.toBeInTheDocument();
  });

  it('cannot start before it is right', async () => {
    const api = mockApi({ ...base, [TEST]: { id: 'm1', status: 'held', error: 'SMS sending is paused' }, [ONE]: campaign({ channel: 'sms' }), [CHECK]: check({ ready: false, errors: { people: 'Add the people it goes to' }, sample: null, preview: { text: 'Hi', header: '', headerText: '', footer: '', buttons: [], mediaUrl: '' } }) });
    open('?campaign=c1');
    expect(await screen.findByText('Add the people it goes to')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start' })).toBeDisabled();
    expect(screen.getByText(/^SMS to 2 people/)).toBeInTheDocument();
    await press('Send a test');
    fireEvent.change(await screen.findByLabelText('Your number, with the country code'), { target: { value: '+919876543210' } });
    await sure('Send');
    expect(await screen.findByText('The test waits or was not sent: SMS sending is paused')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    api.set(CHECK, check({ reach: 0 }));
    api.set(ONE, campaign({ sendAt: '2027-01-05T09:30:00Z' }));
    await press('All campaigns');
    await userEvent.click(await screen.findByText('Spring'));
    expect(await screen.findByText('Nobody would get this')).toBeInTheDocument();
    expect(screen.getByText(/^Planned for /)).toBeInTheDocument();
    await press('Plan it');
    expect(await screen.findByText(/^Plan it for /)).toBeInTheDocument();
    await sure('Cancel');
  });

  it('says when it or its check does not load', async () => {
    const api = mockApi({ ...base, [ONE]: down, [CHECK]: { status: 500, body: { error: 'No check now.' } } });
    open('?campaign=c1');
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    api.set(ONE, campaign());
    await press('Try again');
    expect(await screen.findByText('No check now.')).toBeInTheDocument();
    api.set(CHECK, check());
    await press('Try again');
    expect(await screen.findByText('Ready for 2 people of 2')).toBeInTheDocument();
  });

  it('pauses, goes on and cancels a planned one that repeats', async () => {
    const planned = { status: 'scheduled' as const, sendAt: '2027-01-05T09:30:00Z', repeatDays: 1, run: 2 };
    const api = mockApi({ ...base, [ONE]: campaign(planned), [DO('pause')]: campaign(), [DO('resume')]: campaign(), [DO('cancel')]: campaign() });
    open('?campaign=c1');
    expect(await screen.findByText(/^Goes out /)).toBeInTheDocument();
    expect(screen.getByText('Again every day · sent 2 times')).toBeInTheDocument();
    api.set(ONE, campaign({ ...planned, repeatDays: 7, run: 0, status: 'paused', error: 'This template is switched off' }));
    await press('Pause');
    expect(await screen.findByText('It stopped: This template is switched off')).toBeInTheDocument();
    expect(screen.getByText('Again every 7 days')).toBeInTheDocument();
    api.set(ONE, campaign(planned));
    await press('Go on');
    await screen.findByRole('button', { name: 'Pause' });
    api.set(ONE, campaign({ ...planned, status: 'cancelled', finishedAt: '2026-12-11T10:00:00Z', startedAt: '2026-12-11T09:00:00Z' }));
    await press('Cancel it');
    await sure('Cancel campaign');
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
    expect(screen.queryByText(/^Goes out /)).not.toBeInTheDocument();
  });

  it('shows how it went, and sends the failed ones again', async () => {
    const sent = campaign({ status: 'sent' }, { counts: { sent: 1, delivered: 1, read: 2, failed: 3, skipped: 1 }, cost: 12.5, people: { total: 40, left: 0, columns: { name: 1 }, some: [{ to: 'a@x.com', values: {} }] } });
    const message = { id: 'm1', version: 1, values: { recipient: 'a@x.com', channel: 'email', status: 'failed', subject: 'Hello' }, createdAt: '2026-12-10T10:00:00Z', updatedAt: '2026-12-10T10:00:00Z', createdBy: 'x', updatedBy: 'x', deletedAt: null, source: null };
    const api = mockApi({
      ...base, [ONE]: sent, [LOG]: { ...page([message]), counts: { failed: 1 } }, [DO('retry')]: { ...sent, retried: { queued: 2, held: 0, refused: 0, left: 1 } },
      [`GET ${API}/messages/m1/delivery`]: { timeline: [{ state: 'failed', label: 'Failed', at: null, detail: '' }], failure: null, retryBlock: null, tookMs: null, message }, [`POST ${API}/messages/retry`]: { queued: 1, held: 0, refused: 0, items: [{ id: 'm1', status: 'queued', reason: '' }] },
    });
    open('?campaign=c1');
    expect(await screen.findByText('The first 1 of 40')).toBeInTheDocument();
    expect(screen.getByText('Not sent').parentElement).toHaveTextContent('1');
    expect(screen.getByText('Delivered', { selector: 'span, div' }).parentElement).toHaveTextContent('375%');
    expect(api.to(LOG)[0]!.query.get('f.campaign')).toBe('c1');
    await press('Send the failed ones again');
    await sure('Send again');
    expect(await screen.findByText('2 queued again · 1 failed ones left')).toBeInTheDocument();
    api.set(DO('retry'), { ...sent, retried: { queued: 1, held: 0, refused: 0, left: 0 } });
    await press('Send the failed ones again');
    await sure('Send again');
    expect(await screen.findByText('1 queued again')).toBeInTheDocument();

    const before = api.to(ONE).length;
    await userEvent.click(await screen.findByText('a@x.com', { selector: 'table[aria-label="Messages of this campaign"] *' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Queue again' }));
    await waitFor(() => expect(api.to(ONE).length).toBeGreaterThan(before));
  });

  it('copies and deletes, and says what went wrong', async () => {
    const api = mockApi({ ...base, [ONE]: campaign({ status: 'sent' }), [DO('copy')]: { ...campaign(), id: 'c2' }, [`GET ${API}/campaigns/c2`]: { ...campaign({ name: 'Spring (copy)' }), id: 'c2' }, [`GET ${API}/campaigns/c2/check`]: check(), [`DELETE ${API}/campaigns/c2`]: { status: 409, body: { error: 'Someone changed this.' } } });
    open('?campaign=c1');
    await press('Copy');
    expect(await screen.findByRole('heading', { name: 'Spring (copy)' })).toBeInTheDocument();
    await press('Delete');
    await sure('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await press('Delete');
    await sure('Delete');
    expect(await screen.findByText('Someone changed this.')).toBeInTheDocument();
    api.set(`DELETE ${API}/campaigns/c2`, { deleted: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await press('Delete');
    await sure('Delete');
    expect(await screen.findByRole('button', { name: 'New campaign' })).toBeInTheDocument();
    expect(api.to(`DELETE ${API}/campaigns/c2`)[1]!.query.get('version')).toBe('3');
    expect(api.to(DELETE)).toHaveLength(0);
  });

  it('keeps itself up to date while messages wait', async () => {
    const api = mockApi({ ...base, [ONE]: campaign({ status: 'sent' }, { counts: { queued: 2 } }) });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open('?campaign=c1');
    await screen.findByText('Waiting');
    api.set(ONE, campaign({ status: 'sent' }, { counts: { sent: 2 } }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await waitFor(() => expect(screen.getByText('Waiting').parentElement).toHaveTextContent('0'));
  });
});
