import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AssistantFeedback } from './AssistantFeedback.tsx';
import { article, AT, hidden, logged, to } from './assistantFixtures.ts';
import { AssistantHandovers } from './AssistantHandovers.tsx';
import { AssistantKnowledge } from './AssistantKnowledge.tsx';
import { API, FAILED, member, pageOf, show } from './fixtures.ts';

const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }));
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
const choose = async (label: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: new RegExp(`^${label}`) }));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Articles of the assistant', () => {
  const list = { ...pageOf([article(), article({ id: 'k2', title: 'Old prices', topic: '', status: 'archived', audience: ['managers'] })]), counts: { published: 1, draft: 0, archived: 1 } };
  const one = { article: article(), versions: [{ id: 'v1', version: 1, title: 'Leave', body: 'Everybody has 20 days.', by: 'dev@acme.com', at: AT }] };

  it('tells members that only admins see the list', () => {
    show(<AssistantKnowledge title="Articles" />, { session: member });
    expect(screen.getByText('Only owners and admins see the articles as a list')).toBeInTheDocument();
  });

  it('lists, filters and searches articles', async () => {
    const api = mockApi({ [to('GET', 'articles')]: list });
    show(<AssistantKnowledge title="Articles" />);
    expect(await screen.findByText('Published: 1 · Draft: 0 · Archived: 1')).toBeInTheDocument();
    expect(screen.getByText('Everybody')).toBeInTheDocument();
    expect(screen.getByText('Owners and admins')).toBeInTheDocument();
    await choose('Status', 'Draft');
    await userEvent.type(screen.getByLabelText('Search'), 'leave');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'articles')).at(-1)!.query)).toEqual({ status: 'draft', q: 'leave', page: '0', pageSize: '25' }));
  });

  it('writes a new one, from a question when the link says so', async () => {
    const api = mockApi({ [to('GET', 'articles')]: list, [to('POST', 'articles')]: { status: 201, body: article() } });
    show(<AssistantKnowledge title="Articles" />, { query: '?draft=Days%20off' });
    const dialog = await screen.findByRole('dialog', { name: 'New article' });
    expect(within(dialog).getByLabelText('Title')).toHaveValue('Days off');
    await userEvent.type(within(dialog).getByLabelText('Other words people use for it'), Array.from({ length: 21 }, (_, i) => i).join(','));
    await click('Save');
    expect(await within(dialog).findByText('Use at most 20 tags.')).toBeInTheDocument();
    expect(within(dialog).getByText('Use 10 to 20000 characters.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Other words people use for it'));
    await userEvent.type(within(dialog).getByLabelText('Other words people use for it'), 'holiday, , vacation');
    await userEvent.type(within(dialog).getByLabelText('Text'), 'Ask your manager first.');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Who may read it/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'People who use Ai' }));
    await userEvent.keyboard('{Escape}');
    await choose('Status', 'Published');
    await click('Save');
    await waitFor(() => expect(api.to(to('POST', 'articles'))[0]?.body).toEqual({
      title: 'Days off', topic: '', tags: ['holiday', 'vacation'], status: 'published', audience: ['ai'], body: 'Ask your manager first.', version: 0,
    }));
    await gone();
    await click('New article');
    await click('Cancel');
    await gone();
  });

  it('changes an article and brings an earlier text back', async () => {
    const api = mockApi({ [to('GET', 'articles')]: list, [to('GET', 'articles/k1')]: one, [to('PUT', 'articles/k1')]: article(), [to('POST', 'articles/k1/restore')]: article() });
    show(<AssistantKnowledge title="Articles" />);
    await click('Leave rules');
    expect(await screen.findByText('Everybody has 20 days.')).toBeInTheDocument();
    await click('Change');
    const dialog = await screen.findByRole('dialog', { name: 'Change the article' });
    expect(within(dialog).getByLabelText('Other words people use for it')).toHaveValue('holiday, vacation');
    await userEvent.type(within(dialog).getByLabelText('Text'), ' And one more.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(to('PUT', 'articles/k1'))[0]?.body).toMatchObject({ body: 'Everybody has 24 days. And one more.', version: 2, tags: ['holiday', 'vacation'] }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Change the article' })).not.toBeInTheDocument());
    await click('Bring back');
    await waitFor(() => expect(api.to(to('POST', 'articles/k1/restore'))[0]?.body).toEqual({ version: 1 }));
    await click('Close');
    await gone();
  });

  it('deletes only archived ones, after a yes', async () => {
    const api = mockApi({ [to('GET', 'articles')]: list, [to('GET', 'articles/k2')]: { article: article({ id: 'k2', title: 'Old prices', topic: '', status: 'archived' }), versions: [] }, [to('DELETE', 'articles/k2')]: {} });
    show(<AssistantKnowledge title="Articles" />, { query: '?article=k2' });
    expect(await screen.findByText('This is the first text.')).toBeInTheDocument();
    await click('Delete');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete Old prices?' })).not.toBeInTheDocument());
    await click('Delete');
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Delete Old prices?' })).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.to(to('DELETE', 'articles/k2'))).toHaveLength(1));
    await gone();
  });

  it('says so when an earlier text could not be brought back', async () => {
    mockApi({ [to('GET', 'articles')]: FAILED, [to('GET', 'articles/k1')]: one, [to('POST', 'articles/k1/restore')]: { status: 409, body: { error: 'Somebody changed it.' } } });
    show(<AssistantKnowledge title="Articles" />, { query: '?article=k1' });
    expect(await screen.findByText(FAILED.body.error)).toBeInTheDocument();
    await click('Bring back');
    expect(await screen.findByText('Somebody changed it.')).toBeInTheDocument();
  });
});

describe('Handed over questions', () => {
  const LIST = `GET ${API}/m/assistant-handovers`;
  const waiting = record({ title: 'A day off', person: 'asha@acme.com', need: 'I need Friday off.', conversation: 'Question: Friday?', chat: 'c1', status: 'open' }, { id: 'h1' });
  const answered = record({ title: 'A new chair', person: 'ravi@acme.com', need: 'My chair broke.', status: 'answered', answer: 'It is ordered.', answeredBy: 'dev@acme.com', answeredAt: AT }, { id: 'h2' });
  const closed = record({ title: 'Parking', person: 'ravi@acme.com', need: 'Where do I park?', status: 'closed', answeredBy: 'dev@acme.com', answeredAt: AT }, { id: 'h3' });

  it('lets an admin read and answer one', async () => {
    const api = mockApi({ [LIST]: pageOf([waiting, answered, closed]), [to('POST', 'handovers/h1/answer')]: waiting });
    show(<AssistantHandovers title="Handed over" />);
    await userEvent.click(await screen.findByText('A day off'));
    expect(await screen.findByText('Question: Friday?')).toBeInTheDocument();
    await click('Answer');
    const dialog = await screen.findByRole('dialog', { name: 'Answer' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Use 2 to 4000 characters.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Your answer'), 'Friday is fine.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.to(to('POST', 'handovers/h1/answer'))[0]?.body).toEqual({ answer: 'Friday is fine.' }));
    await gone();
    await userEvent.click(await screen.findByText('A new chair'));
    expect(await screen.findByText('It is ordered.')).toBeInTheDocument();
    expect(screen.getByText(`Answer, ${formatDateTime(AT)}`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Answer' })).not.toBeInTheDocument();
    await click('Close');
    await gone();
    await userEvent.click(await screen.findByText('Parking'));
    expect(await screen.findByText('Where do I park?')).toBeInTheDocument();
  });

  it('closes one without an answer, after a yes', async () => {
    const api = mockApi({ [LIST]: pageOf([waiting]), [to('POST', 'handovers/h1/close')]: waiting });
    show(<AssistantHandovers title="Handed over" />, { session: member });
    expect(screen.getByText(/What you asked the owners and admins/)).toBeInTheDocument();
    await userEvent.click(await screen.findByText('A day off'));
    expect(screen.queryByRole('button', { name: 'Answer' })).not.toBeInTheDocument();
    await click('Close without an answer');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Close without an answer?' })).not.toBeInTheDocument());
    await click('Close without an answer');
    await click('Close it');
    await waitFor(() => expect(api.to(to('POST', 'handovers/h1/close'))).toHaveLength(1));
    await gone();
  });

  it('leaves the answer dialog', async () => {
    mockApi({ [LIST]: pageOf([waiting]) });
    show(<AssistantHandovers title="Handed over" />);
    await userEvent.click(await screen.findByText('A day off'));
    await click('Answer');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Answer' })).not.toBeInTheDocument());
  });
});

describe('Feedback about the assistant', () => {
  const bad = logged({ rating: -1, comment: 'We have 26 days', review: 'open' });
  const list = { ...pageOf([bad, logged({ id: 'm3', rating: 1 })]), counts: { open: 2, accepted: 0, dismissed: 0 } };

  it('is for admins', () => {
    show(<AssistantFeedback title="Feedback" />, { session: member });
    expect(screen.getByText('Only owners and admins see feedback about the assistant')).toBeInTheDocument();
  });

  it('shows a rated answer, notes what was done, and starts an article', async () => {
    const api = mockApi({ [to('GET', 'feedback')]: list, [to('POST', 'feedback/m1')]: bad });
    show(<AssistantFeedback title="Feedback" />);
    expect(await screen.findByText('To look at: 2 · Put right: 0 · Nothing to do: 0')).toBeInTheDocument();
    await userEvent.click(screen.getByText('We have 26 days'));
    expect(await screen.findByRole('link', { name: 'Write an article about it' })).toHaveAttribute('href', '/o/acme/assistant-knowledge?draft=How%20do%20I%20ask%20for%20leave%3F');
    await click('Put right');
    const dialog = await screen.findByRole('dialog', { name: 'Put right' });
    const note = within(dialog).getByLabelText(/Note for the other admins/);
    await userEvent.click(note);
    await userEvent.paste('x'.repeat(501));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Use 500 characters at most.')).toBeInTheDocument();
    await userEvent.clear(note);
    await userEvent.type(note, 'Article changed');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(to('POST', 'feedback/m1'))[0]?.body).toEqual({ review: 'accepted', note: 'Article changed' }));
    await gone();
    await choose('Rating', 'Not helpful');
    await choose('Show', 'Nothing to do');
    await waitFor(() => expect(Object.fromEntries(api.to(to('GET', 'feedback')).at(-1)!.query)).toMatchObject({ review: 'dismissed', rating: 'down' }));
  });

  it('closes the dialog and the answer', async () => {
    mockApi({ [to('GET', 'feedback')]: { ...pageOf([hidden({ rating: -1, review: 'accepted' })]), counts: {} } });
    show(<AssistantFeedback title="Feedback" />);
    await userEvent.click(await screen.findByText('ravi@acme.com'));
    expect(await screen.findByText(/The words are private to ravi@acme.com/)).toBeInTheDocument();
    await click('To look at');
    await click('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'To look at' })).not.toBeInTheDocument());
    await click('Close');
    await gone();
  });
});
